export const SYNC_BACKUP_VERSION = "2026-12-07_AL_HADEED_TRADERS_COMPLETE_BACKUP";

export const ERP_SYNC_COLLECTIONS = [
  "parties",
  "items",
  "invoices",
  "cashreceipts",
  "bankreceipts",
  "cashpayments",
  "bankpayments",
  "journalentries",
  "categories",
  "accounts",
  "banks",
  "shopprofiles",
  "units",
  "financialyears",
  "openingbalances",
  "printformats",
  "documentsettings",
  "inventorysettings",
  "otherincomes",
  "payrolls",
  "salaryadvances",
  "salaryloans",
  "salarysettlements",
  "users",
  "employees",
  "messagelogs",
  "locations",
  "regions",
  "jobs",
  "roles",
  "purchaseorders",
  "saleorders",
  "stocklogs",
  "vehiclelogs",
  "expenses",
  "productserials",
  "systemlogs",
] as const;

export type ErpSyncCollection = (typeof ERP_SYNC_COLLECTIONS)[number];

export const FINANCIAL_COLLECTIONS = new Set<string>([
  "invoices",
  "cashreceipts",
  "bankreceipts",
  "cashpayments",
  "bankpayments",
  "journalentries",
  "otherincomes",
  "payrolls",
  "salaryadvances",
  "salaryloans",
  "salarysettlements",
  "stocklogs",
  "expenses",
]);

export interface SyncTombstone {
  _id: string;
  id: string;
  collection: string;
  docId: string;
  deletedAt: string;
  updatedAt: string;
  deletedByDevice: string;
  opId?: string;
}

export interface ConflictResolutionResult {
  action: "apply" | "noop" | "conflict";
  merged: Record<string, any>;
  reason?: string;
  conflictingFields?: string[];
}

export function generateOpId(prefix = "op"): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}-${Date.now().toString(36)}-${rand}`;
}

export function extractVoucherNumber(doc: Record<string, any> | null | undefined): string | null {
  if (!doc) return null;
  const candidate =
    doc.voucherNo ||
    doc.receiptNo ||
    doc.paymentNo ||
    doc.invoiceNo ||
    doc.entryNo ||
    doc.orderNo ||
    null;
  return candidate ? String(candidate).trim() : null;
}

export function toIsoTimestamp(value: unknown): string {
  if (!value) return "";
  if (typeof value === "string") {
    const t = Date.parse(value);
    return Number.isNaN(t) ? "" : new Date(t).toISOString();
  }
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "object" && value !== null) {
    const obj = value as Record<string, any>;
    if (typeof obj.toDate === "function") {
      try {
        return obj.toDate().toISOString();
      } catch {
        return "";
      }
    }
    const sec = typeof obj._seconds === "number" ? obj._seconds : typeof obj.seconds === "number" ? obj.seconds : null;
    if (sec !== null) return new Date(sec * 1000).toISOString();
  }
  return "";
}

/**
 * Resolves record-level synchronization safely across PCs without wiping unrelated edits
 * or silently duplicating immutable financial vouchers.
 */
export function resolveRecordConflict(
  existingDoc: Record<string, any> | null,
  incomingDoc: Record<string, any>,
  collectionName: string
): ConflictResolutionResult {
  if (!existingDoc) {
    return { action: "apply", merged: { ...incomingDoc } };
  }

  // Exact opId match means retry of same already-applied mutation
  if (existingDoc.opId && incomingDoc.opId && existingDoc.opId === incomingDoc.opId) {
    return { action: "noop", merged: existingDoc, reason: "duplicate-opId" };
  }

  const existingTime = Date.parse(toIsoTimestamp(existingDoc.updatedAt) || toIsoTimestamp(existingDoc.createdAt) || "1970-01-01T00:00:00.000Z");
  const incomingTime = Date.parse(toIsoTimestamp(incomingDoc.updatedAt) || toIsoTimestamp(incomingDoc.createdAt) || new Date().toISOString());
  const baseUpdatedAt = incomingDoc._baseUpdatedAt ? Date.parse(String(incomingDoc._baseUpdatedAt)) : null;

  const sameDevice =
    Boolean(existingDoc.originDeviceId) &&
    Boolean(incomingDoc.originDeviceId) &&
    existingDoc.originDeviceId === incomingDoc.originDeviceId;

  // Detect true concurrent edit from a different device against a stale baseUpdatedAt
  const concurrentConflict =
    !sameDevice &&
    baseUpdatedAt !== null &&
    !Number.isNaN(baseUpdatedAt) &&
    existingTime > baseUpdatedAt + 1000;

  if (concurrentConflict && FINANCIAL_COLLECTIONS.has(collectionName.toLowerCase())) {
    const watchedFields = ["amount", "totalAmount", "grandTotal", "netTotal", "balance", "status", "items"];
    const conflictingFields = watchedFields.filter(
      (f) => f in incomingDoc && JSON.stringify(existingDoc[f]) !== JSON.stringify(incomingDoc[f])
    );

    if (conflictingFields.length > 0) {
      // Preserve authoritative cloud financial amounts unless explicitly forced; flag audit conflict record
      const safeRecord = {
        ...existingDoc,
        _syncConflict: {
          detectedAt: new Date().toISOString(),
          incomingOpId: incomingDoc.opId || null,
          incomingDeviceId: incomingDoc.originDeviceId || null,
          incomingUpdatedAt: incomingDoc.updatedAt || null,
          conflictingFields,
          resolution: "kept-existing-financial-record",
        },
      };
      return {
        action: "conflict",
        merged: safeRecord,
        reason: "concurrent-financial-modification",
        conflictingFields,
      };
    }
  }

  if (!sameDevice && existingTime > incomingTime && !concurrentConflict) {
    // Cloud already has a strictly newer write — merge only missing non-destructive keys
    const mergedNewer = { ...incomingDoc, ...existingDoc };
    return { action: "noop", merged: mergedNewer, reason: "existing-newer" };
  }

  // Master-data concurrent edit or clean newer update: merge changed fields safely
  const merged: Record<string, any> = {
    ...existingDoc,
    ...incomingDoc,
    _id: String(incomingDoc._id || incomingDoc.id || existingDoc._id || existingDoc.id),
    id: String(incomingDoc.id || incomingDoc._id || existingDoc.id || existingDoc._id),
    createdAt: existingDoc.createdAt || incomingDoc.createdAt || new Date().toISOString(),
    updatedAt: incomingDoc.updatedAt || new Date().toISOString(),
  };

  if (concurrentConflict) {
    merged._syncConflict = {
      detectedAt: new Date().toISOString(),
      mergedFromDevice: incomingDoc.originDeviceId || null,
      resolution: "field-level-merge",
    };
  }

  return { action: "apply", merged };
}
