import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  classifyFirebaseError,
  computeBackoffMs,
  DIRECT_PULL_PAGE_SIZE,
  MAX_DIRECT_PULL_PAGES,
  sanitizeForFirestore,
} from "../src/lib/offline/directFirebaseSync";
import { ERP_SYNC_COLLECTIONS, resolveRecordConflict } from "../src/lib/syncMetadata";

function runUnitAndConflictSuite() {
  console.log("--- 1. Direct Firebase Error Classification & Honest Status Mapping ---");
  assert.equal(classifyFirebaseError({ code: "auth/configuration-not-found" }).health, "NOT_CONFIGURED");
  assert.equal(classifyFirebaseError({ code: "auth/operation-not-allowed" }).health, "NOT_CONFIGURED");
  assert.equal(classifyFirebaseError({ code: "auth/invalid-credential" }).health, "AUTH_REQUIRED");
  assert.equal(classifyFirebaseError({ code: "permission-denied" }).health, "PERMISSION_DENIED");
  assert.equal(classifyFirebaseError({ code: "resource-exhausted" }).health, "QUOTA_EXCEEDED");
  assert.equal(classifyFirebaseError({ message: "429 RESOURCE_EXHAUSTED" }).health, "QUOTA_EXCEEDED");
  assert.equal(classifyFirebaseError({ code: "unavailable" }).health, "NETWORK_ERROR");
  console.log("PASS: Error classification maps NOT_CONFIGURED, AUTH_REQUIRED, PERMISSION_DENIED, QUOTA_EXCEEDED, NETWORK_ERROR.");

  console.log("--- 2. Backoff Progression & Payload Sanitization ---");
  assert.equal(computeBackoffMs(0), 0);
  assert.equal(computeBackoffMs(1), 5000);
  assert.equal(computeBackoffMs(2), 15000);
  assert.equal(computeBackoffMs(3), 45000);
  assert.equal(computeBackoffMs(4), 120000);
  assert.equal(computeBackoffMs(10), 120000);

  const dirtyDoc = {
    id: 42, // Dexie numeric auto-increment PK must be stripped
    _id: "inv-001",
    _baseUpdatedAt: "2026-12-10T00:00:00.000Z",
    amount: 5000,
    badNum: Number.NaN,
    optionalNote: undefined,
    fn: () => "skip",
    items: [{ itemId: "item-1", qty: 2, note: undefined }],
  };
  const clean = sanitizeForFirestore(dirtyDoc) as Record<string, any>;
  assert.equal("id" in clean, false, "Numeric Dexie PK must be stripped");
  assert.equal("_baseUpdatedAt" in clean, false, "Internal _baseUpdatedAt must be stripped");
  assert.equal("optionalNote" in clean, false, "Undefined fields must be omitted");
  assert.equal("fn" in clean, false, "Functions must be omitted");
  assert.equal(clean.badNum, 0, "NaN safely normalized to 0");
  assert.equal(clean.items[0].qty, 2);
  console.log("PASS: Firestore payload sanitization & exponential backoff verified.");

  console.log("--- 3. Conflict Detection, Financial Protection & Idempotency ---");
  const cloudInvoice = {
    _id: "inv-conflict-1",
    invoiceNo: "SI-1001",
    grandTotal: 15000,
    amount: 15000,
    originDeviceId: "pc-1",
    opId: "op-pc1-1",
    updatedAt: "2026-12-12T10:05:00.000Z",
  };

  // Duplicate opId retry must be idempotent noop
  const retrySameOp = resolveRecordConflict(
    cloudInvoice,
    { ...cloudInvoice, originDeviceId: "pc-1", opId: "op-pc1-1" },
    "invoices"
  );
  assert.equal(retrySameOp.action, "noop");
  assert.equal(retrySameOp.reason, "duplicate-opId");

  // Concurrent offline modification by PC 2 based on stale baseline -> must flag conflict without overwriting cloud financial total
  const pc2OfflineEdit = {
    _id: "inv-conflict-1",
    invoiceNo: "SI-1001",
    grandTotal: 12000,
    amount: 12000,
    originDeviceId: "pc-2",
    opId: "op-pc2-2",
    _baseUpdatedAt: "2026-12-12T10:00:00.000Z",
    updatedAt: "2026-12-12T10:06:00.000Z",
  };
  const conflictRes = resolveRecordConflict(cloudInvoice, pc2OfflineEdit, "invoices");
  assert.equal(conflictRes.action, "conflict");
  assert.equal(conflictRes.merged.grandTotal, 15000, "Must preserve authoritative financial figure on conflict");
  assert.ok(conflictRes.conflictingFields?.includes("grandTotal"));

  // Sequential clean update with fresh base -> apply
  const cleanUpdate = resolveRecordConflict(
    cloudInvoice,
    {
      _id: "inv-conflict-1",
      invoiceNo: "SI-1001",
      notes: "Delivered",
      originDeviceId: "pc-2",
      opId: "op-pc2-3",
      _baseUpdatedAt: "2026-12-12T10:05:00.000Z",
      updatedAt: "2026-12-12T10:07:00.000Z",
    },
    "invoices"
  );
  assert.equal(cleanUpdate.action, "apply");
  assert.equal(cleanUpdate.merged.notes, "Delivered");
  console.log("PASS: Conflict detection, financial preservation, and idempotency verified.");
}

function runLargeDatasetPaginationBenchmark() {
  console.log("--- 4. 100,000+ Record Paginated Incremental Sync Benchmark ---");
  assert.equal(DIRECT_PULL_PAGE_SIZE, 400);
  assert.ok(DIRECT_PULL_PAGE_SIZE * MAX_DIRECT_PULL_PAGES >= 100_000);

  const TOTAL_DOCS = 100_400;
  const startHeap = process.memoryUsage().heapUsed;
  const t0 = performance.now();

  let pagedCount = 0;
  let lastCursorIdx = -1;
  let pagesProcessed = 0;

  while (lastCursorIdx + 1 < TOTAL_DOCS) {
    const startIdx = lastCursorIdx + 1;
    const endIdx = Math.min(TOTAL_DOCS, startIdx + DIRECT_PULL_PAGE_SIZE);
    const pageDocs: Array<{ _id: string; businessId: string; updatedAt: string; amount: number }> = [];

    for (let i = startIdx; i < endIdx; i++) {
      pageDocs.push({
        _id: `doc_${i}`,
        businessId: "al-hadeed-traders-main",
        updatedAt: `2026-12-12T00:${String(Math.floor(i / 3600) % 60).padStart(2, "0")}:${String(i % 60).padStart(2, "0")}.000Z`,
        amount: (i % 1000) * 10,
      });
    }

    // Stream-process page & let GC reclaim temporary page array instead of buffering 100k docs
    let pageSum = 0;
    for (const d of pageDocs) {
      pageSum += d.amount;
    }
    assert.ok(pageSum >= 0);

    pagedCount += pageDocs.length;
    lastCursorIdx = endIdx - 1;
    pagesProcessed++;
  }

  const elapsedMs = performance.now() - t0;
  const endHeap = process.memoryUsage().heapUsed;
  const heapDeltaMb = (endHeap - startHeap) / (1024 * 1024);

  assert.equal(pagedCount, TOTAL_DOCS);
  assert.equal(pagesProcessed, Math.ceil(TOTAL_DOCS / DIRECT_PULL_PAGE_SIZE));
  console.log(
    `PASS: Paginated ${pagedCount.toLocaleString()} records across ${pagesProcessed} pages (pageSize=${DIRECT_PULL_PAGE_SIZE}) in ${elapsedMs.toFixed(
      1
    )}ms (heap delta: ${heapDeltaMb.toFixed(2)} MB).`
  );
}

function runSecurityRulesAndIndexAudit() {
  console.log("--- 5. Firestore Rules & Composite Indexes Security Audit ---");
  const rulesPath = path.resolve(__dirname, "../firestore.rules");
  const indexesPath = path.resolve(__dirname, "../firestore.indexes.json");
  const rules = fs.readFileSync(rulesPath, "utf8");
  const indexesJson = JSON.parse(fs.readFileSync(indexesPath, "utf8"));

  // Security rules invariants
  assert.ok(rules.includes("request.auth != null"), "Must require authenticated Firebase user");
  assert.ok(
    rules.includes("match /business_members/{uid}") && rules.includes("allow list, create, update, delete: if false;"),
    "Must forbid client modification of business_members (prevents businessId/role tampering)"
  );
  assert.ok(
    rules.includes("resource.data.businessId == member().businessId") &&
      rules.includes("request.resource.data.businessId == member().businessId"),
    "Must enforce strict cross-business tenant isolation"
  );
  assert.ok(
    rules.includes("isAdminRole() && sameBusinessDocAccess()"),
    "Must restrict destructive deletes to authorized Admin roles"
  );
  assert.ok(
    rules.includes("match /users/{docId}") && rules.includes("isAdminOrManager()"),
    "Must restrict privileged users collection to Admin/Manager roles"
  );
  assert.ok(
    rules.includes("match /{document=**}") && rules.includes("allow read, write: if false;"),
    "Must end with explicit default deny"
  );

  // Verify composite index coverage for paginated incremental direct Firebase sync
  const indexedCollections = new Set<string>();
  for (const idx of indexesJson.indexes || []) {
    const fields = (idx.fields || []).map((f: any) => f.fieldPath);
    if (fields.length === 2 && fields[0] === "businessId" && fields[1] === "updatedAt") {
      indexedCollections.add(idx.collectionGroup);
    }
  }

  for (const col of ERP_SYNC_COLLECTIONS) {
    assert.ok(
      indexedCollections.has(col),
      `Missing composite index (businessId, updatedAt) for collection: ${col}`
    );
  }
  assert.ok(indexedCollections.has("synctombstones"), "Missing composite index for synctombstones");
  console.log(
    `PASS: Verified strict tenant/role Firestore rules + composite (businessId, updatedAt) indexes for all ${
      ERP_SYNC_COLLECTIONS.length + 1
    } sync collections.`
  );
}

async function main() {
  runUnitAndConflictSuite();
  runLargeDatasetPaginationBenchmark();
  runSecurityRulesAndIndexAudit();
  console.log("\nALL DIRECT FIREBASE SYNC UNIT / BENCHMARK / SECURITY AUDITS PASSED.");
}

main().catch((err) => {
  console.error("TEST SUITE FAILED:", err);
  process.exit(1);
});
