import {
  collection as clientCollection,
  doc as clientDoc,
  getDoc as clientGetDoc,
  getDocs as clientGetDocs,
  setDoc as clientSetDoc,
  updateDoc as clientUpdateDoc,
  deleteDoc as clientDeleteDoc,
  query as clientQuery,
  where as clientWhere,
  orderBy as clientOrderBy,
  limit as clientLimit,
  startAfter as clientStartAfter,
  writeBatch as clientWriteBatch
} from "firebase/firestore";
import { db as sharedClientDb } from "../firebase/client";
import { adminDb } from "./admin";
import { queryFallbackDocs, getFallbackDoc, saveFallbackDoc, deleteFallbackDoc, commitFallbackBatch, recordTombstoneLocal, FallbackBatchOp } from "./fallbackStore";
import { isCloudBridgeConfigured, restGetCollection, restGetDoc, restSetDoc, restDeleteDoc, restCommitBatch } from "./cloudRestBridge";

export const db = sharedClientDb;

const isServer = typeof window === "undefined";

const gFsState = globalThis as unknown as { __alhadidGrpcDisabledUntil?: number };

function tripGrpcCircuitBreaker(): void {
  gFsState.__alhadidGrpcDisabledUntil = Date.now() + 10 * 60 * 1000;
}

export function hasActiveAdminDb(): boolean {
  if (Date.now() < (gFsState.__alhadidGrpcDisabledUntil || 0)) {
    return false;
  }
  return Boolean(
    isServer &&
      process.env.ALHADID_OFFLINE_ONLY !== "1" &&
      adminDb &&
      typeof (adminDb as any).collection === "function"
  );
}

export function hasActiveCloudConnection(): boolean {
  return hasActiveAdminDb() || (isServer && process.env.ALHADID_OFFLINE_ONLY !== "1" && isCloudBridgeConfigured());
}

function generateLocalDocId(): string {
  try {
    const req = eval("require") as NodeRequire;
    const cryptoMod = req("crypto") as typeof import("crypto");
    return cryptoMod.randomBytes(12).toString("hex");
  } catch {
    return `${Date.now().toString(16)}${Math.random().toString(16).slice(2, 14)}`.slice(0, 24);
  }
}

const COLLECTION_MAP: Record<string, string> = {
  "journal_entries": "journalentries",
  "journal_entry": "journalentries",
  "cash_receipts": "cashreceipts",
  "cash_receipt": "cashreceipts",
  "bank_receipts": "bankreceipts",
  "bank_receipt": "bankreceipts",
  "cash_payments": "cashpayments",
  "cash_payment": "cashpayments",
  "bank_payments": "bankpayments",
  "bank_payment": "bankpayments",
  "financial_years": "financialyears",
  "financial_year": "financialyears",
  "shop_profiles": "shopprofiles",
  "shop_profile": "shopprofiles",
  "print_formats": "printformats",
  "print_format": "printformats",
  "inventory_settings": "inventorysettings",
  "inventory_setting": "inventorysettings",
  "document_settings": "documentsettings",
  "document_setting": "documentsettings",
  "message_logs": "messagelogs",
  "message_log": "messagelogs",
  "salary_advances": "salaryadvances",
  "salary_advance": "salaryadvances",
  "salary_loans": "salaryloans",
  "salary_loan": "salaryloans",
  "opening_balances": "openingbalances",
  "opening_balance": "openingbalances",
  "product_serials": "productserials",
  "product_serial": "productserials",
  "purchase_orders": "purchaseorders",
  "purchase_order": "purchaseorders",
  "sale_orders": "saleorders",
  "sale_order": "saleorders",
  "vehicle_logs": "vehiclelogs",
  "vehicle_log": "vehiclelogs",
  "stock_logs": "stocklogs",
  "stock_log": "stocklogs",
  "other_incomes": "otherincomes",
  "other_income": "otherincomes",
  "salary_settlements": "salarysettlements",
  "salary_settlement": "salarysettlements",
  "system_logs": "systemlogs",
  "system_log": "systemlogs"
};

export function normalizeCollectionName(name: string): string {
  if (!name) return name;
  const lower = name.toLowerCase();
  if (COLLECTION_MAP[lower]) return COLLECTION_MAP[lower];
  return name;
}

export function collection(...args: any[]): any {
  if (isServer) {
    let path = "";
    if (typeof args[0] === "string") {
      path = args.map(a => typeof a === 'string' ? normalizeCollectionName(a) : a).filter(Boolean).join("/");
    } else if (args[0] && args[0].__isServer) {
      path = [args[0].path, ...args.slice(1).map(a => typeof a === 'string' ? normalizeCollectionName(a) : a)].filter(Boolean).join("/");
    } else {
      path = args.slice(1).map(a => typeof a === 'string' ? normalizeCollectionName(a) : a).filter(Boolean).join("/");
    }
    return { __isServer: true, path };
  }
  const normalizedArgs = args.map(arg => typeof arg === 'string' ? normalizeCollectionName(arg) : arg);
  return (clientCollection as any)(...normalizedArgs);
}

export function doc(...args: any[]): any {
  if (isServer) {
    let path = "";
    if (typeof args[0] === "string") {
      path = args.map(a => typeof a === 'string' ? normalizeCollectionName(a) : a).filter(Boolean).join("/");
    } else if (args[0] && args[0].__isServer) {
      path = [args[0].path, ...args.slice(1).map(a => typeof a === 'string' ? normalizeCollectionName(a) : a)].filter(Boolean).join("/");
    } else {
      path = args.slice(1).map(a => typeof a === 'string' ? normalizeCollectionName(a) : a).filter(Boolean).join("/");
    }
    if (path.endsWith('/') || !path.includes('/')) {
      const autoId = hasActiveAdminDb()
        ? adminDb.collection(path || 'tmp').doc().id
        : generateLocalDocId();
      path = path ? `${path}/${autoId}` : autoId;
    }
    return { __isServer: true, isDoc: true, path, id: path.split('/').pop() };
  }
  const normalizedArgs = args.map(arg => typeof arg === 'string' ? normalizeCollectionName(arg) : arg);
  return (clientDoc as any)(...normalizedArgs);
}

export function query(colRef: any, ...constraints: any[]): any {
  if (isServer) {
    return {
      __isServer: true,
      path: colRef.path,
      constraints: [...(colRef.constraints || []), ...constraints]
    };
  }
  return (clientQuery as any)(colRef, ...constraints);
}

export function where(field: string, op: any, val: any): any {
  if (isServer) {
    return { type: "where", field, op, val };
  }
  return clientWhere(field, op, val);
}

export function orderBy(field: string, dir?: any): any {
  if (isServer) {
    return { type: "orderBy", field, dir };
  }
  return clientOrderBy(field, dir);
}

export function limit(n: number): any {
  if (isServer) {
    return { type: "limit", n };
  }
  return clientLimit(n);
}

export function startAfter(...values: any[]): any {
  if (isServer) {
    return { type: "startAfter", values };
  }
  return clientStartAfter(...values);
}

function withTimeout<T>(promise: Promise<T>, ms: number = 1200): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) => setTimeout(() => reject(new Error("Firestore timeout")), ms))
  ]);
}

export async function getDocs(target: any): Promise<any> {
  if (isServer) {
    if (hasActiveAdminDb()) {
      try {
        let ref: any = adminDb.collection(target.path);
        if (target.constraints) {
          for (const c of target.constraints) {
            if (c.type === "where") ref = ref.where(c.field, c.op, c.val);
            if (c.type === "orderBy") ref = ref.orderBy(c.field, c.dir);
            if (c.type === "startAfter") ref = ref.startAfter(...(c.values || []));
            if (c.type === "limit") ref = ref.limit(c.n);
          }
        }
        const snap: any = await withTimeout<any>(ref.get(), 2500);
        if (snap && snap.docs) {
          return {
            forEach: (cb: any) => snap.docs.forEach((doc: any) => cb({ id: doc.id, data: () => doc.data() })),
            docs: snap.docs.map((doc: any) => ({ id: doc.id, data: () => doc.data() })),
            empty: snap.empty,
            size: snap.size
          };
        }
      } catch (err: any) {
        tripGrpcCircuitBreaker();
        console.warn(`Firestore getDocs warning for [${target.path}], checking REST/fallback:`, err?.message || err);
      }
    }

    if (isCloudBridgeConfigured() && !target.constraints?.length) {
      try {
        const colName = target.path.split('/').pop() || target.path;
        const restList = await restGetCollection(colName);
        if (restList.length > 0) {
          return {
            forEach: (cb: any) => restList.forEach((item: any) => cb({ id: item._id || item.id, data: () => item })),
            docs: restList.map((item: any) => ({ id: item._id || item.id, data: () => item })),
            empty: false,
            size: restList.length,
          };
        }
      } catch (err: any) {
        console.warn(`Firestore REST getDocs fallback for [${target.path}]:`, err?.message || err);
      }
    }

    const colName = target.path.split('/').pop() || target.path;
    const fallbackList = queryFallbackDocs(colName, target.constraints);
    return {
      forEach: (cb: any) => fallbackList.forEach((item: any) => cb({ id: item._id || item.id, data: () => item })),
      docs: fallbackList.map((item: any) => ({ id: item._id || item.id, data: () => item })),
      empty: fallbackList.length === 0,
      size: fallbackList.length
    };
  }
  return clientGetDocs(target);
}

export async function getDoc(target: any): Promise<any> {
  if (isServer) {
    if (hasActiveAdminDb()) {
      try {
        const snap: any = await withTimeout<any>(adminDb.doc(target.path).get(), 2500);
        if (snap && snap.exists) {
          return {
            exists: () => snap.exists,
            data: () => snap.data(),
            id: snap.id
          };
        }
      } catch (err: any) {
        tripGrpcCircuitBreaker();
        console.warn(`Firestore getDoc warning for [${target.path}], checking REST/fallback:`, err?.message || err);
      }
    }

    const parts = target.path.split('/');
    const docId = parts.pop();
    const colName = parts.pop();

    if (isCloudBridgeConfigured() && colName && docId) {
      try {
        const restDoc = await restGetDoc(colName, docId);
        if (restDoc) {
          return {
            exists: () => true,
            data: () => restDoc,
            id: docId,
          };
        }
      } catch (err: any) {
        console.warn(`Firestore REST getDoc fallback for [${target.path}]:`, err?.message || err);
      }
    }

    const fallbackItem = getFallbackDoc(colName || '', docId || '');
    return {
      exists: () => !!fallbackItem,
      data: () => fallbackItem,
      id: docId
    };
  }
  return clientGetDoc(target);
}

function sanitizeData(obj: any): any {
  if (obj === undefined) return null;
  if (obj === null || typeof obj !== "object") return obj;
  if (obj instanceof Date) return obj.toISOString();
  if (Array.isArray(obj)) {
    return obj.map(item => sanitizeData(item));
  }
  const clean: Record<string, any> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value !== undefined) {
      clean[key] = sanitizeData(value);
    }
  }
  return clean;
}

export async function setDoc(target: any, data: any, options?: any): Promise<any> {
  if (isServer) {
    const devId = process.env.ALHADID_DEVICE_ID || "server";
    const now = new Date().toISOString();
    const clean = sanitizeData({
      ...data,
      originDeviceId: data?.originDeviceId || devId,
      updatedAt: data?.updatedAt || now,
    });
    const parts = target.path.split('/');
    const docId = parts.pop();
    const colName = parts.pop();
    if (colName && docId) {
      saveFallbackDoc(colName, docId, clean);
    }
    if (!hasActiveCloudConnection()) {
      return { success: true };
    }
    if (hasActiveAdminDb()) {
      try {
        return await withTimeout(adminDb.doc(target.path).set(clean, options || {}), 3000);
      } catch (err: any) {
        tripGrpcCircuitBreaker();
        console.warn(`Firestore setDoc error for [${target.path}], trying REST fallback:`, err?.message || err);
      }
    }
    if (isCloudBridgeConfigured() && colName && docId) {
      try {
        await restSetDoc(colName, docId, clean, Boolean(options?.merge !== false));
        return { success: true };
      } catch (err: any) {
        console.warn(`Firestore REST setDoc failed for [${target.path}] (saved locally):`, err?.message || err);
      }
    }
    return { success: true };
  }
  return clientSetDoc(target, sanitizeData(data), options);
}

export async function updateDoc(target: any, data: any): Promise<any> {
  if (isServer) {
    const devId = process.env.ALHADID_DEVICE_ID || "server";
    const clean = sanitizeData({
      ...data,
      originDeviceId: data?.originDeviceId || devId,
      updatedAt: data?.updatedAt || new Date().toISOString(),
    });
    const parts = target.path.split('/');
    const docId = parts.pop();
    const colName = parts.pop();
    if (colName && docId) {
      saveFallbackDoc(colName, docId, clean);
    }
    if (!hasActiveCloudConnection()) {
      return { success: true };
    }
    if (hasActiveAdminDb()) {
      try {
        return await withTimeout(adminDb.doc(target.path).update(clean), 3000);
      } catch (err: any) {
        tripGrpcCircuitBreaker();
        console.warn(`Firestore updateDoc error for [${target.path}], trying REST fallback:`, err?.message || err);
      }
    }
    if (isCloudBridgeConfigured() && colName && docId) {
      try {
        await restSetDoc(colName, docId, clean, true);
        return { success: true };
      } catch (err: any) {
        console.warn(`Firestore REST updateDoc failed for [${target.path}] (updated locally):`, err?.message || err);
      }
    }
    return { success: true };
  }
  return clientUpdateDoc(target, sanitizeData(data));
}

export async function deleteDoc(target: any): Promise<any> {
  if (isServer) {
    const devId = process.env.ALHADID_DEVICE_ID || "server";
    const parts = target.path.split('/');
    const docId = parts.pop();
    const colName = parts.pop();
    let tombstone: any = null;
    if (colName && docId) {
      deleteFallbackDoc(colName, docId, devId);
      tombstone = recordTombstoneLocal(colName, docId, devId);
    }
    if (!hasActiveCloudConnection()) {
      return { success: true };
    }
    if (hasActiveAdminDb()) {
      try {
        const res = await withTimeout(adminDb.doc(target.path).delete(), 3000);
        if (tombstone) {
          await adminDb.collection("sync_tombstones").doc(tombstone.id).set(tombstone).catch(() => {});
        }
        return res;
      } catch (err: any) {
        tripGrpcCircuitBreaker();
        console.warn(`Firestore deleteDoc error for [${target.path}], trying REST fallback:`, err?.message || err);
      }
    }
    if (isCloudBridgeConfigured() && colName && docId) {
      try {
        await restDeleteDoc(colName, docId);
        if (tombstone) {
          await restSetDoc("sync_tombstones", tombstone.id, tombstone, false).catch(() => {});
        }
        return { success: true };
      } catch (err: any) {
        console.warn(`Firestore REST deleteDoc failed for [${target.path}] (deleted locally):`, err?.message || err);
      }
    }
    return { success: true };
  }
  return clientDeleteDoc(target);
}

export function writeBatch(): any {
  if (isServer) {
    const localOps: FallbackBatchOp[] = [];
    const devId = process.env.ALHADID_DEVICE_ID || "server";
    const parsePath = (docRef: any) => {
      const parts = String(docRef?.path || "").split("/");
      const docId = parts.pop() || "";
      const colName = parts.pop() || "";
      return { colName, docId };
    };

    if (!hasActiveCloudConnection()) {
      return {
        set: (docRef: any, data: any) => {
          const { colName, docId } = parsePath(docRef);
          if (colName && docId) localOps.push({ type: "set", colName, docId, data: sanitizeData(data) });
        },
        update: (docRef: any, data: any) => {
          const { colName, docId } = parsePath(docRef);
          if (colName && docId) localOps.push({ type: "update", colName, docId, data: sanitizeData(data) });
        },
        delete: (docRef: any) => {
          const { colName, docId } = parsePath(docRef);
          if (colName && docId) localOps.push({ type: "delete", colName, docId });
        },
        commit: async () => {
          commitFallbackBatch(localOps);
          return true;
        },
      };
    }

    const batch = hasActiveAdminDb() ? adminDb.batch() : null;
    const restOps: Array<{ type: "set" | "update" | "delete"; colName: string; docId: string; data?: any }> = [];
    return {
      set: (docRef: any, data: any, options?: any) => {
        const clean = sanitizeData({ ...data, originDeviceId: data?.originDeviceId || devId, updatedAt: data?.updatedAt || new Date().toISOString() });
        const { colName, docId } = parsePath(docRef);
        if (colName && docId) {
          localOps.push({ type: "set", colName, docId, data: clean });
          restOps.push({ type: "set", colName, docId, data: clean });
        }
        return batch ? batch.set(adminDb.doc(docRef.path), clean, options || {}) : undefined;
      },
      update: (docRef: any, data: any) => {
        const clean = sanitizeData({ ...data, originDeviceId: data?.originDeviceId || devId, updatedAt: data?.updatedAt || new Date().toISOString() });
        const { colName, docId } = parsePath(docRef);
        if (colName && docId) {
          localOps.push({ type: "update", colName, docId, data: clean });
          restOps.push({ type: "update", colName, docId, data: clean });
        }
        return batch ? batch.update(adminDb.doc(docRef.path), clean) : undefined;
      },
      delete: (docRef: any) => {
        const { colName, docId } = parsePath(docRef);
        if (colName && docId) {
          localOps.push({ type: "delete", colName, docId });
          restOps.push({ type: "delete", colName, docId });
          const now = new Date().toISOString();
          const tombId = `${colName.toLowerCase()}__${docId}`;
          restOps.push({
            type: "set",
            colName: "sync_tombstones",
            docId: tombId,
            data: { collection: colName.toLowerCase(), docId, deletedAt: now, updatedAt: now, deletedByDevice: devId },
          });
        }
        return batch ? batch.delete(adminDb.doc(docRef.path)) : undefined;
      },
      commit: async () => {
        commitFallbackBatch(localOps);
        if (batch) {
          try {
            return await withTimeout(batch.commit(), 3500);
          } catch (err: any) {
            tripGrpcCircuitBreaker();
            console.warn("Firestore writeBatch warning, trying REST fallback:", err?.message || err);
          }
        }
        if (isCloudBridgeConfigured()) {
          try {
            await restCommitBatch(restOps);
            return true;
          } catch (err: any) {
            console.warn("Firestore REST writeBatch warning (committed locally):", err?.message || err);
          }
        }
        return true;
      }
    };
  }
  return clientWriteBatch(db);
}

// Recursively convert Firestore Timestamps to ISO date strings
function convertTimestamps(obj: any): any {
  if (!obj || typeof obj !== "object") return obj;
  if (typeof obj.toDate === "function") {
    try {
      return obj.toDate().toISOString();
    } catch {
      return obj;
    }
  }
  if (
    (typeof obj._seconds === "number" && typeof obj._nanoseconds === "number") ||
    (typeof obj.seconds === "number" && typeof obj.nanoseconds === "number")
  ) {
    const sec = typeof obj._seconds === "number" ? obj._seconds : obj.seconds;
    try {
      return new Date(sec * 1000).toISOString();
    } catch {
      return obj;
    }
  }
  if (Array.isArray(obj)) {
    return obj.map(convertTimestamps);
  }
  const result: Record<string, any> = {};
  for (const [key, value] of Object.entries(obj)) {
    result[key] = convertTimestamps(value);
  }
  return result;
}

// Helper to convert Firestore Document Snapshots to clean JavaScript objects
export function snapToData(docSnap: any) {
  if (!docSnap || !docSnap.exists()) return null;
  const rawData = docSnap.data();
  const data = convertTimestamps(rawData);
  return {
    _id: docSnap.id,
    id: docSnap.id,
    ...data
  };
}

// Helper to convert QuerySnapshot to array of JavaScript objects
export function querySnapToData(querySnap: any) {
  const list: any[] = [];
  if (!querySnap) return list;
  querySnap.forEach((d: any) => {
    const rawData = d.data();
    const data = convertTimestamps(rawData);
    list.push({
      _id: d.id,
      id: d.id,
      ...data
    });
  });
  return list;
}
