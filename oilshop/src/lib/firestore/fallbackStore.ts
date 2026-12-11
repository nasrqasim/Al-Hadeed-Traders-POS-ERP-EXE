import partiesData from "@/data/backup/parties.json";
import itemsData from "@/data/backup/items.json";
import invoicesData from "@/data/backup/invoices.json";
import cashReceiptsData from "@/data/backup/cashreceipts.json";
import bankReceiptsData from "@/data/backup/bankreceipts.json";
import cashPaymentsData from "@/data/backup/cashpayments.json";
import bankPaymentsData from "@/data/backup/bankpayments.json";
import journalEntriesData from "@/data/backup/journalentries.json";
import categoriesData from "@/data/backup/categories.json";
import accountsData from "@/data/backup/accounts.json";
import banksData from "@/data/backup/banks.json";
import shopProfilesData from "@/data/backup/shopprofiles.json";
import unitsData from "@/data/backup/units.json";
import financialYearsData from "@/data/backup/financialyears.json";
import openingBalancesData from "@/data/backup/openingbalances.json";
import printFormatsData from "@/data/backup/printformats.json";
import documentSettingsData from "@/data/backup/documentsettings.json";
import inventorySettingsData from "@/data/backup/inventorysettings.json";
import otherIncomesData from "@/data/backup/otherincomes.json";
import payRollsData from "@/data/backup/payrolls.json";
import salaryAdvancesData from "@/data/backup/salaryadvances.json";
import salaryLoansData from "@/data/backup/salaryloans.json";
import salarySettlementsData from "@/data/backup/salarysettlements.json";
import usersData from "@/data/backup/users.json";
import employeesData from "@/data/backup/employees.json";
import messageLogsData from "@/data/backup/messagelogs.json";
import locationsData from "@/data/backup/locations.json";
import regionsData from "@/data/backup/regions.json";
import jobsData from "@/data/backup/jobs.json";
import rolesData from "@/data/backup/roles.json";
import purchaseOrdersData from "@/data/backup/purchaseorders.json";
import saleOrdersData from "@/data/backup/saleorders.json";
import stockLogsData from "@/data/backup/stocklogs.json";
import vehicleLogsData from "@/data/backup/vehiclelogs.json";
import expensesData from "@/data/backup/expenses.json";
import productSerialsData from "@/data/backup/productserials.json";
import systemLogsData from "@/data/backup/systemlogs.json";

export interface StoreChangeEvent {
  seq: number;
  collection: string;
  docId: string;
  action: "upsert" | "delete";
  updatedAt: string;
  originDeviceId?: string;
}

interface GlobalFallbackState {
  memoryStore: Map<string, any[]>;
  diskLoadedCollections: Set<string>;
  changeSeq: number;
  changeListeners: Set<(event: StoreChangeEvent) => void>;
}

const g = globalThis as unknown as { __alhadidFallbackState?: GlobalFallbackState };
if (!g.__alhadidFallbackState) {
  g.__alhadidFallbackState = {
    memoryStore: new Map<string, any[]>([
      ["parties", partiesData as any[]],
      ["items", itemsData as any[]],
      ["invoices", invoicesData as any[]],
      ["cashreceipts", cashReceiptsData as any[]],
      ["bankreceipts", bankReceiptsData as any[]],
      ["cashpayments", cashPaymentsData as any[]],
      ["bankpayments", bankPaymentsData as any[]],
      ["journalentries", journalEntriesData as any[]],
      ["categories", categoriesData as any[]],
      ["accounts", accountsData as any[]],
      ["banks", banksData as any[]],
      ["shopprofiles", shopProfilesData as any[]],
      ["units", unitsData as any[]],
      ["financialyears", financialYearsData as any[]],
      ["openingbalances", openingBalancesData as any[]],
      ["printformats", printFormatsData as any[]],
      ["documentsettings", documentSettingsData as any[]],
      ["inventorysettings", inventorySettingsData as any[]],
      ["otherincomes", otherIncomesData as any[]],
      ["payrolls", payRollsData as any[]],
      ["salaryadvances", salaryAdvancesData as any[]],
      ["salaryloans", salaryLoansData as any[]],
      ["salarysettlements", salarySettlementsData as any[]],
      ["users", usersData as any[]],
      ["employees", employeesData as any[]],
      ["messagelogs", messageLogsData as any[]],
      ["locations", locationsData as any[]],
      ["regions", regionsData as any[]],
      ["jobs", jobsData as any[]],
      ["roles", rolesData as any[]],
      ["purchaseorders", purchaseOrdersData as any[]],
      ["saleorders", saleOrdersData as any[]],
      ["stocklogs", stockLogsData as any[]],
      ["vehiclelogs", vehicleLogsData as any[]],
      ["expenses", expensesData as any[]],
      ["productserials", productSerialsData as any[]],
      ["systemlogs", systemLogsData as any[]],
      ["synctombstones", []],
    ]),
    diskLoadedCollections: new Set<string>(),
    changeSeq: 0,
    changeListeners: new Set<(event: StoreChangeEvent) => void>(),
  };
}

const memoryStore = g.__alhadidFallbackState.memoryStore;
const diskLoadedCollections = g.__alhadidFallbackState.diskLoadedCollections;
const changeListeners = g.__alhadidFallbackState.changeListeners;

export function subscribeStoreChanges(listener: (event: StoreChangeEvent) => void): () => void {
  changeListeners.add(listener);
  return () => {
    changeListeners.delete(listener);
  };
}

export function getLatestStoreSeq(): number {
  return g.__alhadidFallbackState!.changeSeq;
}

function emitStoreChange(collection: string, docId: string, action: "upsert" | "delete", updatedAt: string, originDeviceId?: string): void {
  g.__alhadidFallbackState!.changeSeq += 1;
  const evt: StoreChangeEvent = {
    seq: g.__alhadidFallbackState!.changeSeq,
    collection,
    docId,
    action,
    updatedAt,
    originDeviceId,
  };
  changeListeners.forEach((cb) => {
    try {
      cb(evt);
    } catch {}
  });
}

function getNodeModules(): { fs: typeof import("fs"); path: typeof import("path") } | null {
  if (typeof window !== "undefined") return null;
  try {
    const req = eval("require") as NodeRequire;
    return {
      fs: req("fs") as typeof import("fs"),
      path: req("path") as typeof import("path"),
    };
  } catch {
    return null;
  }
}

function getLocalDbDir(): string | null {
  if (typeof window !== "undefined") return null;
  const baseDir = process.env.ALHADID_DATA_DIR;
  if (!baseDir) return null;
  const mods = getNodeModules();
  if (!mods) return null;
  const dir = mods.path.join(baseDir, "local-db");
  try {
    if (!mods.fs.existsSync(dir)) {
      mods.fs.mkdirSync(dir, { recursive: true });
    }
  } catch (err) {
    console.warn("[FallbackStore] Could not create local-db directory:", err);
  }
  return dir;
}

function persistCollectionToDisk(normalized: string, list: any[]): void {
  const dir = getLocalDbDir();
  if (!dir) return;
  const mods = getNodeModules();
  if (!mods) return;

  const { fs, path } = mods;
  const targetPath = path.join(dir, `${normalized}.json`);
  const tmpPath = path.join(dir, `${normalized}.json.tmp`);
  const bakPath = path.join(dir, `${normalized}.json.bak`);

  try {
    const serialized = JSON.stringify(list);
    if (fs.existsSync(targetPath)) {
      try {
        fs.copyFileSync(targetPath, bakPath);
      } catch {
        // Non-fatal backup failure
      }
    }
    fs.writeFileSync(tmpPath, serialized, "utf8");
    fs.renameSync(tmpPath, targetPath);
  } catch (err) {
    console.warn(`[FallbackStore] Failed persisting [${normalized}] to disk:`, err);
  }
}

function ensureCollectionHydratedFromDisk(normalized: string): void {
  if (diskLoadedCollections.has(normalized)) return;
  diskLoadedCollections.add(normalized);

  const dir = getLocalDbDir();
  if (!dir) return;
  const mods = getNodeModules();
  if (!mods) return;

  const { fs, path } = mods;
  const targetPath = path.join(dir, `${normalized}.json`);
  const bakPath = path.join(dir, `${normalized}.json.bak`);

  const tryReadJson = (filePath: string): any[] | null => {
    try {
      if (!fs.existsSync(filePath)) return null;
      const raw = fs.readFileSync(filePath, "utf8");
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : null;
    } catch {
      return null;
    }
  };

  const fromMain = tryReadJson(targetPath);
  if (fromMain !== null) {
    memoryStore.set(normalized, fromMain);
    return;
  }

  const fromBak = tryReadJson(bakPath);
  if (fromBak !== null) {
    memoryStore.set(normalized, fromBak);
    persistCollectionToDisk(normalized, fromBak);
    return;
  }

  // First-launch bootstrap: seed initial snapshot onto disk once without ever overwriting existing user DB
  const seed = memoryStore.get(normalized);
  if (Array.isArray(seed) && seed.length > 0) {
    persistCollectionToDisk(normalized, seed);
  }
}

export function getCollectionData(colName: string): any[] {
  const normalized = colName.toLowerCase().replace(/[^a-z0-9]/g, "");
  ensureCollectionHydratedFromDisk(normalized);
  if (memoryStore.has(normalized)) {
    return memoryStore.get(normalized)!;
  }
  return [];
}

export function queryFallbackDocs(colName: string, constraints?: any[]): any[] {
  let list = [...getCollectionData(colName)];

  if (constraints && constraints.length > 0) {
    for (const c of constraints) {
      if (c.type === "where") {
        list = list.filter(item => {
          const val = item[c.field];
          const target = c.val;

          if (typeof val === "string" && typeof target === "string") {
            if (c.op === "==") return val.toLowerCase() === target.toLowerCase();
            if (c.op === "!=") return val.toLowerCase() !== target.toLowerCase();
          }

          if (c.op === "==") return val == target;
          if (c.op === "!=") return val != target;
          if (c.op === ">") return val > target;
          if (c.op === ">=") return val >= target;
          if (c.op === "<") return val < target;
          if (c.op === "<=") return val <= target;
          if (c.op === "in") return Array.isArray(target) && target.includes(val);
          return true;
        });
      } else if (c.type === "orderBy") {
        list.sort((a, b) => {
          const valA = a[c.field];
          const valB = b[c.field];
          if (valA === valB) return 0;
          if (c.dir === "desc") return valA < valB ? 1 : -1;
          return valA > valB ? 1 : -1;
        });
      } else if (c.type === "startAfter") {
        const cursorVal = c.values?.[0];
        if (cursorVal !== undefined) {
          const idx = list.findIndex((item) => String(item._id || item.id) === String(cursorVal));
          if (idx >= 0) {
            list = list.slice(idx + 1);
          }
        }
      } else if (c.type === "limit") {
        list = list.slice(0, c.n);
      }
    }
  }

  return list;
}

export function getFallbackDoc(colName: string, docId: string): any | null {
  const list = getCollectionData(colName);
  return list.find(item => String(item._id || item.id) === String(docId)) || null;
}

function applySaveInMemory(normalized: string, docId: string, data: any, preserveRemoteTimestamp = false): any[] {
  ensureCollectionHydratedFromDisk(normalized);
  const list = [...(memoryStore.get(normalized) || [])];
  const existingIdx = list.findIndex(item => String(item._id || item.id) === String(docId));
  const now = new Date().toISOString();
  const effectiveUpdatedAt = preserveRemoteTimestamp && data?.updatedAt ? String(data.updatedAt) : now;

  const doc = {
    _id: docId,
    id: docId,
    ...data,
    createdAt: data?.createdAt || (existingIdx >= 0 ? list[existingIdx]?.createdAt : now) || now,
    updatedAt: effectiveUpdatedAt,
  };
  const prevUpdatedAt =
    existingIdx >= 0
      ? (list[existingIdx]?.updatedAt || list[existingIdx]?.createdAt || null)
      : null;

  if (existingIdx >= 0) {
    list[existingIdx] = preserveRemoteTimestamp ? { ...list[existingIdx], ...doc, updatedAt: effectiveUpdatedAt } : { ...list[existingIdx], ...doc };
  } else {
    list.unshift(doc);
  }

  memoryStore.set(normalized, list);
  emitStoreChange(normalized, docId, "upsert", effectiveUpdatedAt, doc.originDeviceId);
  if (!preserveRemoteTimestamp && normalized !== "synctombstones" && normalized !== "userheartbeats") {
    appendOutboxEntry({
      opId: doc.opId || `${normalized}-${docId}-${Date.now().toString(36)}`,
      collection: normalized,
      docId: String(docId),
      action: "upsert",
      data: { ...doc },
      baseUpdatedAt: doc._baseUpdatedAt ?? prevUpdatedAt ?? null,
      createdAt: effectiveUpdatedAt,
    });
  }
  return list;
}

const OUTBOX_FILENAME = "_sync_outbox.json";

function shouldRecordLocalOutbox(): boolean {
  if (typeof window !== "undefined") return false;
  if (process.env.ALHADID_DESKTOP_MODE !== "1") return false;
  // Hub nodes connected directly to Cloud Firestore push immediately via adminDb/cloudRestBridge
  return process.env.ALHADID_OFFLINE_ONLY === "1";
}

function readOutboxUnsafe(): any[] {
  const dir = getLocalDbDir();
  const mods = getNodeModules();
  if (!dir || !mods) return [];
  const target = mods.path.join(dir, OUTBOX_FILENAME);
  try {
    if (!mods.fs.existsSync(target)) return [];
    const parsed = JSON.parse(mods.fs.readFileSync(target, "utf8"));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeOutboxUnsafe(ops: any[]): void {
  const dir = getLocalDbDir();
  const mods = getNodeModules();
  if (!dir || !mods) return;
  const target = mods.path.join(dir, OUTBOX_FILENAME);
  const tmp = `${target}.tmp`;
  try {
    mods.fs.writeFileSync(tmp, JSON.stringify(ops), "utf8");
    mods.fs.renameSync(tmp, target);
  } catch {}
}

function appendOutboxEntry(entry: { opId: string; collection: string; docId: string; action: "upsert" | "delete"; data?: any; baseUpdatedAt?: string | null; createdAt: string }): void {
  if (!shouldRecordLocalOutbox()) return;
  const list = readOutboxUnsafe();
  // Preserve earliest baseUpdatedAt across coalesced offline edits so cloud conflict checks detect concurrent edits
  const idx = list.findIndex((x) => x.collection === entry.collection && x.docId === entry.docId);
  if (idx >= 0) {
    list[idx] = {
      ...entry,
      baseUpdatedAt: list[idx].baseUpdatedAt !== undefined ? list[idx].baseUpdatedAt : (entry.baseUpdatedAt ?? null),
    };
  } else {
    list.push(entry);
  }
  writeOutboxUnsafe(list);
}

export function getLocalOutbox(): any[] {
  return readOutboxUnsafe();
}

export function ackLocalOutbox(opIds: string[]): number {
  if (!opIds || opIds.length === 0) return 0;
  const ackSet = new Set(opIds.map(String));
  const list = readOutboxUnsafe();
  const remaining = list.filter((item) => !ackSet.has(String(item.opId)));
  const removed = list.length - remaining.length;
  if (removed > 0) {
    writeOutboxUnsafe(remaining);
  }
  return removed;
}

export function saveFallbackDoc(colName: string, docId: string, data: any): void {
  const normalized = colName.toLowerCase().replace(/[^a-z0-9]/g, "");
  const list = applySaveInMemory(normalized, docId, data, false);
  persistCollectionToDisk(normalized, list);
}

export function upsertFallbackDocExact(colName: string, docId: string, data: any): void {
  const normalized = colName.toLowerCase().replace(/[^a-z0-9]/g, "");
  const list = applySaveInMemory(normalized, docId, data, true);
  persistCollectionToDisk(normalized, list);
}

export function recordTombstoneLocal(colName: string, docId: string, deletedByDevice = "local", opId?: string): any {
  const normCol = colName.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (normCol === "synctombstones") return null;
  const now = new Date().toISOString();
  const tombstoneId = `${normCol}__${docId}`;
  const tombstone = {
    _id: tombstoneId,
    id: tombstoneId,
    collection: normCol,
    docId: String(docId),
    deletedAt: now,
    updatedAt: now,
    deletedByDevice,
    ...(opId ? { opId } : {}),
  };
  const list = applySaveInMemory("synctombstones", tombstoneId, tombstone, true);
  persistCollectionToDisk("synctombstones", list);
  return tombstone;
}

export function deleteFallbackDoc(colName: string, docId: string, deletedByDevice?: string): void {
  const normalized = colName.toLowerCase().replace(/[^a-z0-9]/g, "");
  ensureCollectionHydratedFromDisk(normalized);
  const list = (memoryStore.get(normalized) || []).filter(item => String(item._id || item.id) !== String(docId));
  memoryStore.set(normalized, list);
  persistCollectionToDisk(normalized, list);
  if (normalized !== "synctombstones") {
    const dev = deletedByDevice || (typeof process !== "undefined" ? process.env.ALHADID_DEVICE_ID : undefined) || "server";
    const tomb = recordTombstoneLocal(normalized, docId, dev);
    emitStoreChange(normalized, docId, "delete", new Date().toISOString(), dev);
    appendOutboxEntry({
      opId: `del-${normalized}-${docId}-${Date.now().toString(36)}`,
      collection: normalized,
      docId: String(docId),
      action: "delete",
      data: tomb || undefined,
      createdAt: new Date().toISOString(),
    });
  }
}

export interface FallbackBatchOp {
  type: "set" | "update" | "delete" | "setExact";
  colName: string;
  docId: string;
  data?: any;
}

export function commitFallbackBatch(ops: FallbackBatchOp[]): void {
  if (!ops || ops.length === 0) return;
  const touched = new Set<string>();
  const dev = (typeof process !== "undefined" ? process.env.ALHADID_DEVICE_ID : undefined) || "server";

  for (const op of ops) {
    const normalized = op.colName.toLowerCase().replace(/[^a-z0-9]/g, "");
    touched.add(normalized);
    if (op.type === "delete") {
      ensureCollectionHydratedFromDisk(normalized);
      const list = (memoryStore.get(normalized) || []).filter(item => String(item._id || item.id) !== String(op.docId));
      memoryStore.set(normalized, list);
      if (normalized !== "synctombstones") {
        recordTombstoneLocal(normalized, op.docId, op.data?.deletedByDevice || dev, op.data?.opId);
        emitStoreChange(normalized, op.docId, "delete", new Date().toISOString(), dev);
        // Only record outbox on genuine local batch delete (not apply-remote tombstone propagation)
        if (!op.data?.deletedByDevice || op.data.deletedByDevice === dev) {
          appendOutboxEntry({
            opId: op.data?.opId || `del-${normalized}-${op.docId}-${Date.now().toString(36)}`,
            collection: normalized,
            docId: String(op.docId),
            action: "delete",
            createdAt: new Date().toISOString(),
          });
        }
      }
    } else {
      applySaveInMemory(normalized, op.docId, op.data || {}, op.type === "setExact");
    }
  }

  for (const normalized of Array.from(touched)) {
    persistCollectionToDisk(normalized, memoryStore.get(normalized) || []);
  }
}
