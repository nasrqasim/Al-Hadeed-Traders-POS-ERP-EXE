import Dexie, { Table } from "dexie";

export interface SyncQueueRecord {
  id?: number;
  localId?: string;
  module?: string;
  type?: string;
  operation?: "CREATE" | "UPDATE" | "DELETE";
  endpoint: string;
  payload: any;
  method?: "POST" | "PUT" | "DELETE";
  status: "PENDING" | "SYNCING" | "SYNCED" | "FAILED" | "pending" | "syncing" | "failed" | "done";
  retryCount?: number;
  retries?: number;
  lastError?: string;
  createdAt: string;
  syncedAt?: string;
}

export interface LocalTransactionVault {
  id?: number;
  docNo: string;
  module: string;
  docType: string;
  data: Record<string, unknown>;
  user: string;
  timestamp: string;
  syncedToCloud: boolean;
}

export interface SyncMetaRecord {
  key: string;
  value: any;
}

export interface SyncConflictRecord {
  id?: number;
  conflictId: string;
  collection: string;
  docId: string;
  detectedAt: string;
  conflictingFields: string[];
  reason: string;
  localRecord: Record<string, any>;
  cloudRecord: Record<string, any>;
  status: "OPEN" | "RESOLVED_CLOUD" | "RESOLVED_LOCAL";
  resolvedAt?: string;
}

export interface GenericOfflineRecord {
  id?: number;
  _id: string;
  [key: string]: any;
  syncStatus?: "PENDING" | "SYNCED";
  createdAt?: string;
  updatedAt?: string;
}

export class ERPDexie extends Dexie {
  invoices!: Table<GenericOfflineRecord, number>;
  parties!: Table<GenericOfflineRecord, number>;
  items!: Table<GenericOfflineRecord, number>;
  cashreceipts!: Table<GenericOfflineRecord, number>;
  bankreceipts!: Table<GenericOfflineRecord, number>;
  cashpayments!: Table<GenericOfflineRecord, number>;
  bankpayments!: Table<GenericOfflineRecord, number>;
  journalentries!: Table<GenericOfflineRecord, number>;
  accounts!: Table<GenericOfflineRecord, number>;
  categories!: Table<GenericOfflineRecord, number>;
  banks!: Table<GenericOfflineRecord, number>;
  shopprofiles!: Table<GenericOfflineRecord, number>;
  employees!: Table<GenericOfflineRecord, number>;
  units!: Table<GenericOfflineRecord, number>;
  financialyears!: Table<GenericOfflineRecord, number>;
  openingbalances!: Table<GenericOfflineRecord, number>;
  printformats!: Table<GenericOfflineRecord, number>;
  documentsettings!: Table<GenericOfflineRecord, number>;
  inventorysettings!: Table<GenericOfflineRecord, number>;
  otherincomes!: Table<GenericOfflineRecord, number>;
  payrolls!: Table<GenericOfflineRecord, number>;
  salaryadvances!: Table<GenericOfflineRecord, number>;
  salaryloans!: Table<GenericOfflineRecord, number>;
  salarysettlements!: Table<GenericOfflineRecord, number>;
  messagelogs!: Table<GenericOfflineRecord, number>;
  locations!: Table<GenericOfflineRecord, number>;
  regions!: Table<GenericOfflineRecord, number>;
  jobs!: Table<GenericOfflineRecord, number>;
  roles!: Table<GenericOfflineRecord, number>;
  users!: Table<GenericOfflineRecord, number>;
  purchaseorders!: Table<GenericOfflineRecord, number>;
  saleorders!: Table<GenericOfflineRecord, number>;
  stocklogs!: Table<GenericOfflineRecord, number>;
  vehiclelogs!: Table<GenericOfflineRecord, number>;
  expenses!: Table<GenericOfflineRecord, number>;
  productserials!: Table<GenericOfflineRecord, number>;
  systemlogs!: Table<GenericOfflineRecord, number>;
  synctombstones!: Table<GenericOfflineRecord, number>;
  vault!: Table<LocalTransactionVault, number>;
  syncQueue!: Table<SyncQueueRecord, number>;
  syncMeta!: Table<SyncMetaRecord, string>;
  conflicts!: Table<SyncConflictRecord, number>;

  constructor() {
    super("oilshopERP");
    const storeSchema = {
      invoices: "++id, &_id, invoiceNo, type, date, partyId, status, createdAt, syncStatus",
      parties: "++id, &_id, name, companyName, type, phone, code, syncStatus",
      items: "++id, &_id, name, code, category, mainCategoryId, purchaseRate, syncStatus",
      cashreceipts: "++id, &_id, receiptNo, receiptNumber, voucherNo, date, partyId, syncStatus",
      bankreceipts: "++id, &_id, receiptNo, receiptNumber, voucherNo, date, partyId, syncStatus",
      cashpayments: "++id, &_id, paymentNo, voucherNo, date, partyId, syncStatus",
      bankpayments: "++id, &_id, paymentNo, voucherNo, date, partyId, syncStatus",
      journalentries: "++id, &_id, entryNo, date, syncStatus",
      accounts: "++id, &_id, code, name, type, syncStatus",
      categories: "++id, &_id, name, type, categoryType, syncStatus",
      banks: "++id, &_id, name, syncStatus",
      shopprofiles: "++id, &_id, name, syncStatus",
      employees: "++id, &_id, name, syncStatus",
      units: "++id, &_id, name, syncStatus",
      financialyears: "++id, &_id, year, syncStatus",
      openingbalances: "++id, &_id, partyId, accountId, syncStatus",
      printformats: "++id, &_id, name, syncStatus",
      documentsettings: "++id, &_id, module, syncStatus",
      inventorysettings: "++id, &_id, syncStatus",
      otherincomes: "++id, &_id, incomeNo, date, syncStatus",
      payrolls: "++id, &_id, month, year, syncStatus",
      salaryadvances: "++id, &_id, advanceNo, date, employeeId, syncStatus",
      salaryloans: "++id, &_id, loanNo, date, employeeId, syncStatus",
      salarysettlements: "++id, &_id, settlementNo, date, employeeId, syncStatus",
      messagelogs: "++id, &_id, date, recipient, syncStatus",
      locations: "++id, &_id, code, name, syncStatus",
      regions: "++id, &_id, name, code, syncStatus",
      jobs: "++id, &_id, title, syncStatus",
      roles: "++id, &_id, name, syncStatus",
      users: "++id, &_id, username, email, syncStatus",
      purchaseorders: "++id, &_id, orderNo, date, partyId, syncStatus",
      saleorders: "++id, &_id, orderNo, date, partyId, syncStatus",
      stocklogs: "++id, &_id, itemId, date, syncStatus",
      vehiclelogs: "++id, &_id, date, vehicleNo, syncStatus",
      expenses: "++id, &_id, date, category, syncStatus",
      productserials: "++id, &_id, itemId, serialNo, syncStatus",
      systemlogs: "++id, &_id, createdAt, syncStatus",
      vault: "++id, docNo, module, docType, timestamp, syncedToCloud",
      syncQueue: "++id, localId, module, type, operation, status, createdAt",
      syncMeta: "key"
    };
    this.version(7).stores({
      invoices: "++id, &_id, invoiceNo, type, date, partyId, status, createdAt, syncStatus",
      parties: "++id, &_id, name, companyName, type, phone, code, syncStatus",
      items: "++id, &_id, name, code, category, mainCategoryId, purchaseRate, syncStatus",
      cashreceipts: "++id, &_id, receiptNo, voucherNo, date, partyId, syncStatus",
      cashpayments: "++id, &_id, paymentNo, voucherNo, date, partyId, syncStatus",
      journalentries: "++id, &_id, entryNo, date, syncStatus",
      accounts: "++id, &_id, code, name, type, syncStatus",
      categories: "++id, &_id, name, type, categoryType, syncStatus",
      banks: "++id, &_id, name, syncStatus",
      shopprofiles: "++id, &_id, name, syncStatus",
      employees: "++id, &_id, name, syncStatus",
      units: "++id, &_id, name, syncStatus",
      financialyears: "++id, &_id, year, syncStatus",
      openingbalances: "++id, &_id, partyId, accountId, syncStatus",
      printformats: "++id, &_id, name, syncStatus",
      documentsettings: "++id, &_id, module, syncStatus",
      inventorysettings: "++id, &_id, syncStatus",
      otherincomes: "++id, &_id, incomeNo, date, syncStatus",
      payrolls: "++id, &_id, month, year, syncStatus",
      salaryadvances: "++id, &_id, advanceNo, date, employeeId, syncStatus",
      salaryloans: "++id, &_id, loanNo, date, employeeId, syncStatus",
      salarysettlements: "++id, &_id, settlementNo, date, employeeId, syncStatus",
      messagelogs: "++id, &_id, date, recipient, syncStatus",
      locations: "++id, &_id, code, name, syncStatus",
      regions: "++id, &_id, name, code, syncStatus",
      jobs: "++id, &_id, title, syncStatus",
      roles: "++id, &_id, name, syncStatus",
      users: "++id, &_id, username, email, syncStatus",
      purchaseorders: "++id, &_id, orderNo, date, partyId, syncStatus",
      saleorders: "++id, &_id, orderNo, date, partyId, syncStatus",
      stocklogs: "++id, &_id, itemId, date, syncStatus",
      vehiclelogs: "++id, &_id, date, vehicleNo, syncStatus",
      expenses: "++id, &_id, date, category, syncStatus",
      productserials: "++id, &_id, itemId, serialNo, syncStatus",
      systemlogs: "++id, &_id, createdAt, syncStatus",
      vault: "++id, docNo, module, docType, timestamp, syncedToCloud",
      syncQueue: "++id, localId, module, type, operation, status, createdAt",
      syncMeta: "key"
    });
    this.version(8).stores(storeSchema);
    this.version(9).stores(storeSchema);
    this.version(10).stores({
      ...storeSchema,
      synctombstones: "++id, &_id, collection, docId, deletedAt, updatedAt",
      conflicts: "++id, &conflictId, collection, docId, status, detectedAt",
    });
  }
}

export const offlineDB = new ERPDexie();

export async function clearAllLocalData(): Promise<void> {
  try {
    await Promise.all([
      offlineDB.invoices.clear(),
      offlineDB.parties.clear(),
      offlineDB.items.clear(),
      offlineDB.cashreceipts.clear(),
      offlineDB.bankreceipts.clear(),
      offlineDB.cashpayments.clear(),
      offlineDB.bankpayments.clear(),
      offlineDB.journalentries.clear(),
      offlineDB.accounts.clear(),
      offlineDB.categories.clear(),
      offlineDB.banks.clear(),
      offlineDB.shopprofiles.clear(),
      offlineDB.employees.clear(),
      offlineDB.units.clear(),
      offlineDB.financialyears.clear(),
      offlineDB.openingbalances.clear(),
      offlineDB.printformats.clear(),
      offlineDB.documentsettings.clear(),
      offlineDB.inventorysettings.clear(),
      offlineDB.otherincomes.clear(),
      offlineDB.payrolls.clear(),
      offlineDB.salaryadvances.clear(),
      offlineDB.salaryloans.clear(),
      offlineDB.salarysettlements.clear(),
      offlineDB.messagelogs.clear(),
      offlineDB.locations.clear(),
      offlineDB.regions.clear(),
      offlineDB.jobs.clear(),
      offlineDB.roles.clear(),
      offlineDB.users.clear(),
      offlineDB.purchaseorders.clear(),
      offlineDB.saleorders.clear(),
      offlineDB.stocklogs.clear(),
      offlineDB.vehiclelogs.clear(),
      offlineDB.expenses.clear(),
      offlineDB.productserials.clear(),
      offlineDB.systemlogs.clear(),
    ]);
  } catch (err) {
    console.warn("Error clearing local Dexie tables:", err);
  }
}

/**
 * Safely upsert records onto auto-increment `++id, &_id` Dexie stores without throwing
 * ConstraintError when remote/backup JSON carries string `id` values.
 */
export async function upsertRecordsByMongoId(
  table: Table<GenericOfflineRecord, number>,
  docs: Array<Record<string, any>>,
  defaultSyncStatus: "PENDING" | "SYNCED" = "SYNCED"
): Promise<number> {
  if (!table || !Array.isArray(docs) || docs.length === 0) return 0;

  const dedupedByMongoId = new Map<string, Record<string, any>>();
  for (const raw of docs) {
    if (!raw || typeof raw !== "object") continue;
    const mongoId = String(raw._id || raw.id || "").trim();
    if (!mongoId) continue;
    dedupedByMongoId.set(mongoId, raw);
  }

  const uniqueIds = Array.from(dedupedByMongoId.keys());
  if (uniqueIds.length === 0) return 0;

  const existingPkMap = new Map<string, number>();
  const CHUNK_SIZE = 500;
  for (let i = 0; i < uniqueIds.length; i += CHUNK_SIZE) {
    const chunk = uniqueIds.slice(i, i + CHUNK_SIZE);
    const existingRows = await table.where("_id").anyOf(chunk).toArray().catch(() => []);
    for (const row of existingRows) {
      if (row?._id && typeof row.id === "number") {
        existingPkMap.set(String(row._id), row.id);
      }
    }
  }

  const prepared: GenericOfflineRecord[] = [];
  for (const [mongoId, raw] of Array.from(dedupedByMongoId.entries())) {
    const { id: _discardedStringOrOldId, ...rest } = raw;
    const pk = existingPkMap.get(mongoId);
    prepared.push({
      ...rest,
      _id: mongoId,
      syncStatus: (raw.syncStatus as any) || defaultSyncStatus,
      ...(pk !== undefined ? { id: pk } : {}),
    });
  }

  for (let i = 0; i < prepared.length; i += CHUNK_SIZE) {
    await table.bulkPut(prepared.slice(i, i + CHUNK_SIZE));
  }
  return prepared.length;
}
