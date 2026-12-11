import dns from 'node:dns';
dns.setDefaultResultOrder('ipv4first');

import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import https from 'https';

https.globalAgent = new https.Agent({ family: 4, keepAlive: true });

const PROJECT_ID = "al-hadeed-traders";
const DATABASE_ID = "(default)";
const SERVICE_ACCOUNT_PATH = "d:/Alhadid traders/al-hadeed-traders-firebase-adminsdk-fbsvc-3ea10d6b23.json";
const BACKUP_DIR = "d:/Alhadid traders/oilshop/scripts/migration/backups/atlas_export_primary";

const COLLECTION_MAPPINGS = [
  { mongoName: "accounts", firestoreName: "accounts" },
  { mongoName: "bankpayments", firestoreName: "bank_payments" },
  { mongoName: "bankreceipts", firestoreName: "bank_receipts" },
  { mongoName: "banks", firestoreName: "banks" },
  { mongoName: "barcodes", firestoreName: "barcodes" },
  { mongoName: "cashpayments", firestoreName: "cash_payments" },
  { mongoName: "cashreceipts", firestoreName: "cash_receipts" },
  { mongoName: "categories", firestoreName: "categories" },
  { mongoName: "customers", firestoreName: "customers" },
  { mongoName: "documentsettings", firestoreName: "document_settings" },
  { mongoName: "employees", firestoreName: "employees" },
  { mongoName: "expenses", firestoreName: "expenses" },
  { mongoName: "financialyears", firestoreName: "financial_years" },
  { mongoName: "inventorysettings", firestoreName: "inventory_settings" },
  { mongoName: "invoices", firestoreName: "invoices" },
  { mongoName: "items", firestoreName: "items" },
  { mongoName: "jobs", firestoreName: "jobs" },
  { mongoName: "journalentries", firestoreName: "journal_entries" },
  { mongoName: "journals", firestoreName: "journals" },
  { mongoName: "ledgers", firestoreName: "ledgers" },
  { mongoName: "locations", firestoreName: "locations" },
  { mongoName: "messagelogs", firestoreName: "message_logs" },
  { mongoName: "openingbalances", firestoreName: "opening_balances" },
  { mongoName: "otherincomes", firestoreName: "other_incomes" },
  { mongoName: "parties", firestoreName: "parties" },
  { mongoName: "payrolls", firestoreName: "payrolls" },
  { mongoName: "printformats", firestoreName: "print_formats" },
  { mongoName: "products", firestoreName: "products" },
  { mongoName: "productserials", firestoreName: "product_serials" },
  { mongoName: "purchaseorders", firestoreName: "purchase_orders" },
  { mongoName: "purchases", firestoreName: "purchases" },
  { mongoName: "regions", firestoreName: "regions" },
  { mongoName: "roles", firestoreName: "roles" },
  { mongoName: "salaryadvances", firestoreName: "salary_advances" },
  { mongoName: "salaryloans", firestoreName: "salary_loans" },
  { mongoName: "salarysettlements", firestoreName: "salary_settlements" },
  { mongoName: "saleorders", firestoreName: "sale_orders" },
  { mongoName: "sales", firestoreName: "sales" },
  { mongoName: "shopprofiles", firestoreName: "shop_profiles" },
  { mongoName: "stocklogs", firestoreName: "stock_logs" },
  { mongoName: "systemlogs", firestoreName: "system_logs" },
  { mongoName: "transactions", firestoreName: "transactions" },
  { mongoName: "units", firestoreName: "units" },
  { mongoName: "users", firestoreName: "users" },
  { mongoName: "vehiclelogs", firestoreName: "vehicle_logs" },
  { mongoName: "vendors", firestoreName: "vendors" }
];

function base64url(str) {
  return Buffer.from(str).toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function httpsRequest(options, postData = null) {
  return new Promise((resolve, reject) => {
    const req = https.request(options, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        if (res.statusCode >= 200 && res.statusCode < 300) {
          try {
            resolve(JSON.parse(data));
          } catch (e) {
            resolve(data);
          }
        } else {
          reject(new Error(`HTTPS Request failed (${res.statusCode}): ${data}`));
        }
      });
    });
    req.on('error', reject);
    if (postData) req.write(postData);
    req.end();
  });
}

function httpsGet(urlStr, headers = {}) {
  const url = new URL(urlStr);
  return httpsRequest({
    hostname: url.hostname,
    path: url.pathname + url.search,
    method: 'GET',
    headers,
    family: 4
  });
}

async function getAccessToken(serviceAccount) {
  let now;
  try {
    const timeRes = await fetch("https://www.google.com");
    const serverDateHeader = timeRes.headers.get("date");
    now = Math.floor(new Date(serverDateHeader).getTime() / 1000) - 5;
  } catch (e) {
    now = Math.floor(Date.now() / 1000) - 60;
  }

  const header = { alg: "RS256", typ: "JWT", kid: serviceAccount.private_key_id };
  const claimSet = {
    iss: serviceAccount.client_email,
    scope: "https://www.googleapis.com/auth/cloud-platform https://www.googleapis.com/auth/datastore",
    aud: "https://oauth2.googleapis.com/token",
    exp: now + 3600,
    iat: now
  };

  const encodedHeader = base64url(JSON.stringify(header));
  const encodedClaim = base64url(JSON.stringify(claimSet));
  const signatureInput = `${encodedHeader}.${encodedClaim}`;

  const signer = crypto.createSign('RSA-SHA256');
  signer.update(signatureInput);
  const signature = base64url(signer.sign(serviceAccount.private_key));

  const jwt = `${signatureInput}.${signature}`;

  const postData = new URLSearchParams({
    grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
    assertion: jwt
  }).toString();

  const data = await httpsRequest({
    hostname: 'oauth2.googleapis.com',
    path: '/token',
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Content-Length': Buffer.byteLength(postData)
    },
    family: 4
  }, postData);

  if (!data.access_token) {
    throw new Error(`Failed to get OAuth token: ${JSON.stringify(data)}`);
  }
  return data.access_token;
}

function parseFirestoreValue(val) {
  if (!val) return null;
  if (val.stringValue !== undefined) return val.stringValue;
  if (val.integerValue !== undefined) return parseInt(val.integerValue, 10);
  if (val.doubleValue !== undefined) return parseFloat(val.doubleValue);
  if (val.booleanValue !== undefined) return val.booleanValue;
  if (val.timestampValue !== undefined) return val.timestampValue;
  if (val.nullValue !== undefined) return null;
  if (val.arrayValue !== undefined) {
    return (val.arrayValue.values || []).map(parseFirestoreValue);
  }
  if (val.mapValue !== undefined) {
    const obj = {};
    const fields = val.mapValue.fields || {};
    for (const k of Object.keys(fields)) {
      obj[k] = parseFirestoreValue(fields[k]);
    }
    return obj;
  }
  return null;
}

async function fetchFirestoreCollection(accessToken, collectionName) {
  const postData = JSON.stringify({
    structuredQuery: {
      from: [{ collectionId: collectionName }],
      limit: 10000
    }
  });

  const results = await httpsRequest({
    hostname: 'firestore.googleapis.com',
    path: `/v1/projects/${PROJECT_ID}/databases/${DATABASE_ID}/documents:runQuery`,
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      'Content-Length': Buffer.byteLength(postData)
    },
    family: 4
  }, postData);

  const documents = [];

  if (Array.isArray(results)) {
    for (const item of results) {
      if (item.document) {
        const doc = item.document;
        const id = doc.name.split('/').pop();
        const obj = { _id: id, id: id };
        const fields = doc.fields || {};
        for (const k of Object.keys(fields)) {
          obj[k] = parseFirestoreValue(fields[k]);
        }
        documents.push(obj);
      }
    }
  }

  return documents;
}

async function main() {
  console.log("=== AL HADEED TRADERS - FORENSIC DATA RECONCILIATION ===");
  const serviceAccount = JSON.parse(fs.readFileSync(SERVICE_ACCOUNT_PATH, 'utf8'));
  const accessToken = await getAccessToken(serviceAccount);

  const report = {
    summary: {
      totalCollectionsChecked: 0,
      collectionsMatched: 0,
      totalMongoDocs: 0,
      totalFirestoreDocs: 0,
      totalDocIdMatches: 0,
      totalDocIdMismatches: 0,
      fieldMismatchesCount: 0
    },
    collections: [],
    customerLedgerChecks: [],
    vendorLedgerChecks: [],
    inventoryChecks: []
  };

  for (const { mongoName, firestoreName } of COLLECTION_MAPPINGS) {
    const mongoFilePath = path.join(BACKUP_DIR, `${mongoName}.json`);
    let mongoDocs = [];
    if (fs.existsSync(mongoFilePath)) {
      mongoDocs = JSON.parse(fs.readFileSync(mongoFilePath, 'utf8'));
    }

    const firestoreDocs = await fetchFirestoreCollection(accessToken, firestoreName);

    report.summary.totalCollectionsChecked++;
    report.summary.totalMongoDocs += mongoDocs.length;
    report.summary.totalFirestoreDocs += firestoreDocs.length;

    const firestoreMap = new Map(firestoreDocs.map(d => [d._id, d]));
    
    let idMatches = 0;
    let idMismatches = 0;
    let fieldDiscrepancies = [];

    for (const mDoc of mongoDocs) {
      const docId = mDoc._id ? (typeof mDoc._id === 'object' ? (mDoc._id.$oid || String(mDoc._id)) : String(mDoc._id)) : null;
      if (!docId) continue;

      const fDoc = firestoreMap.get(docId);
      if (!fDoc) {
        idMismatches++;
        fieldDiscrepancies.push({ docId, issue: "Missing in Firestore" });
        continue;
      }

      idMatches++;

      for (const key of Object.keys(mDoc)) {
        if (key === '_id' || key === '__v' || key === '$oid') continue;
        const mVal = mDoc[key];
        const fVal = fDoc[key];

        let normMVal = mVal;
        if (mVal && typeof mVal === 'object' && mVal.$date) normMVal = mVal.$date;
        if (mVal && typeof mVal === 'object' && mVal.$oid) normMVal = mVal.$oid;
        if (mVal && typeof mVal === 'object' && mVal.$numberDecimal) normMVal = parseFloat(mVal.$numberDecimal);

        if (typeof normMVal === 'number' && typeof fVal === 'number') {
          if (Math.abs(normMVal - fVal) > 0.00001) {
            fieldDiscrepancies.push({ docId, key, mVal: normMVal, fVal, issue: "Numeric discrepancy" });
          }
        }
      }
    }

    const isMatch = mongoDocs.length === firestoreDocs.length && idMismatches === 0 && fieldDiscrepancies.length === 0;
    if (isMatch) report.summary.collectionsMatched++;
    report.summary.totalDocIdMatches += idMatches;
    report.summary.totalDocIdMismatches += idMismatches;
    report.summary.fieldMismatchesCount += fieldDiscrepancies.length;

    report.collections.push({
      mongoName,
      firestoreName,
      mongoCount: mongoDocs.length,
      firestoreCount: firestoreDocs.length,
      idMatches,
      idMismatches,
      fieldDiscrepancyCount: fieldDiscrepancies.length,
      status: isMatch ? "PASS" : "FAIL"
    });
  }

  function getNum(val) {
    if (val === null || val === undefined) return 0;
    if (typeof val === 'number') return val;
    if (typeof val === 'string') return parseFloat(val) || 0;
    if (typeof val === 'object') {
      if (val.$numberDouble !== undefined) return parseFloat(val.$numberDouble);
      if (val.$numberInt !== undefined) return parseInt(val.$numberInt, 10);
      if (val.$numberDecimal !== undefined) return parseFloat(val.$numberDecimal);
      if (val.$numberLong !== undefined) return parseInt(val.$numberLong, 10);
    }
    return 0;
  }

  // --- FORENSIC CUSTOMER LEDGER CHECKS ---
  const partiesMongo = JSON.parse(fs.readFileSync(path.join(BACKUP_DIR, 'parties.json'), 'utf8'));
  const invoicesMongo = JSON.parse(fs.readFileSync(path.join(BACKUP_DIR, 'invoices.json'), 'utf8'));
  const cashReceiptsMongo = JSON.parse(fs.readFileSync(path.join(BACKUP_DIR, 'cashreceipts.json'), 'utf8'));
  const bankReceiptsMongo = JSON.parse(fs.readFileSync(path.join(BACKUP_DIR, 'bankreceipts.json'), 'utf8'));

  const firestoreParties = await fetchFirestoreCollection(accessToken, "parties");
  const firestoreInvoices = await fetchFirestoreCollection(accessToken, "invoices");
  const firestoreCashReceipts = await fetchFirestoreCollection(accessToken, "cash_receipts");
  const firestoreBankReceipts = await fetchFirestoreCollection(accessToken, "bank_receipts");

  const customersMongo = partiesMongo.filter(p => p.type === 'Customer' || p.partyType === 'Customer').slice(0, 5);

  for (const cust of customersMongo) {
    const custId = cust._id?.$oid || String(cust._id);
    const custName = cust.name || cust.companyName;

    const mongoInvoices = invoicesMongo.filter(i => (i.partyId?.$oid || String(i.partyId)) === custId && i.status !== 'cancelled' && i.status !== 'Cancelled');
    const mongoCashRecv = cashReceiptsMongo.filter(r => (r.partyId?.$oid || String(r.partyId)) === custId && r.status !== 'Cancelled');
    const mongoBankRecv = bankReceiptsMongo.filter(r => ((r.party?.$oid || String(r.party)) === custId || (r.partyId?.$oid || String(r.partyId)) === custId) && r.status !== 'Cancelled');

    const totalSalesMongo = mongoInvoices.filter(i => ['sale', 'non_tax_sale', 'pos', 'challan'].includes(i.type)).reduce((s, i) => s + getNum(i.totalAmount), 0);
    const totalReturnsMongo = mongoInvoices.filter(i => ['sale_return', 'non_tax_sale_return'].includes(i.type)).reduce((s, i) => s + getNum(i.totalAmount), 0);
    const totalRecvMongo = mongoCashRecv.reduce((s, r) => s + getNum(r.amount), 0) + mongoBankRecv.reduce((s, r) => s + getNum(r.amount), 0);
    const openingBalMongo = getNum(cust.openingBalance);
    const calculatedBalMongo = openingBalMongo + totalSalesMongo - totalReturnsMongo - totalRecvMongo;

    const fsParty = firestoreParties.find(p => p._id === custId);
    const fsInvoices = firestoreInvoices.filter(i => String(i.partyId) === custId && i.status !== 'cancelled' && i.status !== 'Cancelled');
    const fsCashRecv = firestoreCashReceipts.filter(r => String(r.partyId) === custId && r.status !== 'Cancelled');
    const fsBankRecv = firestoreBankReceipts.filter(r => (String(r.party) === custId || String(r.partyId) === custId) && r.status !== 'Cancelled');

    const totalSalesFs = fsInvoices.filter(i => ['sale', 'non_tax_sale', 'pos', 'challan'].includes(i.type)).reduce((s, i) => s + getNum(i.totalAmount), 0);
    const totalReturnsFs = fsInvoices.filter(i => ['sale_return', 'non_tax_sale_return'].includes(i.type)).reduce((s, i) => s + getNum(i.totalAmount), 0);
    const totalRecvFs = fsCashRecv.reduce((s, r) => s + getNum(r.amount), 0) + fsBankRecv.reduce((s, r) => s + getNum(r.amount), 0);
    const openingBalFs = getNum(fsParty?.openingBalance);
    const calculatedBalFs = openingBalFs + totalSalesFs - totalReturnsFs - totalRecvFs;

    report.customerLedgerChecks.push({
      custId,
      custName,
      mongo: { sales: totalSalesMongo, returns: totalReturnsMongo, receipts: totalRecvMongo, calcBalance: calculatedBalMongo },
      firestore: { sales: totalSalesFs, returns: totalReturnsFs, receipts: totalRecvFs, calcBalance: calculatedBalFs, storedBalance: getNum(fsParty?.balance) },
      status: (Math.abs(calculatedBalMongo - calculatedBalFs) < 0.01) ? "PASS" : "FAIL"
    });
  }

  // --- FORENSIC VENDOR LEDGER CHECKS ---
  const vendorsMongo = partiesMongo.filter(p => p.type === 'Vendor' || p.partyType === 'Vendor').slice(0, 5);
  const cashPaymentsMongo = JSON.parse(fs.readFileSync(path.join(BACKUP_DIR, 'cashpayments.json'), 'utf8'));
  const bankPaymentsMongo = JSON.parse(fs.readFileSync(path.join(BACKUP_DIR, 'bankpayments.json'), 'utf8'));

  const firestoreCashPayments = await fetchFirestoreCollection(accessToken, "cash_payments");
  const firestoreBankPayments = await fetchFirestoreCollection(accessToken, "bank_payments");

  for (const vend of vendorsMongo) {
    const vendId = vend._id?.$oid || String(vend._id);
    const vendName = vend.name || vend.companyName;

    const mongoInvoices = invoicesMongo.filter(i => (i.partyId?.$oid || String(i.partyId)) === vendId && i.status !== 'cancelled' && i.status !== 'Cancelled');
    const mongoCashPay = cashPaymentsMongo.filter(p => ((p.partyId?.$oid || String(p.partyId)) === vendId || (p.vendor?.$oid || String(p.vendor)) === vendId) && p.status !== 'Cancelled');
    const mongoBankPay = bankPaymentsMongo.filter(p => ((p.vendor?.$oid || String(p.vendor)) === vendId || (p.partyId?.$oid || String(p.partyId)) === vendId) && p.status !== 'Cancelled');

    const totalPurchasesMongo = mongoInvoices.filter(i => ['purchase', 'non_tax_purchase', 'import_purchase'].includes(i.type)).reduce((s, i) => s + getNum(i.totalAmount), 0);
    const totalReturnsMongo = mongoInvoices.filter(i => ['purchase_return', 'non_tax_purchase_return'].includes(i.type)).reduce((s, i) => s + getNum(i.totalAmount), 0);
    const totalPaidMongo = mongoCashPay.reduce((s, p) => s + getNum(p.amount), 0) + mongoBankPay.reduce((s, p) => s + getNum(p.amount), 0);
    const openingBalMongo = getNum(vend.openingBalance);
    const calculatedBalMongo = openingBalMongo + totalPurchasesMongo - totalReturnsMongo - totalPaidMongo;

    const fsParty = firestoreParties.find(p => p._id === vendId);
    const fsInvoices = firestoreInvoices.filter(i => String(i.partyId) === vendId && i.status !== 'cancelled' && i.status !== 'Cancelled');
    const fsCashPay = firestoreCashPayments.filter(p => (String(p.partyId) === vendId || String(p.vendor) === vendId) && p.status !== 'Cancelled');
    const fsBankPay = firestoreBankPayments.filter(p => (String(p.vendor) === vendId || String(p.partyId) === vendId) && p.status !== 'Cancelled');

    const totalPurchasesFs = fsInvoices.filter(i => ['purchase', 'non_tax_purchase', 'import_purchase'].includes(i.type)).reduce((s, i) => s + getNum(i.totalAmount), 0);
    const totalReturnsFs = fsInvoices.filter(i => ['purchase_return', 'non_tax_purchase_return'].includes(i.type)).reduce((s, i) => s + getNum(i.totalAmount), 0);
    const totalPaidFs = fsCashPay.reduce((s, p) => s + getNum(p.amount), 0) + fsBankPay.reduce((s, p) => s + getNum(p.amount), 0);
    const openingBalFs = getNum(fsParty?.openingBalance);
    const calculatedBalFs = openingBalFs + totalPurchasesFs - totalReturnsFs - totalPaidFs;

    report.vendorLedgerChecks.push({
      vendId,
      vendName,
      mongo: { purchases: totalPurchasesMongo, returns: totalReturnsMongo, payments: totalPaidMongo, calcBalance: calculatedBalMongo },
      firestore: { purchases: totalPurchasesFs, returns: totalReturnsFs, payments: totalPaidFs, calcBalance: calculatedBalFs, storedBalance: getNum(fsParty?.balance) },
      status: (Math.abs(calculatedBalMongo - calculatedBalFs) < 0.01) ? "PASS" : "FAIL"
    });
  }

  // --- FORENSIC INVENTORY CHECKS ---
  const itemsMongo = JSON.parse(fs.readFileSync(path.join(BACKUP_DIR, 'items.json'), 'utf8')).slice(0, 5);
  const firestoreItems = await fetchFirestoreCollection(accessToken, "items");

  for (const item of itemsMongo) {
    const itemId = item._id?.$oid || String(item._id);
    const itemName = item.name;

    const fsItem = firestoreItems.find(i => i._id === itemId);
    const mongoStock = getNum(item.stockQtyCartons || item.stockQty);
    const fsStock = getNum(fsItem?.stockQtyCartons || fsItem?.stockQty);

    report.inventoryChecks.push({
      itemId,
      itemName,
      unit: item.unit || "Ctn",
      mongoStock,
      firestoreStock: fsStock,
      status: (mongoStock === fsStock) ? "PASS" : "FAIL"
    });
  }

  fs.writeFileSync('d:/Alhadid traders/oilshop/scripts/migration/forensic_reconciliation_report.json', JSON.stringify(report, null, 2));
  console.log("\n=== RECONCILIATION COMPLETE ===");
  console.log(`Collections Checked: ${report.summary.totalCollectionsChecked}`);
  console.log(`Collections Matched: ${report.summary.collectionsMatched} / ${report.summary.totalCollectionsChecked}`);
  console.log(`Total Mongo Docs: ${report.summary.totalMongoDocs}`);
  console.log(`Total Firestore Docs: ${report.summary.totalFirestoreDocs}`);
  console.log(`Doc ID Matches: ${report.summary.totalDocIdMatches}`);
  console.log(`Doc ID Mismatches: ${report.summary.totalDocIdMismatches}`);
  console.log(`Field Mismatches: ${report.summary.fieldMismatchesCount}`);
}

main().catch(err => {
  console.error("Forensic Reconciliation Failed:", err);
  process.exit(1);
});
