import fs from 'fs';
import path from 'path';

const DELTA_DIR = path.join(process.cwd(), 'AL_HADEED_TRADERS_DELTA_BACKUP_LAST_2_DAYS', 'delta_collections');
const TARGET_DIR = path.join(process.cwd(), 'oilshop', 'src', 'data', 'backup');

console.log("=== APPLYING 2-DAY DELTA BACKUP TO ERP DATASET ===");

// 1. Update Parties
const partiesFile = path.join(TARGET_DIR, 'parties.json');
const deltaPartiesFile = path.join(DELTA_DIR, 'parties_updated_balances.json');
if (fs.existsSync(partiesFile) && fs.existsSync(deltaPartiesFile)) {
  const parties = JSON.parse(fs.readFileSync(partiesFile, 'utf8'));
  const deltaParties = JSON.parse(fs.readFileSync(deltaPartiesFile, 'utf8'));
  
  let updatedCount = 0;
  deltaParties.forEach(dp => {
    const idx = parties.findIndex(p => p._id === dp._id || p.code === dp.code);
    if (idx >= 0) {
      parties[idx] = { ...parties[idx], ...dp };
      updatedCount++;
    } else {
      parties.push(dp);
      updatedCount++;
    }
  });

  fs.writeFileSync(partiesFile, JSON.stringify(parties, null, 2));
  console.log(`✅ Parties: Updated ${updatedCount} party balances in ${partiesFile}`);
}

// 2. Add Invoices & Update Modified Invoices
const invoicesFile = path.join(TARGET_DIR, 'invoices.json');
const deltaInvoicesFile = path.join(DELTA_DIR, 'invoices.json');
const modifiedInvoicesFile = path.join(DELTA_DIR, 'modified_invoices.json');

let invoices = [];
if (fs.existsSync(invoicesFile)) {
  invoices = JSON.parse(fs.readFileSync(invoicesFile, 'utf8'));
}

let addedInvoices = 0;
if (fs.existsSync(deltaInvoicesFile)) {
  const deltaInvoices = JSON.parse(fs.readFileSync(deltaInvoicesFile, 'utf8'));
  deltaInvoices.forEach(inv => {
    const idx = invoices.findIndex(existing => existing._id === inv._id || existing.invoiceNo === inv.invoiceNo);
    if (idx >= 0) {
      invoices[idx] = { ...invoices[idx], ...inv };
    } else {
      invoices.push(inv);
      addedInvoices++;
    }
  });
}

let modifiedCount = 0;
if (fs.existsSync(modifiedInvoicesFile)) {
  const modInvoices = JSON.parse(fs.readFileSync(modifiedInvoicesFile, 'utf8'));
  modInvoices.forEach(inv => {
    const invoiceData = inv.after || inv;
    const invId = invoiceData._id || inv._id;
    const invNo = invoiceData.invoiceNo || inv.invoiceNo;
    const idx = invoices.findIndex(existing => existing._id === invId || existing.invoiceNo === invNo);
    if (idx >= 0) {
      invoices[idx] = { ...invoices[idx], ...invoiceData };
      modifiedCount++;
    } else {
      invoices.push(invoiceData);
      modifiedCount++;
    }
  });
}

fs.writeFileSync(invoicesFile, JSON.stringify(invoices, null, 2));
console.log(`✅ Invoices: Added ${addedInvoices} new invoices and modified ${modifiedCount} in ${invoicesFile}`);

// 3. Add Cash Receipts
const receiptsFile = path.join(TARGET_DIR, 'cashreceipts.json');
const deltaReceiptsFile = path.join(DELTA_DIR, 'cashreceipts.json');
if (fs.existsSync(deltaReceiptsFile)) {
  let receipts = [];
  if (fs.existsSync(receiptsFile)) {
    receipts = JSON.parse(fs.readFileSync(receiptsFile, 'utf8'));
  }
  const deltaReceipts = JSON.parse(fs.readFileSync(deltaReceiptsFile, 'utf8'));
  let addedReceipts = 0;
  deltaReceipts.forEach(r => {
    const idx = receipts.findIndex(existing => existing._id === r._id || existing.receiptNumber === r.receiptNumber || existing.voucherNo === r.voucherNo);
    if (idx >= 0) {
      receipts[idx] = { ...receipts[idx], ...r };
    } else {
      receipts.push(r);
      addedReceipts++;
    }
  });
  fs.writeFileSync(receiptsFile, JSON.stringify(receipts, null, 2));
  console.log(`✅ Cash Receipts: Added ${addedReceipts} new receipt vouchers in ${receiptsFile}`);
}

// 4. Add Cash Payments
const paymentsFile = path.join(TARGET_DIR, 'cashpayments.json');
const deltaPaymentsFile = path.join(DELTA_DIR, 'cashpayments.json');
if (fs.existsSync(deltaPaymentsFile)) {
  let payments = [];
  if (fs.existsSync(paymentsFile)) {
    payments = JSON.parse(fs.readFileSync(paymentsFile, 'utf8'));
  }
  const deltaPayments = JSON.parse(fs.readFileSync(deltaPaymentsFile, 'utf8'));
  let addedPayments = 0;
  deltaPayments.forEach(p => {
    const idx = payments.findIndex(existing => existing._id === p._id || existing.paymentNumber === p.paymentNumber || existing.voucherNo === p.voucherNo);
    if (idx >= 0) {
      payments[idx] = { ...payments[idx], ...p };
    } else {
      payments.push(p);
      addedPayments++;
    }
  });
  fs.writeFileSync(paymentsFile, JSON.stringify(payments, null, 2));
  console.log(`✅ Cash Payments: Added ${addedPayments} new payment vouchers in ${paymentsFile}`);
}

// 5. Update Items
const itemsFile = path.join(TARGET_DIR, 'items.json');
const deltaItemsFile = path.join(DELTA_DIR, 'items_updated.json');
if (fs.existsSync(itemsFile) && fs.existsSync(deltaItemsFile)) {
  const items = JSON.parse(fs.readFileSync(itemsFile, 'utf8'));
  const deltaItems = JSON.parse(fs.readFileSync(deltaItemsFile, 'utf8'));
  let updatedItems = 0;
  deltaItems.forEach(di => {
    const idx = items.findIndex(item => item._id === di._id || item.code === di.code || item.name === di.name);
    if (idx >= 0) {
      items[idx] = { ...items[idx], ...di };
      updatedItems++;
    }
  });
  fs.writeFileSync(itemsFile, JSON.stringify(items, null, 2));
  console.log(`✅ Items: Updated ${updatedItems} items in ${itemsFile}`);
}

console.log("=== DELTA BACKUP APPLIED SUCCESSFULLY ===");
