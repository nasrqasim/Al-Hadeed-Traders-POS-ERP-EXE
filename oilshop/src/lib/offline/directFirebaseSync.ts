import { offlineDB, SyncConflictRecord } from "@/lib/dexie";
import { app, auth, db } from "@/lib/firebase/client";
import {
  ERP_SYNC_COLLECTIONS,
  extractVoucherNumber,
  FINANCIAL_COLLECTIONS,
  resolveRecordConflict,
  SYNC_BACKUP_VERSION,
  toIsoTimestamp,
} from "@/lib/syncMetadata";
import { applyRemoteDeltaPayload, broadcastRemoteDataUpdated } from "./deltaApplier";
import { signInWithEmailAndPassword, signOut } from "firebase/auth";
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  startAfter,
  where,
  type QueryDocumentSnapshot,
} from "firebase/firestore";

export const INITIAL_SEED_CURSOR = "2026-12-07T14:45:00.000Z";
export const DIRECT_PULL_PAGE_SIZE = 400;
export const MAX_DIRECT_PULL_PAGES = 250; // Up to 100,000 docs per collection safely paginated

export type DirectFirebaseHealth =
  | "NOT_CONFIGURED"
  | "AUTH_REQUIRED"
  | "CONNECTING"
  | "CONNECTED"
  | "PERMISSION_DENIED"
  | "QUOTA_EXCEEDED"
  | "NETWORK_ERROR";

export interface DirectFirebaseDiagnostics {
  health: DirectFirebaseHealth;
  email: string | null;
  uid: string | null;
  memberBusinessId: string | null;
  memberRole: string | null;
  error: string | null;
  checkedAt: string | null;
  consecutiveFailures: number;
  backoffUntil: number;
}

let diagnostics: DirectFirebaseDiagnostics = {
  health: "AUTH_REQUIRED",
  email: null,
  uid: null,
  memberBusinessId: null,
  memberRole: null,
  error: null,
  checkedAt: null,
  consecutiveFailures: 0,
  backoffUntil: 0,
};

let verifiedMemberCache: {
  uid: string;
  businessId: string;
  role: string;
  checkedAtMs: number;
} | null = null;

let directUnsubs: Array<() => void> = [];
let attachedListenerKey = "";
let isDirectPullRunning = false;

export function getDirectFirebaseDiagnostics(): DirectFirebaseDiagnostics {
  return { ...diagnostics };
}

export function resetDirectFirebaseBackoff(): void {
  diagnostics = {
    ...diagnostics,
    consecutiveFailures: 0,
    backoffUntil: 0,
  };
}

export function computeBackoffMs(consecutiveFailures: number): number {
  if (consecutiveFailures <= 0) return 0;
  return Math.min(120_000, 5_000 * Math.pow(3, Math.min(4, consecutiveFailures - 1)));
}

function recordFailureBackoff(health: DirectFirebaseHealth, message: string): void {
  const nextFailures = diagnostics.consecutiveFailures + 1;
  diagnostics = {
    ...diagnostics,
    health,
    error: message,
    checkedAt: new Date().toISOString(),
    consecutiveFailures: nextFailures,
    backoffUntil: Date.now() + computeBackoffMs(nextFailures),
  };
}

export function isFirebaseClientConfigured(): boolean {
  const opts = app?.options as Record<string, any> | undefined;
  return Boolean(opts && typeof opts.apiKey === "string" && opts.apiKey.trim() && opts.projectId);
}

export function classifyFirebaseError(err: any): {
  health: DirectFirebaseHealth;
  message: string;
} {
  const code = String(err?.code || "").toLowerCase();
  const rawMsg = String(err?.message || err || "Unknown Firebase error");
  const lower = `${code} ${rawMsg}`.toLowerCase();

  if (
    lower.includes("configuration-not-found") ||
    lower.includes("operation-not-allowed") ||
    lower.includes("api-key-not-valid") ||
    lower.includes("project-not-found")
  ) {
    return {
      health: "NOT_CONFIGURED",
      message:
        "Firebase Authentication (Email/Password) is not enabled in Firebase Console -> Authentication -> Sign-in method.",
    };
  }
  if (
    lower.includes("invalid-credential") ||
    lower.includes("wrong-password") ||
    lower.includes("user-not-found") ||
    lower.includes("unauthenticated") ||
    lower.includes("auth/requires-recent-login")
  ) {
    return {
      health: "AUTH_REQUIRED",
      message:
        code.includes("auth/")
          ? "Invalid Firebase email or password, or sign-in required."
          : "Firebase Authentication sign-in required before cloud sync.",
    };
  }
  if (lower.includes("permission-denied") || lower.includes("missing or insufficient permissions")) {
    return {
      health: "PERMISSION_DENIED",
      message:
        "Firestore permission denied. Verify business_members/{uid} exists with active=true, matching businessId, and an authorized role.",
    };
  }
  if (lower.includes("resource-exhausted") || lower.includes("quota exceeded") || lower.includes("429")) {
    return {
      health: "QUOTA_EXCEEDED",
      message:
        "Firebase Firestore quota exhausted (429 RESOURCE_EXHAUSTED). Wait for daily Spark quota reset or upgrade Firebase billing plan.",
    };
  }
  return {
    health: "NETWORK_ERROR",
    message: rawMsg.slice(0, 200),
  };
}

export function sanitizeForFirestore<T = any>(value: T): T {
  if (value === null || value === undefined) return value;
  if (value instanceof Date) return value.toISOString() as any;
  if (typeof value === "number") {
    return (Number.isFinite(value) ? value : 0) as any;
  }
  if (Array.isArray(value)) {
    return value
      .filter((v) => v !== undefined && typeof v !== "function" && typeof v !== "symbol")
      .map((v) => sanitizeForFirestore(v)) as any;
  }
  if (typeof value === "object") {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(value as Record<string, any>)) {
      if (v === undefined || typeof v === "function" || typeof v === "symbol") continue;
      if (k === "id" && typeof v === "number") continue; // Strip Dexie numeric auto-increment PK
      if (k === "_baseUpdatedAt") continue;
      out[k] = sanitizeForFirestore(v);
    }
    return out as any;
  }
  return value;
}

async function waitForAuthReady(timeoutMs = 1500): Promise<void> {
  if (!auth) return;
  const readyFn = (auth as any).authStateReady;
  if (typeof readyFn === "function") {
    await Promise.race([
      readyFn.call(auth),
      new Promise<void>((resolve) => setTimeout(resolve, timeoutMs)),
    ]).catch(() => {});
  }
}

async function readDocPreferServer(ref: any): Promise<{ exists: boolean; data: Record<string, any> | null }> {
  try {
    const serverSnap = await getDocFromServer(ref);
    return {
      exists: serverSnap.exists(),
      data: serverSnap.exists() ? (serverSnap.data() as Record<string, any>) : null,
    };
  } catch (serverErr: any) {
    const classified = classifyFirebaseError(serverErr);
    if (classified.health === "PERMISSION_DENIED" || classified.health === "QUOTA_EXCEEDED") {
      throw serverErr;
    }
    // Fallback to cached snapshot only if server unreachable (not for auth/permission failures)
    const snap = await getDoc(ref);
    return {
      exists: snap.exists(),
      data: snap.exists() ? (snap.data() as Record<string, any>) : null,
    };
  }
}

export async function verifyDirectFirebaseSession(
  expectedBusinessId: string,
  options: { forceProbe?: boolean } = {}
): Promise<DirectFirebaseDiagnostics> {
  if (!isFirebaseClientConfigured() || !auth || !db) {
    diagnostics = {
      ...diagnostics,
      health: "NOT_CONFIGURED",
      error: "Firebase Web Client configuration missing in app.",
      checkedAt: new Date().toISOString(),
    };
    return getDirectFirebaseDiagnostics();
  }

  await waitForAuthReady();
  const user = auth.currentUser;
  if (!user) {
    verifiedMemberCache = null;
    diagnostics = {
      ...diagnostics,
      health: "AUTH_REQUIRED",
      uid: null,
      email: null,
      memberBusinessId: null,
      memberRole: null,
      error: "Sign in with your authorized Firebase account to enable direct cloud sync.",
      checkedAt: new Date().toISOString(),
    };
    return getDirectFirebaseDiagnostics();
  }

  if (
    !options.forceProbe &&
    verifiedMemberCache &&
    verifiedMemberCache.uid === user.uid &&
    verifiedMemberCache.businessId === expectedBusinessId &&
    Date.now() - verifiedMemberCache.checkedAtMs < 60_000
  ) {
    diagnostics = {
      ...diagnostics,
      health: "CONNECTED",
      uid: user.uid,
      email: user.email || null,
      memberBusinessId: verifiedMemberCache.businessId,
      memberRole: verifiedMemberCache.role,
      error: null,
      checkedAt: new Date().toISOString(),
    };
    return getDirectFirebaseDiagnostics();
  }

  try {
    diagnostics = {
      ...diagnostics,
      health: "CONNECTING",
      uid: user.uid,
      email: user.email || null,
      error: null,
    };

    const memberSnap = await readDocPreferServer(doc(db, "business_members", user.uid));
    if (!memberSnap.exists || !memberSnap.data) {
      diagnostics = {
        ...diagnostics,
        health: "PERMISSION_DENIED",
        uid: user.uid,
        email: user.email || null,
        memberBusinessId: null,
        memberRole: null,
        error: `No business_members/${user.uid} authorization document found in Firestore.`,
        checkedAt: new Date().toISOString(),
      };
      return getDirectFirebaseDiagnostics();
    }

    const mData = memberSnap.data;
    const memberBiz = String(mData.businessId || "").trim();
    const memberRole = String(mData.role || "").trim();
    if (mData.active !== true) {
      diagnostics = {
        ...diagnostics,
        health: "PERMISSION_DENIED",
        uid: user.uid,
        email: user.email || null,
        memberBusinessId: memberBiz || null,
        memberRole: memberRole || null,
        error: `Member account ${user.uid} is inactive in business_members.`,
        checkedAt: new Date().toISOString(),
      };
      return getDirectFirebaseDiagnostics();
    }

    if (expectedBusinessId && memberBiz !== expectedBusinessId) {
      diagnostics = {
        ...diagnostics,
        health: "PERMISSION_DENIED",
        uid: user.uid,
        email: user.email || null,
        memberBusinessId: memberBiz,
        memberRole,
        error: `Business ID mismatch: account belongs to "${memberBiz}", not "${expectedBusinessId}".`,
        checkedAt: new Date().toISOString(),
      };
      return getDirectFirebaseDiagnostics();
    }

    if (options.forceProbe) {
      // Prove actual Cloud Firestore collection read permissions succeed
      const probeQ = query(
        collection(db, "parties"),
        where("businessId", "==", expectedBusinessId || memberBiz),
        limit(1)
      );
      await getDocs(probeQ);
    }

    verifiedMemberCache = {
      uid: user.uid,
      businessId: memberBiz,
      role: memberRole || "user",
      checkedAtMs: Date.now(),
    };
    diagnostics = {
      health: "CONNECTED",
      uid: user.uid,
      email: user.email || null,
      memberBusinessId: memberBiz,
      memberRole: memberRole || "user",
      error: null,
      checkedAt: new Date().toISOString(),
      consecutiveFailures: 0,
      backoffUntil: 0,
    };
    return getDirectFirebaseDiagnostics();
  } catch (err: any) {
    const classified = classifyFirebaseError(err);
    verifiedMemberCache = null;
    recordFailureBackoff(classified.health, classified.message);
    return getDirectFirebaseDiagnostics();
  }
}

export async function signInDirectFirebaseUser(
  email: string,
  password: string,
  expectedBusinessId: string
): Promise<DirectFirebaseDiagnostics> {
  if (!isFirebaseClientConfigured() || !auth) {
    diagnostics = {
      ...diagnostics,
      health: "NOT_CONFIGURED",
      error: "Firebase Web configuration is missing.",
      checkedAt: new Date().toISOString(),
    };
    return getDirectFirebaseDiagnostics();
  }

  resetDirectFirebaseBackoff();
  verifiedMemberCache = null;
  diagnostics = { ...diagnostics, health: "CONNECTING", error: null };

  try {
    await signInWithEmailAndPassword(auth, email.trim(), password);
    return await verifyDirectFirebaseSession(expectedBusinessId, { forceProbe: true });
  } catch (err: any) {
    const classified = classifyFirebaseError(err);
    recordFailureBackoff(classified.health, classified.message);
    return getDirectFirebaseDiagnostics();
  }
}

export async function signOutDirectFirebaseUser(): Promise<void> {
  detachDirectFirebaseListeners();
  verifiedMemberCache = null;
  if (auth) {
    try {
      await signOut(auth);
    } catch {
      // ignore signOut failure
    }
  }
  diagnostics = {
    health: "AUTH_REQUIRED",
    email: null,
    uid: null,
    memberBusinessId: null,
    memberRole: null,
    error: null,
    checkedAt: new Date().toISOString(),
    consecutiveFailures: 0,
    backoffUntil: 0,
  };
  broadcastRemoteDataUpdated({ source: "firebase-auth-signout" });
}

async function checkFinancialDuplicateInFirestore(
  colName: string,
  docId: string,
  businessId: string,
  incoming: Record<string, any>
): Promise<{ duplicate: boolean; existingDoc?: Record<string, any>; reason?: string }> {
  if (!db || !FINANCIAL_COLLECTIONS.has(colName)) {
    return { duplicate: false };
  }

  const incomingOpId = incoming?.opId ? String(incoming.opId) : "";
  if (incomingOpId) {
    const opQ = query(
      collection(db, colName),
      where("businessId", "==", businessId),
      where("opId", "==", incomingOpId),
      limit(1)
    );
    const opSnap = await getDocs(opQ);
    if (!opSnap.empty) {
      const d = opSnap.docs[0];
      return {
        duplicate: true,
        existingDoc: { _id: d.id, id: d.id, ...d.data() },
        reason: "duplicate-opId",
      };
    }
  }

  const incomingVoucher = extractVoucherNumber(incoming);
  if (incomingVoucher) {
    const candidateFields = ["voucherNo", "receiptNo", "receiptNumber", "paymentNo", "invoiceNo", "entryNo", "orderNo"];
    for (const field of candidateFields) {
      if (incoming[field] && String(incoming[field]).trim() === incomingVoucher) {
        const vQ = query(
          collection(db, colName),
          where("businessId", "==", businessId),
          where(field, "==", incomingVoucher),
          limit(5)
        );
        const vSnap = await getDocs(vQ);
        const dup = vSnap.docs.find((d) => d.id !== docId);
        if (dup) {
          return {
            duplicate: true,
            existingDoc: { _id: dup.id, id: dup.id, ...dup.data() },
            reason: `duplicate-${field}-${incomingVoucher}`,
          };
        }
        break;
      }
    }
  }

  return { duplicate: false };
}

async function persistConflictToDexie(
  collectionName: string,
  docId: string,
  localRecord: Record<string, any>,
  cloudRecord: Record<string, any>,
  conflictingFields: string[],
  reason: string
): Promise<void> {
  const conflictId = `${collectionName}__${docId}`;
  const rec: SyncConflictRecord = {
    conflictId,
    collection: collectionName,
    docId,
    detectedAt: new Date().toISOString(),
    conflictingFields,
    reason,
    localRecord,
    cloudRecord,
    status: "OPEN",
  };
  await offlineDB.conflicts.put(rec).catch(() => {});
}

export async function resolveConflictRecord(
  conflictId: string,
  resolution: "keep-cloud" | "keep-local",
  businessId: string,
  deviceId: string
): Promise<{ ok: boolean; error?: string }> {
  const conflict = await offlineDB.conflicts.where("conflictId").equals(conflictId).first();
  if (!conflict) {
    return { ok: false, error: "Conflict record not found." };
  }

  if (resolution === "keep-cloud") {
    await applyRemoteDeltaPayload(
      { [conflict.collection]: [{ ...conflict.cloudRecord, _id: conflict.docId }] },
      [],
      "conflict-resolved-cloud"
    );
    if (conflict.id) {
      await offlineDB.conflicts.update(conflict.id, {
        status: "RESOLVED_CLOUD",
        resolvedAt: new Date().toISOString(),
      });
    }
    return { ok: true };
  }

  // keep-local: verify authenticated session and force push local record using latest cloud updatedAt as baseline
  const session = await verifyDirectFirebaseSession(businessId, { forceProbe: true });
  if (session.health !== "CONNECTED" || !db) {
    return { ok: false, error: session.error || "Firebase connection unavailable to apply local resolution." };
  }

  const nowIso = new Date().toISOString();
  const payload = sanitizeForFirestore({
    ...conflict.localRecord,
    _id: conflict.docId,
    id: conflict.docId,
    businessId,
    originDeviceId: deviceId,
    updatedAt: nowIso,
    _syncConflictResolvedAt: nowIso,
  });

  await setDoc(doc(db, conflict.collection, conflict.docId), payload, { merge: true });
  await applyRemoteDeltaPayload(
    { [conflict.collection]: [{ ...payload, _id: conflict.docId }] },
    [],
    "conflict-resolved-local"
  );
  if (conflict.id) {
    await offlineDB.conflicts.update(conflict.id, {
      status: "RESOLVED_LOCAL",
      resolvedAt: nowIso,
    });
  }
  return { ok: true };
}

export interface DirectPushResult {
  ok: boolean;
  synced: number;
  failed: number;
  conflicts: number;
  health: DirectFirebaseHealth;
  error?: string;
}

/**
 * Uploads persisted local outbox operations directly to Google Cloud Firestore via Web Client SDK
 * (zero custom server or Hub required), enforcing duplicate & financial conflict checks.
 */
export async function pushOutboxDirectToFirebase(
  businessId: string,
  deviceId: string,
  options: { force?: boolean } = {}
): Promise<DirectPushResult> {
  if (!options.force && diagnostics.backoffUntil > Date.now()) {
    return {
      ok: false,
      synced: 0,
      failed: 0,
      conflicts: 0,
      health: diagnostics.health,
      error: diagnostics.error || "Waiting for retry backoff",
    };
  }

  const session = await verifyDirectFirebaseSession(businessId);
  if (session.health !== "CONNECTED" || !db) {
    return {
      ok: false,
      synced: 0,
      failed: 0,
      conflicts: 0,
      health: session.health,
      error: session.error || "Firebase not ready",
    };
  }

  try {
    const outboxRes = await fetch("/api/offline/outbox", {
      headers: { "X-Sync-Origin": "background-sync" },
      cache: "no-store",
    });
    if (!outboxRes.ok) {
      return { ok: true, synced: 0, failed: 0, conflicts: 0, health: "CONNECTED" };
    }
    const outboxJson = await outboxRes.json();
    const ops: Array<{
      opId: string;
      collection: string;
      docId: string;
      action: "upsert" | "delete";
      data?: Record<string, any>;
      baseUpdatedAt?: string | null;
    }> = Array.isArray(outboxJson?.operations) ? outboxJson.operations : [];

    if (ops.length === 0) {
      return { ok: true, synced: 0, failed: 0, conflicts: 0, health: "CONNECTED" };
    }

    let synced = 0;
    let failed = 0;
    let conflicts = 0;
    let lastErr: string | undefined;
    const ackedOpIds: string[] = [];

    for (const op of ops) {
      const colName = String(op.collection || "").toLowerCase().trim();
      const docId = String(op.docId || op.data?._id || op.data?.id || "").trim();
      const opId = String(op.opId || "").trim();
      if (!colName || !docId) {
        if (opId) ackedOpIds.push(opId);
        continue;
      }

      try {
        const docRef = doc(db, colName, docId);

        if (op.action === "delete") {
          const snap = await readDocPreferServer(docRef);
          if (snap.exists) {
            await deleteDoc(docRef);
          }
          const nowIso = new Date().toISOString();
          const tombId = `${colName}__${docId}`;
          await setDoc(
            doc(db, "synctombstones", tombId),
            sanitizeForFirestore({
              _id: tombId,
              id: tombId,
              collection: colName,
              docId,
              businessId,
              deletedAt: nowIso,
              updatedAt: nowIso,
              deletedByDevice: deviceId,
              opId: opId || `del-${tombId}-${Date.now().toString(36)}`,
            }),
            { merge: true }
          );
          if (opId) ackedOpIds.push(opId);
          synced++;
          continue;
        }

        const existingSnap = await readDocPreferServer(docRef);
        const existingDoc = existingSnap.exists
          ? { _id: docId, id: docId, ...(existingSnap.data || {}) }
          : null;

        // Protect immutable financial transactions from duplicate creation across devices
        if (!existingDoc && FINANCIAL_COLLECTIONS.has(colName) && op.data) {
          const dupCheck = await checkFinancialDuplicateInFirestore(colName, docId, businessId, op.data);
          if (dupCheck.duplicate) {
            if (opId) ackedOpIds.push(opId);
            synced++;
            continue;
          }
        }

        const writeNowIso = new Date().toISOString();
        const incomingPayload: Record<string, any> = {
          ...(op.data || {}),
          _id: docId,
          id: docId,
          businessId,
          originDeviceId: op.data?.originDeviceId || deviceId,
          updatedAt: writeNowIso,
          ...(opId ? { opId } : {}),
          ...(op.baseUpdatedAt ? { _baseUpdatedAt: op.baseUpdatedAt } : {}),
        };

        const resolved = resolveRecordConflict(existingDoc, incomingPayload, colName);

        if (resolved.action === "noop") {
          if (opId) ackedOpIds.push(opId);
          synced++;
          continue;
        }

        if (resolved.action === "conflict" && existingDoc) {
          await persistConflictToDexie(
            colName,
            docId,
            incomingPayload,
            existingDoc,
            resolved.conflictingFields || [],
            resolved.reason || "concurrent-financial-modification"
          );
          conflicts++;
          // Mark safely inspected conflict in cloud/local without overwriting authoritative financial figures
          const safePatch = sanitizeForFirestore(resolved.merged);
          await setDoc(docRef, safePatch, { merge: true });
          if (opId) ackedOpIds.push(opId);
          continue;
        }

        const toPersist = sanitizeForFirestore({
          ...resolved.merged,
          businessId,
          originDeviceId: resolved.merged?.originDeviceId || deviceId,
          updatedAt: writeNowIso,
        });
        await setDoc(docRef, toPersist, { merge: true });

        if (opId) ackedOpIds.push(opId);
        synced++;
      } catch (opErr: any) {
        failed++;
        const classified = classifyFirebaseError(opErr);
        lastErr = classified.message;
        if (classified.health === "PERMISSION_DENIED" || classified.health === "QUOTA_EXCEEDED") {
          recordFailureBackoff(classified.health, classified.message);
          break;
        }
      }
    }

    // Acknowledge ONLY the operations that Firestore actually confirmed
    if (ackedOpIds.length > 0) {
      await fetch("/api/offline/outbox", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Sync-Origin": "background-sync",
        },
        body: JSON.stringify({ ackedOpIds }),
      });
      await offlineDB.syncMeta.put({ key: "lastSyncTime", value: new Date().toISOString() });
    }

    if (failed === 0) {
      resetDirectFirebaseBackoff();
      diagnostics = {
        ...diagnostics,
        health: "CONNECTED",
        error: null,
        checkedAt: new Date().toISOString(),
      };
    } else if (lastErr && diagnostics.health === "CONNECTED") {
      recordFailureBackoff("NETWORK_ERROR", lastErr);
    }

    return {
      ok: failed === 0,
      synced,
      failed,
      conflicts,
      health: diagnostics.health,
      error: lastErr,
    };
  } catch (err: any) {
    const classified = classifyFirebaseError(err);
    recordFailureBackoff(classified.health, classified.message);
    return {
      ok: false,
      synced: 0,
      failed: 1,
      conflicts: 0,
      health: classified.health,
      error: classified.message,
    };
  }
}

export interface DirectPullResult {
  ok: boolean;
  updatedCount: number;
  deletedCount: number;
  health: DirectFirebaseHealth;
  error?: string;
}

/**
 * Downloads incremental changes + deletion tombstones directly from Cloud Firestore using
 * paginated cursor queries (400 docs/page) and streams them into Dexie + local-db JSON.
 */
export async function pullIncrementalDirectFromFirebase(
  businessId: string,
  deviceId: string,
  options: { forceFull?: boolean; collections?: string[]; force?: boolean } = {}
): Promise<DirectPullResult> {
  if (typeof window === "undefined" || !navigator.onLine) {
    return { ok: false, updatedCount: 0, deletedCount: 0, health: "NETWORK_ERROR", error: "offline" };
  }
  if (!options.force && diagnostics.backoffUntil > Date.now()) {
    return {
      ok: false,
      updatedCount: 0,
      deletedCount: 0,
      health: diagnostics.health,
      error: diagnostics.error || "Waiting for retry backoff",
    };
  }
  if (isDirectPullRunning) {
    return { ok: true, updatedCount: 0, deletedCount: 0, health: diagnostics.health };
  }

  const session = await verifyDirectFirebaseSession(businessId);
  if (session.health !== "CONNECTED" || !db) {
    return {
      ok: false,
      updatedCount: 0,
      deletedCount: 0,
      health: session.health,
      error: session.error || "Firebase not authenticated",
    };
  }

  isDirectPullRunning = true;
  let totalUpdated = 0;
  let totalDeleted = 0;
  let maxObservedUpdatedAt = "";

  try {
    const cursorRec = await offlineDB.syncMeta.get("lastDirectFirebaseCursor").catch(() => null);
    let sinceIso = options.forceFull ? "" : String(cursorRec?.value || "");
    if (!sinceIso && !options.forceFull) {
      const legacyCursor = await offlineDB.syncMeta.get("lastDeltaCursor").catch(() => null);
      if (legacyCursor?.value) {
        sinceIso = String(legacyCursor.value);
      } else {
        const storedVer =
          typeof localStorage !== "undefined" ? localStorage.getItem("alhadid_dataset_version") : null;
        const hasLocalParties = (await offlineDB.parties.count().catch(() => 0)) > 0;
        if (storedVer === SYNC_BACKUP_VERSION && hasLocalParties) {
          sinceIso = INITIAL_SEED_CURSOR;
        }
      }
    }

    const baseCols =
      Array.isArray(options.collections) && options.collections.length > 0
        ? options.collections.map((c) => c.toLowerCase())
        : [...ERP_SYNC_COLLECTIONS];
    const targetCols = Array.from(new Set([...baseCols, "synctombstones"]));

    for (const colName of targetCols) {
      let lastVisible: QueryDocumentSnapshot | null = null;

      for (let page = 0; page < MAX_DIRECT_PULL_PAGES; page++) {
        const constraints: any[] = [where("businessId", "==", businessId)];
        if (sinceIso) {
          constraints.push(where("updatedAt", ">", sinceIso));
        }
        constraints.push(orderBy("updatedAt", "asc"));
        constraints.push(limit(DIRECT_PULL_PAGE_SIZE));
        if (lastVisible) {
          constraints.push(startAfter(lastVisible));
        }

        const q = query(collection(db, colName), ...constraints);
        const snap = await getDocs(q);
        if (snap.empty) break;

        lastVisible = snap.docs[snap.docs.length - 1];

        if (colName === "synctombstones") {
          const tombs: any[] = [];
          snap.docs.forEach((d) => {
            const data = d.data() as Record<string, any>;
            const ts = toIsoTimestamp(data.updatedAt) || toIsoTimestamp(data.deletedAt);
            if (ts && ts > maxObservedUpdatedAt) maxObservedUpdatedAt = ts;
            tombs.push({ _id: d.id, id: d.id, ...data });
          });
          if (tombs.length > 0) {
            const applied = await applyRemoteDeltaPayload({}, tombs, "firebase-direct");
            totalDeleted += applied.deletedCount;
          }
        } else {
          const batchDocs: any[] = [];
          snap.docs.forEach((d) => {
            const data = d.data() as Record<string, any>;
            const ts = toIsoTimestamp(data.updatedAt) || toIsoTimestamp(data.createdAt);
            if (ts && ts > maxObservedUpdatedAt) maxObservedUpdatedAt = ts;
            // Still ingest even if own device updated elsewhere unless pending queue holds unsaved edit
            batchDocs.push({ _id: d.id, id: d.id, ...data });
          });
          if (batchDocs.length > 0) {
            const applied = await applyRemoteDeltaPayload({ [colName]: batchDocs }, [], "firebase-direct");
            totalUpdated += applied.updatedCount;
          }
        }

        if (snap.docs.length < DIRECT_PULL_PAGE_SIZE) break;
      }
    }

    const syncCompletedIso = new Date().toISOString();
    // Advance cursor ONLY after every page persisted cleanly
    if (!options.collections || options.collections.length === 0) {
      const baseCursorMs = maxObservedUpdatedAt
        ? Date.parse(maxObservedUpdatedAt)
        : Date.parse(syncCompletedIso);
      const safeCursor = !Number.isNaN(baseCursorMs)
        ? new Date(baseCursorMs - 1000).toISOString()
        : syncCompletedIso;
      await offlineDB.syncMeta.put({ key: "lastDirectFirebaseCursor", value: safeCursor });
    }
    await offlineDB.syncMeta.put({ key: "lastSyncTime", value: syncCompletedIso });

    resetDirectFirebaseBackoff();
    diagnostics = {
      ...diagnostics,
      health: "CONNECTED",
      error: null,
      checkedAt: syncCompletedIso,
    };

    return {
      ok: true,
      updatedCount: totalUpdated,
      deletedCount: totalDeleted,
      health: "CONNECTED",
    };
  } catch (err: any) {
    const classified = classifyFirebaseError(err);
    recordFailureBackoff(classified.health, classified.message);
    return {
      ok: false,
      updatedCount: totalUpdated,
      deletedCount: totalDeleted,
      health: classified.health,
      error: classified.message,
    };
  } finally {
    isDirectPullRunning = false;
  }
}

export async function attachDirectFirebaseListeners(
  businessId: string,
  deviceId: string
): Promise<boolean> {
  if (typeof window === "undefined" || !navigator.onLine || !db || !auth?.currentUser) {
    return false;
  }

  const desiredKey = `${auth.currentUser.uid}|${businessId}`;
  if (attachedListenerKey === desiredKey && directUnsubs.length > 0) {
    return true;
  }

  const session = await verifyDirectFirebaseSession(businessId);
  if (session.health !== "CONNECTED") {
    return false;
  }

  detachDirectFirebaseListeners();
  attachedListenerKey = desiredKey;

  const cursorRec = await offlineDB.syncMeta.get("lastDirectFirebaseCursor").catch(() => null);
  const sinceIso = String(cursorRec?.value || new Date(Date.now() - 5000).toISOString());

  const liveCols = [
    "parties",
    "items",
    "invoices",
    "cashreceipts",
    "bankreceipts",
    "cashpayments",
    "bankpayments",
    "journalentries",
    "expenses",
    "synctombstones",
  ];

  for (const colName of liveCols) {
    const q = query(
      collection(db, colName),
      where("businessId", "==", businessId),
      where("updatedAt", ">", sinceIso),
      orderBy("updatedAt", "asc"),
      limit(100)
    );

    const unsub = onSnapshot(
      q,
      async (snapshot) => {
        const changes: Record<string, any[]> = {};
        const tombstones: any[] = [];

        snapshot.docChanges().forEach((chg) => {
          const data = chg.doc.data() as Record<string, any>;
          if (colName === "synctombstones") {
            tombstones.push({ _id: chg.doc.id, id: chg.doc.id, ...data });
          } else if (chg.type !== "removed") {
            if (data.originDeviceId === deviceId) return;
            if (!changes[colName]) changes[colName] = [];
            changes[colName].push({ _id: chg.doc.id, id: chg.doc.id, ...data });
          }
        });

        if (Object.keys(changes).length > 0 || tombstones.length > 0) {
          await applyRemoteDeltaPayload(changes, tombstones, "firebase-direct-snapshot");
          await offlineDB.syncMeta.put({ key: "lastSyncTime", value: new Date().toISOString() });
        }
      },
      (err) => {
        const classified = classifyFirebaseError(err);
        recordFailureBackoff(classified.health, classified.message);
        broadcastRemoteDataUpdated({ source: "firebase-listener-error" });
      }
    );

    directUnsubs.push(unsub);
  }

  return true;
}

export function detachDirectFirebaseListeners(): void {
  if (directUnsubs.length > 0) {
    directUnsubs.forEach((unsub) => {
      try {
        unsub();
      } catch {
        // ignore unsubscribe error
      }
    });
    directUnsubs = [];
  }
  attachedListenerKey = "";
}
