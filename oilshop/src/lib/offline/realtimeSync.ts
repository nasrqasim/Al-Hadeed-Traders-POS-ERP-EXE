import { offlineDB } from "@/lib/dexie";
import { collection, onSnapshot, query, where, limit } from "firebase/firestore";
import { signInWithCustomToken } from "firebase/auth";
import { auth, db } from "@/lib/firebase/client";
import { ERP_SYNC_COLLECTIONS, SYNC_BACKUP_VERSION } from "@/lib/syncMetadata";
import { applyRemoteDeltaPayload, broadcastRemoteDataUpdated } from "./deltaApplier";
import {
  attachDirectFirebaseListeners,
  detachDirectFirebaseListeners,
  INITIAL_SEED_CURSOR,
  pullIncrementalDirectFromFirebase,
} from "./directFirebaseSync";

export { applyRemoteDeltaPayload, broadcastRemoteDataUpdated };

export interface ClientSyncConfig {
  mode: "cloud-hub" | "firebase-direct" | "remote-hub" | "local-only";
  hasCloudBridge: boolean;
  remoteConfigured: boolean;
  firebaseDirectEnabled: boolean;
  syncTransport: "auto" | "firebase-direct" | "remote-hub" | "local-only";
  cloudSyncUrl: string;
  businessId: string;
  deviceId: string;
  autoSyncEnabled: boolean;
  syncSecretToken?: string;
}

let cachedSyncConfig: ClientSyncConfig | null = null;
let cachedConfigAt = 0;
let activeEventSource: EventSource | null = null;
let activeHubUrlKey = "";
let firestoreUnsubs: Array<() => void> = [];
let firestoreListenersAttached = false;
let isDeltaPulling = false;
let pendingFollowupDelta = false;
const pendingSseCollections = new Set<string>();
let debouncePullTimer: ReturnType<typeof setTimeout> | null = null;
let lastRealtimeDeltaError: string | null = null;

export function getLastRealtimeError(): string | null {
  return lastRealtimeDeltaError;
}

export function setLastRealtimeError(msg: string | null): void {
  lastRealtimeDeltaError = msg;
}

export function invalidateCachedSyncConfig(): void {
  cachedSyncConfig = null;
  cachedConfigAt = 0;
}

export async function getClientSyncConfig(forceRefresh = false): Promise<ClientSyncConfig> {
  if (!forceRefresh && cachedSyncConfig && Date.now() - cachedConfigAt < 10000) {
    return cachedSyncConfig;
  }

  let desktopCfg: any = null;
  if (typeof window !== "undefined" && window.alhadidDesktop?.getSyncConfig) {
    try {
      desktopCfg = await window.alhadidDesktop.getSyncConfig();
    } catch {}
  }

  let serverCfg: any = null;
  try {
    const res = await fetch("/api/sync/config", {
      headers: { "X-Sync-Origin": "background-sync" },
      cache: "no-store",
    });
    if (res.ok) {
      serverCfg = await res.json();
    }
  } catch {}

  const rawHubUrl =
    desktopCfg && typeof desktopCfg.cloudSyncUrl === "string"
      ? desktopCfg.cloudSyncUrl
      : serverCfg?.cloudSyncUrl || "";
  const cloudSyncUrl = String(rawHubUrl).trim().replace(/\/+$/, "");
  const hasCloudBridge = Boolean(serverCfg?.hasCloudBridge);
  const remoteConfigured = Boolean(cloudSyncUrl);

  const rawTransport = String(
    desktopCfg?.syncTransport || serverCfg?.syncTransport || "auto"
  ).trim();
  const syncTransport: ClientSyncConfig["syncTransport"] =
    rawTransport === "firebase-direct" ||
    rawTransport === "remote-hub" ||
    rawTransport === "local-only"
      ? rawTransport
      : "auto";

  const hasSignedInFirebaseUser = Boolean(auth && auth.currentUser);
  const firebaseDirectEnabled = Boolean(
    desktopCfg?.firebaseDirectEnabled ??
      serverCfg?.firebaseDirectEnabled ??
      (syncTransport === "firebase-direct" || (!remoteConfigured && hasSignedInFirebaseUser))
  );

  let mode: ClientSyncConfig["mode"] = "local-only";
  if (hasCloudBridge) {
    mode = "cloud-hub";
  } else if (syncTransport === "local-only") {
    mode = "local-only";
  } else if (syncTransport === "firebase-direct" || (firebaseDirectEnabled && !remoteConfigured)) {
    mode = "firebase-direct";
  } else if (remoteConfigured) {
    mode = "remote-hub";
  } else if (firebaseDirectEnabled) {
    mode = "firebase-direct";
  }

  cachedSyncConfig = {
    mode,
    hasCloudBridge,
    remoteConfigured,
    firebaseDirectEnabled,
    syncTransport,
    cloudSyncUrl,
    businessId: String(desktopCfg?.businessId || serverCfg?.businessId || "al-hadeed-traders-main"),
    deviceId: String(desktopCfg?.deviceId || serverCfg?.deviceId || "browser-client"),
    autoSyncEnabled: desktopCfg?.autoSyncEnabled !== false && serverCfg?.autoSyncEnabled !== false,
    syncSecretToken: String(
      desktopCfg && typeof desktopCfg.syncSecretToken === "string"
        ? desktopCfg.syncSecretToken
        : ""
    ),
  };
  cachedConfigAt = Date.now();
  return cachedSyncConfig;
}

export function buildHubHeaders(cfg: ClientSyncConfig): Record<string, string> {
  return {
    "Content-Type": "application/json",
    "X-Alhadid-Business-Id": cfg.businessId,
    "X-Alhadid-Device-Id": cfg.deviceId,
    ...(cfg.syncSecretToken ? { "X-Alhadid-Sync-Secret": cfg.syncSecretToken } : {}),
  };
}

export async function pullIncrementalDelta(
  options: { forceFull?: boolean; collections?: string[]; force?: boolean } = {}
): Promise<{
  ok: boolean;
  updatedCount: number;
  deletedCount: number;
  error?: string;
}> {
  if (typeof window === "undefined" || !navigator.onLine) {
    return { ok: false, updatedCount: 0, deletedCount: 0, error: "offline" };
  }
  if (isDeltaPulling) {
    if (Array.isArray(options.collections)) {
      options.collections.forEach((c) => pendingSseCollections.add(c));
    }
    pendingFollowupDelta = true;
    return { ok: true, updatedCount: 0, deletedCount: 0 };
  }

  const cfg = await getClientSyncConfig();

  if (cfg.mode === "firebase-direct") {
    const directRes = await pullIncrementalDirectFromFirebase(
      cfg.businessId,
      cfg.deviceId,
      options
    );
    lastRealtimeDeltaError = directRes.ok ? null : directRes.error || "Firebase sync failed";
    return {
      ok: directRes.ok,
      updatedCount: directRes.updatedCount,
      deletedCount: directRes.deletedCount,
      error: directRes.error,
    };
  }

  if (!cfg.hasCloudBridge && !cfg.cloudSyncUrl) {
    return { ok: true, updatedCount: 0, deletedCount: 0 };
  }

  const scopedCols = Array.isArray(options.collections) && options.collections.length > 0 ? options.collections : null;
  isDeltaPulling = true;
  pendingFollowupDelta = false;
  const ac = typeof AbortController !== "undefined" ? new AbortController() : null;
  const abortTimer = ac ? setTimeout(() => ac.abort(), 30000) : null;
  try {
    const cursorRecord = await offlineDB.syncMeta.get("lastDeltaCursor").catch(() => null);
    let since = options.forceFull ? "" : String(cursorRecord?.value || "");
    if (!since && !options.forceFull) {
      const storedVer = typeof localStorage !== "undefined" ? localStorage.getItem("alhadid_dataset_version") : null;
      const hasLocalParties = (await offlineDB.parties.count().catch(() => 0)) > 0;
      if (storedVer === SYNC_BACKUP_VERSION && hasLocalParties) {
        since = INITIAL_SEED_CURSOR;
      }
    }
    const baseUrl = cfg.cloudSyncUrl || "";
    const params = new URLSearchParams();
    params.set("businessId", cfg.businessId);
    if (since) params.set("since", since);
    if (scopedCols) {
      params.set("collections", scopedCols.join(","));
    } else if (!since) {
      params.set("collections", ERP_SYNC_COLLECTIONS.join(","));
    }

    const url = `${baseUrl}/api/sync/delta?${params.toString()}`;
    const res = await fetch(url, {
      headers: {
        ...buildHubHeaders(cfg),
        "X-Sync-Origin": "background-sync",
      },
      cache: "no-store",
      ...(ac ? { signal: ac.signal } : {}),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => `HTTP ${res.status}`);
      lastRealtimeDeltaError = errText.slice(0, 150);
      return { ok: false, updatedCount: 0, deletedCount: 0, error: lastRealtimeDeltaError };
    }

    const json = await res.json();
    if (!json?.ok) {
      lastRealtimeDeltaError = json?.error || "Delta sync rejected";
      return { ok: false, updatedCount: 0, deletedCount: 0, error: lastRealtimeDeltaError || undefined };
    }

    const applied = await applyRemoteDeltaPayload(json.changes, json.tombstones, json.source || "cloud-hub");
    if (json.serverTime && !scopedCols) {
      const parsedMs = Date.parse(String(json.serverTime));
      const safeCursor = !Number.isNaN(parsedMs) ? new Date(parsedMs - 1000).toISOString() : String(json.serverTime);
      await offlineDB.syncMeta.put({ key: "lastDeltaCursor", value: safeCursor });
      await offlineDB.syncMeta.put({ key: "lastSyncTime", value: String(json.serverTime) });
    } else if (json.serverTime) {
      await offlineDB.syncMeta.put({ key: "lastSyncTime", value: String(json.serverTime) });
    }
    lastRealtimeDeltaError = null;
    return {
      ok: true,
      updatedCount: applied.updatedCount,
      deletedCount: applied.deletedCount,
    };
  } catch (err: any) {
    lastRealtimeDeltaError = err?.message || "Hub connection unreachable";
    return { ok: false, updatedCount: 0, deletedCount: 0, error: lastRealtimeDeltaError || undefined };
  } finally {
    if (abortTimer) clearTimeout(abortTimer);
    isDeltaPulling = false;
    if (pendingFollowupDelta || pendingSseCollections.size > 0) {
      const nextCols = pendingSseCollections.size > 0 ? Array.from(pendingSseCollections) : undefined;
      pendingSseCollections.clear();
      pendingFollowupDelta = false;
      scheduleDeltaPull(80, nextCols);
    }
  }
}

function scheduleDeltaPull(delayMs = 150, collections?: string[]): void {
  if (Array.isArray(collections)) {
    collections.forEach((c) => pendingSseCollections.add(c));
  }
  if (debouncePullTimer) clearTimeout(debouncePullTimer);
  debouncePullTimer = setTimeout(() => {
    const cols = pendingSseCollections.size > 0 ? Array.from(pendingSseCollections) : undefined;
    pendingSseCollections.clear();
    pullIncrementalDelta(cols ? { collections: cols } : {}).catch(() => {});
  }, delayMs);
}

async function attachFirestoreNativeSnapshotsIfAuthenticated(cfg: ClientSyncConfig): Promise<void> {
  if (firestoreListenersAttached || !auth || typeof window === "undefined") return;
  try {
    const tokenRes = await fetch("/api/auth/firebase-token", {
      headers: { "X-Sync-Origin": "background-sync" },
    });
    if (!tokenRes.ok) return;
    const tokenJson = await tokenRes.json().catch(() => null);
    if (!tokenJson?.ok || !tokenJson?.customToken) return;

    await signInWithCustomToken(auth, tokenJson.customToken);
    if (!auth.currentUser) return;

    firestoreListenersAttached = true;
    const cursorRecord = await offlineDB.syncMeta.get("lastDeltaCursor").catch(() => null);
    const sinceIso = String(cursorRecord?.value || new Date().toISOString());
    const liveCols = ["parties", "items", "invoices", "cashreceipts", "bankreceipts", "cashpayments", "bankpayments", "synctombstones"];

    for (const colName of liveCols) {
      const q = query(collection(db, colName), where("updatedAt", ">", sinceIso), limit(100));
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
              if (data.originDeviceId === cfg.deviceId) return;
              if (!changes[colName]) changes[colName] = [];
              changes[colName].push({ _id: chg.doc.id, id: chg.doc.id, ...data });
            }
          });
          if (Object.keys(changes).length > 0 || tombstones.length > 0) {
            await applyRemoteDeltaPayload(changes, tombstones, "firestore-snapshot");
          }
        },
        (err) => {
          console.warn(`[Firestore Snapshot] Listener paused for ${colName}:`, err?.message || err);
        }
      );
      firestoreUnsubs.push(unsub);
    }
  } catch {
    // Gracefully skip custom-token snapshot when Firebase Admin/Auth unavailable
  }
}

export async function startRealtimeSyncListeners(): Promise<void> {
  if (typeof window === "undefined" || !navigator.onLine) return;
  const cfg = await getClientSyncConfig();

  if (cfg.mode === "firebase-direct") {
    if (activeEventSource) {
      try {
        activeEventSource.close();
      } catch {}
      activeEventSource = null;
      activeHubUrlKey = "";
    }
    await attachDirectFirebaseListeners(cfg.businessId, cfg.deviceId);
    return;
  }

  detachDirectFirebaseListeners();

  if (!cfg.hasCloudBridge && !cfg.cloudSyncUrl) return;

  const baseUrl = cfg.cloudSyncUrl || "";
  const desiredKey = `${baseUrl}|${cfg.businessId}`;

  if (activeEventSource && activeHubUrlKey === desiredKey) {
    return;
  }

  stopRealtimeSyncListeners();
  activeHubUrlKey = desiredKey;

  const params = new URLSearchParams();
  params.set("businessId", cfg.businessId);
  if (cfg.syncSecretToken) params.set("syncSecret", cfg.syncSecretToken);
  const sseUrl = `${baseUrl}/api/sync/events?${params.toString()}`;

  try {
    const es = new EventSource(sseUrl);
    activeEventSource = es;

    es.addEventListener("connected", () => {
      scheduleDeltaPull(100);
    });

    es.addEventListener("change", (event) => {
      try {
        const data = JSON.parse((event as MessageEvent).data || "{}");
        if (data?.originDeviceId && data.originDeviceId === cfg.deviceId) {
          return;
        }
        const col = typeof data?.collection === "string" && data.collection ? data.collection : "";
        if (col === "userheartbeats") return;
        scheduleDeltaPull(80, col ? [col] : undefined);
        return;
      } catch {}
      scheduleDeltaPull(120);
    });

    es.onerror = () => {
      // Browser EventSource auto-reconnects; incremental polling remains active as fallback
    };
  } catch (err) {
    console.warn("[RealtimeSync] Failed to open SSE stream:", err);
  }

  attachFirestoreNativeSnapshotsIfAuthenticated(cfg).catch(() => {});
}

export function stopRealtimeSyncListeners(): void {
  detachDirectFirebaseListeners();
  if (activeEventSource) {
    try {
      activeEventSource.close();
    } catch {}
    activeEventSource = null;
    activeHubUrlKey = "";
  }
  if (firestoreUnsubs.length > 0) {
    firestoreUnsubs.forEach((u) => {
      try {
        u();
      } catch {}
    });
    firestoreUnsubs = [];
    firestoreListenersAttached = false;
  }
}
