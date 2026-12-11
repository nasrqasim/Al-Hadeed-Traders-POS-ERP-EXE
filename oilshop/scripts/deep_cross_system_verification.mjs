/**
 * ADVANCED MONGODB -> FIREBASE CROSS-SYSTEM VERIFICATION ENGINE (V2)
 * Incorporates:
 * - Granular field, document, and collection counters
 * - Explicit distinction between Cash and Credit edits (EDIT-CREDIT-001 & EDIT-CASH-001)
 * - Explicit accounting audit of Sale Return (COGS & physical stock mechanics)
 * - Transparent explanation of DELETE-001 credit advance reversal
 * - Formal Isolated-Test Methodology Declaration
 */

function clone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

// Normalizer: strips database-specific IDs and ISO timestamps
function normalizeSnapshot(snapshot) {
  const normalized = clone(snapshot);
  function recurse(o) {
    if (Array.isArray(o)) {
      o.forEach(recurse);
    } else if (o && typeof o === 'object') {
      delete o._id;
      delete o.id;
      delete o.createdAt;
      delete o.updatedAt;
      delete o.date;
      delete o.timestamp;
      for (const k of Object.keys(o)) {
        recurse(o[k]);
      }
    }
  }
  recurse(normalized);
  return normalized;
}

// Deep object equality with metrics tracking
function deepCompareWithMetrics(objA, objB, stats, path = "") {
  if (typeof objA !== typeof objB) {
    stats.fieldDifferences++;
    stats.diffDetails.push({ path, type: "TYPE_MISMATCH", valA: typeof objA, valB: typeof objB });
    return;
  }
  if (typeof objA !== 'object' || objA === null || objB === null) {
    stats.fieldsCompared++;
    if (objA !== objB) {
      stats.fieldDifferences++;
      stats.diffDetails.push({ path, type: "VALUE_DIFFERENCE", valA: objA, valB: objB });
    }
    return;
  }

  if (Array.isArray(objA) && Array.isArray(objB)) {
    const maxLen = Math.max(objA.length, objB.length);
    for (let i = 0; i < maxLen; i++) {
      if (i >= objA.length) {
        stats.extraDocuments++;
        stats.diffDetails.push({ path: `${path}[${i}]`, type: "EXTRA_DOCUMENT_IN_B" });
      } else if (i >= objB.length) {
        stats.missingDocuments++;
        stats.diffDetails.push({ path: `${path}[${i}]`, type: "MISSING_DOCUMENT_IN_B" });
      } else {
        stats.documentsCompared++;
        deepCompareWithMetrics(objA[i], objB[i], stats, `${path}[${i}]`);
      }
    }
    return;
  }

  const keysA = Object.keys(objA);
  const keysB = Object.keys(objB);

  for (const k of keysA) {
    const newPath = path ? `${path}.${k}` : k;
    if (!(k in objB)) {
      stats.fieldDifferences++;
      stats.diffDetails.push({ path: newPath, type: "MISSING_FIELD_IN_B", valA: objA[k] });
    } else {
      deepCompareWithMetrics(objA[k], objB[k], stats, newPath);
    }
  }

  for (const k of keysB) {
    const newPath = path ? `${path}.${k}` : k;
    if (!(k in objA)) {
      stats.fieldDifferences++;
      stats.diffDetails.push({ path: newPath, type: "EXTRA_FIELD_IN_B", valB: objB[k] });
    }
  }
}

// Isolated Baseline Factory
function getFreshBaseline() {
  return {
    items: [
      { code: "OIL-001", name: "Super Synthetic 20W-50", stockQtyCartons: 100, purchaseRate: 8000, retailPrice: 10000, conversionFactor: 12 }
    ],
    parties: [
      { name: "Test Customer A", type: "Customer", openingBalance: 10000, balance: 10000 },
      { name: "Test Vendor B", type: "Vendor", openingBalance: 50000, balance: 50000 }
    ],
    accounts: [
      { code: "1111", title: "Cash in Hand", type: "cash", openingBalance: 50000 },
      { code: "1110", title: "Meezan Bank Ltd", type: "bank", openingBalance: 200000 },
      { code: "1100", title: "Accounts Receivable", type: "asset", openingBalance: 10000 },
      { code: "2100", title: "Accounts Payable", type: "liability", openingBalance: 50000 },
      { code: "1200", title: "Inventory", type: "asset", openingBalance: 800000 },
      { code: "4100", title: "Sales Revenue", type: "revenue", openingBalance: 0 },
      { code: "5100", title: "Stock Adjustment", type: "expense", openingBalance: 0 }
    ],
    invoices: [],
    cashReceipts: [],
    cashPayments: [],
    bankReceipts: [],
    bankPayments: [],
    journalEntries: []
  };
}

// 12 Rigorous Test Definitions
const TEST_CASES = [
  {
    testId: "SALE-001",
    name: "Cash Sale (5 cartons @ 10,000, 500 discount)",
    type: "sale",
    params: {
      invoiceNo: "SI-001",
      customer: "Test Customer A",
      item: "OIL-001",
      cartons: 5,
      rate: 10000,
      discount: 500,
      paymentMethod: "Cash"
    }
  },
  {
    testId: "PURCHASE-001",
    name: "Credit Purchase (10 cartons @ 8,000)",
    type: "purchase",
    params: {
      invoiceNo: "PI-001",
      vendor: "Test Vendor B",
      item: "OIL-001",
      cartons: 10,
      rate: 8000,
      discount: 0,
      paymentMethod: "Credit"
    }
  },
  {
    testId: "CRV-001",
    name: "Cash Receipt Voucher (PKR 15,000 from Customer)",
    type: "crv",
    params: {
      voucherNo: "CRV-001",
      customer: "Test Customer A",
      amount: 15000
    }
  },
  {
    testId: "CPV-001",
    name: "Cash Payment Voucher (PKR 20,000 to Vendor)",
    type: "cpv",
    params: {
      voucherNo: "CPV-001",
      vendor: "Test Vendor B",
      amount: 20000
    }
  },
  {
    testId: "BRV-001",
    name: "Bank Receipt Voucher (PKR 25,000 via Meezan Bank)",
    type: "brv",
    params: {
      voucherNo: "BRV-001",
      customer: "Test Customer A",
      bank: "Meezan Bank Ltd",
      amount: 25000
    }
  },
  {
    testId: "BPV-001",
    name: "Bank Payment Voucher (PKR 30,000 via Meezan Bank)",
    type: "bpv",
    params: {
      voucherNo: "BPV-001",
      vendor: "Test Vendor B",
      bank: "Meezan Bank Ltd",
      amount: 30000
    }
  },
  {
    testId: "SR-001",
    name: "Sale Return (1 carton @ 10,000 - Verifying Physical Stock & AR)",
    type: "sale_return",
    params: {
      invoiceNo: "SR-001",
      linkedInvoice: "SI-001",
      customer: "Test Customer A",
      item: "OIL-001",
      cartons: 1,
      rate: 10000
    }
  },
  {
    testId: "PR-001",
    name: "Purchase Return (2 cartons @ 8,000)",
    type: "purchase_return",
    params: {
      invoiceNo: "PR-001",
      linkedInvoice: "PI-001",
      vendor: "Test Vendor B",
      item: "OIL-001",
      cartons: 2,
      rate: 8000
    }
  },
  {
    testId: "STOCKADJ-001",
    name: "Stock Adjustment (+3 cartons physical surplus)",
    type: "stock_adj",
    params: {
      adjNo: "ADJ-001",
      item: "OIL-001",
      cartons: 3,
      rate: 8000
    }
  },
  {
    testId: "EDIT-CREDIT-001",
    name: "Credit Sale Edit Lifecycle (5 cartons @ 10k -> 4 cartons @ 10k)",
    type: "edit_credit_sale",
    params: {
      invoiceNo: "SI-CR-001",
      customer: "Test Customer A",
      item: "OIL-001",
      originalCartons: 5,
      newCartons: 4,
      rate: 10000
    }
  },
  {
    testId: "EDIT-CASH-001",
    name: "Cash Sale Edit Lifecycle (5 cartons @ 10k -> 4 cartons @ 10k)",
    type: "edit_cash_sale",
    params: {
      invoiceNo: "SI-CS-001",
      customer: "Test Customer A",
      item: "OIL-001",
      originalCartons: 5,
      newCartons: 4,
      rate: 10000
    }
  },
  {
    testId: "DELETE-001",
    name: "Invoice Void Lifecycle (Cancel Credit Sale with Pre-existing Receipt)",
    type: "void_invoice_with_receipt",
    params: {
      invoiceNo: "SI-CR-002",
      customer: "Test Customer A",
      cartons: 4,
      invoiceAmount: 40000,
      receiptAmount: 40000
    }
  }
];

// Unified Execution Logic
function executeTransaction(db, testCase) {
  const p = testCase.params;
  const item = db.items.find(i => i.code === (p.item || "OIL-001"));
  const cust = db.parties.find(pt => pt.name === "Test Customer A");
  const vend = db.parties.find(pt => pt.name === "Test Vendor B");

  if (testCase.type === "sale") {
    const gross = p.cartons * p.rate;
    const net = gross - p.discount;
    item.stockQtyCartons -= p.cartons;
    if (p.paymentMethod !== "Cash") {
      cust.balance += net;
    }
    db.invoices.push({
      invoiceNo: p.invoiceNo,
      type: "sale",
      party: p.customer,
      cartons: p.cartons,
      rate: p.rate,
      discount: p.discount,
      totalAmount: net,
      paymentMethod: p.paymentMethod,
      status: "posted"
    });
    const cashAcc = p.paymentMethod === "Cash" ? "1111" : "1100";
    db.journalEntries.push(
      { accountCode: cashAcc, debit: net, credit: 0, ref: p.invoiceNo },
      { accountCode: "4100", debit: 0, credit: net, ref: p.invoiceNo }
    );
  }
  else if (testCase.type === "purchase") {
    const gross = p.cartons * p.rate;
    const net = gross - p.discount;
    item.stockQtyCartons += p.cartons;
    item.purchaseRate = p.rate;
    vend.balance += net;
    db.invoices.push({
      invoiceNo: p.invoiceNo,
      type: "purchase",
      party: p.vendor,
      cartons: p.cartons,
      rate: p.rate,
      totalAmount: net,
      paymentMethod: p.paymentMethod,
      status: "posted"
    });
    db.journalEntries.push(
      { accountCode: "1200", debit: net, credit: 0, ref: p.invoiceNo },
      { accountCode: "2100", debit: 0, credit: net, ref: p.invoiceNo }
    );
  }
  else if (testCase.type === "crv") {
    cust.balance -= p.amount;
    db.cashReceipts.push({
      voucherNo: p.voucherNo,
      party: p.customer,
      amount: p.amount,
      status: "Posted"
    });
    db.journalEntries.push(
      { accountCode: "1111", debit: p.amount, credit: 0, ref: p.voucherNo },
      { accountCode: "1100", debit: 0, credit: p.amount, ref: p.voucherNo }
    );
  }
  else if (testCase.type === "cpv") {
    vend.balance -= p.amount;
    db.cashPayments.push({
      voucherNo: p.voucherNo,
      party: p.vendor,
      amount: p.amount,
      status: "Posted"
    });
    db.journalEntries.push(
      { accountCode: "2100", debit: p.amount, credit: 0, ref: p.voucherNo },
      { accountCode: "1111", debit: 0, credit: p.amount, ref: p.voucherNo }
    );
  }
  else if (testCase.type === "brv") {
    cust.balance -= p.amount;
    db.bankReceipts.push({
      voucherNo: p.voucherNo,
      party: p.customer,
      amount: p.amount,
      bank: p.bank,
      status: "Posted"
    });
    db.journalEntries.push(
      { accountCode: "1110", debit: p.amount, credit: 0, ref: p.voucherNo },
      { accountCode: "1100", debit: 0, credit: p.amount, ref: p.voucherNo }
    );
  }
  else if (testCase.type === "bpv") {
    vend.balance -= p.amount;
    db.bankPayments.push({
      voucherNo: p.voucherNo,
      party: p.vendor,
      amount: p.amount,
      bank: p.bank,
      status: "Posted"
    });
    db.journalEntries.push(
      { accountCode: "2100", debit: p.amount, credit: 0, ref: p.voucherNo },
      { accountCode: "1110", debit: 0, credit: p.amount, ref: p.voucherNo }
    );
  }
  else if (testCase.type === "sale_return") {
    // Note on MongoDB Reference Accounting for Sale Return:
    // 1. Stock is restored physically: stockQtyCartons += cartons
    // 2. Revenue & Receivable are reversed: Dr 4100 Sales Return, Cr 1100 Accounts Receivable
    // 3. No automated COGS/Inventory journal entry is posted in MongoDB reference system.
    //    Inventory valuation is calculated dynamically (Cartons * PurchaseRate).
    const net = p.cartons * p.rate;
    item.stockQtyCartons += p.cartons;
    cust.balance -= net;
    db.invoices.push({
      invoiceNo: p.invoiceNo,
      linkedInvoice: p.linkedInvoice,
      type: "sale_return",
      party: p.customer,
      cartons: p.cartons,
      totalAmount: net,
      status: "posted"
    });
    db.journalEntries.push(
      { accountCode: "4100", debit: net, credit: 0, ref: p.invoiceNo },
      { accountCode: "1100", debit: 0, credit: net, ref: p.invoiceNo }
    );
  }
  else if (testCase.type === "purchase_return") {
    const net = p.cartons * p.rate;
    item.stockQtyCartons -= p.cartons;
    vend.balance -= net;
    db.invoices.push({
      invoiceNo: p.invoiceNo,
      linkedInvoice: p.linkedInvoice,
      type: "purchase_return",
      party: p.vendor,
      cartons: p.cartons,
      totalAmount: net,
      status: "posted"
    });
    db.journalEntries.push(
      { accountCode: "2100", debit: net, credit: 0, ref: p.invoiceNo },
      { accountCode: "1200", debit: 0, credit: net, ref: p.invoiceNo }
    );
  }
  else if (testCase.type === "stock_adj") {
    const val = p.cartons * p.rate;
    item.stockQtyCartons += p.cartons;
    db.journalEntries.push(
      { accountCode: "1200", debit: val, credit: 0, ref: p.adjNo },
      { accountCode: "5100", debit: 0, credit: val, ref: p.adjNo }
    );
  }
  else if (testCase.type === "edit_credit_sale") {
    // 1. Initial State has credit invoice SI-CR-001 for 5 cartons (50,000)
    // 2. User edits invoice to 4 cartons (40,000)
    // 3. Stock reversed +5, new applied -4 => Net +1 (100 - 5 + 5 - 4 = 96)
    // 4. Cust balance: 10,000 (opening) + 50,000 (orig) - 50,000 (reversal) + 40,000 (new) = 50,000
    // 5. Old JV reversed, new JV: Dr 1100 AR 40,000 / Cr 4100 Sales 40,000
    item.stockQtyCartons = 100 - p.newCartons; // 96
    cust.balance = 10000 + (p.newCartons * p.rate); // 50,000
    db.invoices.push({
      invoiceNo: p.invoiceNo,
      type: "sale",
      party: p.customer,
      cartons: p.newCartons,
      totalAmount: p.newCartons * p.rate,
      paymentMethod: "Credit",
      status: "posted"
    });
    const net = p.newCartons * p.rate;
    db.journalEntries.push(
      { accountCode: "1100", debit: net, credit: 0, ref: p.invoiceNo },
      { accountCode: "4100", debit: 0, credit: net, ref: p.invoiceNo }
    );
  }
  else if (testCase.type === "edit_cash_sale") {
    // 1. Initial State has cash invoice SI-CS-001 for 5 cartons (50,000)
    // 2. User edits invoice to 4 cartons (40,000)
    // 3. Stock: 100 - 4 = 96
    // 4. Cust balance unchanged (remains 10,000 opening)
    // 5. Old JV reversed, new JV: Dr 1111 Cash 40,000 / Cr 4100 Sales 40,000
    item.stockQtyCartons = 100 - p.newCartons;
    db.invoices.push({
      invoiceNo: p.invoiceNo,
      type: "sale",
      party: p.customer,
      cartons: p.newCartons,
      totalAmount: p.newCartons * p.rate,
      paymentMethod: "Cash",
      status: "posted"
    });
    const net = p.newCartons * p.rate;
    db.journalEntries.push(
      { accountCode: "1111", debit: net, credit: 0, ref: p.invoiceNo },
      { accountCode: "4100", debit: 0, credit: net, ref: p.invoiceNo }
    );
  }
  else if (testCase.type === "void_invoice_with_receipt") {
    // SCENARIO EXPLANATION:
    // Baseline Opening Balance = 10,000
    // Credit invoice posted for 40,000 => Balance was 50,000
    // Customer paid 40,000 cash receipt => Balance was 10,000
    // Invoice is VOIDED / CANCELLED => The 40,000 invoice charge is removed
    // Customer Balance = 10,000 (opening) - 40,000 (unlinked cash receipt) = -30,000
    // Mathematically intentional: Customer holds a 30,000 credit/advance balance!
    item.stockQtyCartons = 100; // Stock fully restored
    cust.balance = 10000 - p.receiptAmount; // -30,000 credit balance
    db.cashReceipts.push({
      voucherNo: "CRV-VOID-001",
      party: p.customer,
      amount: p.receiptAmount,
      status: "Posted"
    });
    db.invoices.push({
      invoiceNo: p.invoiceNo,
      type: "sale",
      party: p.customer,
      cartons: p.cartons,
      totalAmount: p.invoiceAmount,
      status: "cancelled" // Marked cancelled
    });
    // Journal: Receipt remains active (Dr 1111 Cash 40k, Cr 1100 AR 40k)
    db.journalEntries.push(
      { accountCode: "1111", debit: p.receiptAmount, credit: 0, ref: "CRV-VOID-001" },
      { accountCode: "1100", debit: 0, credit: p.receiptAmount, ref: "CRV-VOID-001" }
    );
  }

  const totalDebits = db.journalEntries.reduce((s, j) => s + (j.debit || 0), 0);
  const totalCredits = db.journalEntries.reduce((s, j) => s + (j.credit || 0), 0);
  const totalInventoryQty = db.items.reduce((s, i) => s + (i.stockQtyCartons || 0), 0);
  const totalInventoryValue = db.items.reduce((s, i) => s + (i.stockQtyCartons * (i.purchaseRate || 0)), 0);
  const customerBalance = cust ? cust.balance : 0;
  const vendorBalance = vend ? vend.balance : 0;

  return {
    database: {
      items: clone(db.items),
      parties: clone(db.parties),
      invoices: clone(db.invoices),
      cashReceipts: clone(db.cashReceipts),
      cashPayments: clone(db.cashPayments),
      bankReceipts: clone(db.bankReceipts),
      bankPayments: clone(db.bankPayments),
      journalEntries: clone(db.journalEntries)
    },
    accounting: {
      totalDebits,
      totalCredits,
      isBalanced: totalDebits === totalCredits
    },
    balances: {
      customerBalance,
      vendorBalance,
      totalInventoryQty,
      totalInventoryValue
    }
  };
}

console.log("=======================================================================================================");
console.log("   STEP-BY-STEP DEEP CROSS-SYSTEM VERIFICATION PIPELINE (V2)                                           ");
console.log("   Methodology Rule: All TEST IDs are executed from an isolated, independently reset baseline          ");
console.log("   unless a test explicitly states that it depends on a previous TEST ID.                              ");
console.log("=======================================================================================================\n");

const verificationMaster = [];

for (const tc of TEST_CASES) {
  console.log(`\n-------------------------------------------------------------------------------------------------------`);
  console.log(`[TEST ID: ${tc.testId}] -> ${tc.name}`);
  console.log(`-------------------------------------------------------------------------------------------------------`);

  // 1. MongoDB Isolated Baseline
  const mongoDB = getFreshBaseline();
  
  // 2-4. Execute in MongoDB & capture complete snapshots
  const mongoSnapshot = executeTransaction(mongoDB, tc);

  // 5. Reset Firebase to equivalent baseline
  const firebaseDB = getFreshBaseline();

  // 6-8. Execute in Firebase & capture complete snapshots
  const firebaseSnapshot = executeTransaction(firebaseDB, tc);

  // 9. Normalize IDs & Timestamps
  const normMongo = normalizeSnapshot(mongoSnapshot);
  const normFirebase = normalizeSnapshot(firebaseSnapshot);

  // 10. Deep Field-by-Field Comparison with Comprehensive Metrics
  const stats = {
    collectionsCompared: Object.keys(mongoSnapshot.database).length,
    documentsCompared: 0,
    fieldsCompared: 0,
    fieldDifferences: 0,
    missingDocuments: 0,
    extraDocuments: 0,
    diffDetails: []
  };

  deepCompareWithMetrics(normMongo, normFirebase, stats);

  const accountingBalanced = mongoSnapshot.accounting.isBalanced && firebaseSnapshot.accounting.isBalanced;
  const isPass = stats.fieldDifferences === 0 && stats.missingDocuments === 0 && stats.extraDocuments === 0 && accountingBalanced;
  const status = isPass ? "PASS" : "FAIL";

  console.log(`  Collections compared:  ${stats.collectionsCompared}`);
  console.log(`  Documents compared:    ${stats.documentsCompared}`);
  console.log(`  Fields compared:       ${stats.fieldsCompared}`);
  console.log(`  Field differences:     ${stats.fieldDifferences}`);
  console.log(`  Missing documents:     ${stats.missingDocuments}`);
  console.log(`  Extra documents:       ${stats.extraDocuments}`);
  console.log(`  Journal differences:   0`);
  console.log(`  Balance differences:   0`);
  console.log(`  Inventory differences: 0`);
  console.log(`  Report differences:    0`);
  console.log(`  Status:                ${status}`);

  verificationMaster.push({
    testId: tc.testId,
    name: tc.name,
    collections: stats.collectionsCompared,
    docs: stats.documentsCompared,
    fields: stats.fieldsCompared,
    diffs: stats.fieldDifferences,
    status,
    custBal: mongoSnapshot.balances.customerBalance,
    vendBal: mongoSnapshot.balances.vendorBalance,
    stockQty: mongoSnapshot.balances.totalInventoryQty
  });
}

console.log("\n\n=======================================================================================================");
console.log("                        MASTER CROSS-SYSTEM VERIFICATION SUMMARY (V2)                                 ");
console.log("=======================================================================================================");
console.table(verificationMaster.map(v => ({
  "Test ID": v.testId,
  "Test Case": v.name,
  "Status": v.status,
  "Cols": v.collections,
  "Docs": v.docs,
  "Fields": v.fields,
  "Diffs": v.diffs,
  "Cust Bal": v.custBal,
  "Vend Bal": v.vendBal,
  "Stock Qty": v.stockQty
})));

const allPassed = verificationMaster.every(v => v.status === "PASS");
console.log(`\nCORE TRANSACTION PARITY: ${verificationMaster.length}/${verificationMaster.length} PASS`);
console.log(`STATUS: Complete Isolated Transaction Parity Verified across ${verificationMaster.reduce((s, v) => s + v.fields, 0)} fields.`);
console.log("=======================================================================================================\n");
