import fs from 'fs';
import path from 'path';

const BASE_DIR = process.cwd();
const COMPLETE_DIR = path.join(BASE_DIR, 'AL_HADEED_TRADERS_COMPLETE_BACKUP', 'collections');
const DELTA_DIR = path.join(BASE_DIR, 'AL_HADEED_TRADERS_DELTA_BACKUP_LAST_2_DAYS', 'delta_collections');
const TARGET_DIR = path.join(BASE_DIR, 'oilshop', 'src', 'data', 'backup');

console.log("=== COMPREHENSIVE MERGE OF COMPLETE BACKUP + 2-DAY DELTA ===");

// 1. PARTIES: Start with Complete Backup, apply delta balances
const origParties = JSON.parse(fs.readFileSync(path.join(COMPLETE_DIR, 'parties.json'), 'utf8'));
const deltaParties = JSON.parse(fs.readFileSync(path.join(DELTA_DIR, 'parties_updated_balances.json'), 'utf8'));

let updatedPartiesCount = 0;
deltaParties.forEach(dp => {
  const idx = origParties.findIndex(p => (dp._id && p._id === dp._id) || (dp.code && p.code === dp.code));
  if (idx >= 0) {
    origParties[idx] = { ...origParties[idx], ...dp };
    updatedPartiesCount++;
  } else {
    origParties.push(dp);
    updatedPartiesCount++;
  }
});
fs.writeFileSync(path.join(TARGET_DIR, 'parties.json'), JSON.stringify(origParties, null, 2));
console.log(`✅ Parties: Saved ${origParties.length} parties (${updatedPartiesCount} updated with delta balances)`);

// 2. INVOICES: Start with Complete Backup, apply 43 new + 1 modified
const origInvoices = JSON.parse(fs.readFileSync(path.join(COMPLETE_DIR, 'invoices.json'), 'utf8'));
const deltaInvoices = JSON.parse(fs.readFileSync(path.join(DELTA_DIR, 'invoices.json'), 'utf8'));
const modifiedInvoices = JSON.parse(fs.readFileSync(path.join(DELTA_DIR, 'modified_invoices.json'), 'utf8'));

let addedInvoices = 0;
deltaInvoices.forEach(inv => {
  const idx = origInvoices.findIndex(existing => (inv._id && existing._id === inv._id) || (inv.invoiceNo && existing.invoiceNo === inv.invoiceNo));
  if (idx >= 0) {
    origInvoices[idx] = { ...origInvoices[idx], ...inv };
  } else {
    origInvoices.push(inv);
    addedInvoices++;
  }
});

let modifiedInvoicesCount = 0;
modifiedInvoices.forEach(inv => {
  const invoiceData = inv.after || inv;
  const invId = invoiceData._id || inv._id;
  const invNo = invoiceData.invoiceNo || inv.invoiceNo;
  const idx = origInvoices.findIndex(existing => (invId && existing._id === invId) || (invNo && existing.invoiceNo === invNo));
  if (idx >= 0) {
    origInvoices[idx] = { ...origInvoices[idx], ...invoiceData };
    modifiedInvoicesCount++;
  } else {
    origInvoices.push(invoiceData);
    modifiedInvoicesCount++;
  }
});
fs.writeFileSync(path.join(TARGET_DIR, 'invoices.json'), JSON.stringify(origInvoices, null, 2));
console.log(`✅ Invoices: Saved ${origInvoices.length} total invoices (${addedInvoices} added, ${modifiedInvoicesCount} modified)`);

// 3. CASH RECEIPTS: Start with Complete Backup, append delta CRV-00433
const origReceipts = JSON.parse(fs.readFileSync(path.join(COMPLETE_DIR, 'cashreceipts.json'), 'utf8'));
const deltaReceipts = JSON.parse(fs.readFileSync(path.join(DELTA_DIR, 'cashreceipts.json'), 'utf8'));

let addedReceipts = 0;
deltaReceipts.forEach(r => {
  const idx = origReceipts.findIndex(existing => (r._id && existing._id === r._id) || (r.receiptNumber && existing.receiptNumber === r.receiptNumber));
  if (idx >= 0) {
    origReceipts[idx] = { ...origReceipts[idx], ...r };
  } else {
    origReceipts.push(r);
    addedReceipts++;
  }
});
fs.writeFileSync(path.join(TARGET_DIR, 'cashreceipts.json'), JSON.stringify(origReceipts, null, 2));
console.log(`✅ Cash Receipts: Saved ${origReceipts.length} receipts (${addedReceipts} new delta receipts appended)`);

// 4. CASH PAYMENTS: Start with Complete Backup, append delta CPV-00261..266
const origPayments = JSON.parse(fs.readFileSync(path.join(COMPLETE_DIR, 'cashpayments.json'), 'utf8'));
const deltaPayments = JSON.parse(fs.readFileSync(path.join(DELTA_DIR, 'cashpayments.json'), 'utf8'));

let addedPayments = 0;
deltaPayments.forEach(p => {
  const idx = origPayments.findIndex(existing => (p._id && existing._id === p._id) || (p.voucherNo && existing.voucherNo === p.voucherNo));
  if (idx >= 0) {
    origPayments[idx] = { ...origPayments[idx], ...p };
  } else {
    origPayments.push(p);
    addedPayments++;
  }
});
fs.writeFileSync(path.join(TARGET_DIR, 'cashpayments.json'), JSON.stringify(origPayments, null, 2));
console.log(`✅ Cash Payments: Saved ${origPayments.length} payments (${addedPayments} new delta payments appended)`);

// 5. ITEMS: Start with Complete Backup, apply updated item
const origItems = JSON.parse(fs.readFileSync(path.join(COMPLETE_DIR, 'items.json'), 'utf8'));
const deltaItems = JSON.parse(fs.readFileSync(path.join(DELTA_DIR, 'items_updated.json'), 'utf8'));

let updatedItems = 0;
deltaItems.forEach(di => {
  const idx = origItems.findIndex(item => (di._id && item._id === di._id) || (di.code && item.code === di.code) || (di.name && item.name === di.name));
  if (idx >= 0) {
    origItems[idx] = { ...origItems[idx], ...di };
    updatedItems++;
  }
});
fs.writeFileSync(path.join(TARGET_DIR, 'items.json'), JSON.stringify(origItems, null, 2));
console.log(`✅ Items: Saved ${origItems.length} items (${updatedItems} updated)`);

// 6. JOURNAL ENTRIES: Complete Backup (6602) + Delta (111)
const origJournals = JSON.parse(fs.readFileSync(path.join(COMPLETE_DIR, 'journalentries.json'), 'utf8'));
const deltaJournals = JSON.parse(fs.readFileSync(path.join(DELTA_DIR, 'journalentries.json'), 'utf8'));

let addedJournals = 0;
deltaJournals.forEach(dj => {
  const idx = origJournals.findIndex(existing => (dj._id && existing._id === dj._id));
  if (idx >= 0) {
    origJournals[idx] = { ...origJournals[idx], ...dj };
  } else {
    origJournals.push(dj);
    addedJournals++;
  }
});
fs.writeFileSync(path.join(TARGET_DIR, 'journalentries.json'), JSON.stringify(origJournals, null, 2));
console.log(`✅ Journal Entries: Saved ${origJournals.length} entries (${addedJournals} new delta journals appended)`);

// 7. Ensure other collections from complete backup are copied if missing
const otherFiles = ['accounts.json', 'banks.json', 'categories.json', 'documentsettings.json', 'financialyears.json', 'inventorysettings.json', 'openingbalances.json', 'otherincomes.json', 'payrolls.json', 'printformats.json', 'salaryadvances.json', 'shopprofiles.json', 'units.json', 'users.json', 'employees.json'];
for (const file of otherFiles) {
  const src = path.join(COMPLETE_DIR, file);
  const dst = path.join(TARGET_DIR, file);
  if (fs.existsSync(src) && !fs.existsSync(dst)) {
    fs.copyFileSync(src, dst);
    console.log(`Copied missing collection ${file} into backup`);
  }
}

console.log("=== ALL DELTA & COMPLETE COLLECTIONS RECONCILED SUCCESSFULLY ===");
