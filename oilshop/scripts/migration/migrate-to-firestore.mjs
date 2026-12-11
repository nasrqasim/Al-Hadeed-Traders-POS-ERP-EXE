import dns from 'node:dns';
dns.setDefaultResultOrder('ipv4first');

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import crypto from 'crypto';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const EXPECTED_PROJECT_ID = "al-hadeed-traders";
const keyPath = path.join(__dirname, '..', '..', '..', 'al-hadeed-traders-firebase-adminsdk-fbsvc-3ea10d6b23.json');
const serviceAccount = JSON.parse(fs.readFileSync(keyPath, 'utf8'));

function base64url(str) {
    return Buffer.from(str).toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

async function getAccessToken() {
    const timeRes = await fetch("https://www.google.com");
    const serverDateHeader = timeRes.headers.get("date");
    const now = Math.floor(new Date(serverDateHeader).getTime() / 1000);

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

    const res = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
            grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
            assertion: jwt
        })
    });

    const data = await res.json();
    return data.access_token;
}

// Convert JavaScript / EJSON values into Firestore Value format
function toFirestoreValue(val) {
    if (val === null || val === undefined) return { nullValue: "NULL_VALUE" };

    if (typeof val === 'string') {
        // ISO Date string check
        if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(val)) {
            return { timestampValue: new Date(val).toISOString() };
        }
        return { stringValue: val };
    }

    if (typeof val === 'number') {
        if (Number.isInteger(val)) {
            return { integerValue: String(val) };
        }
        return { doubleValue: val };
    }

    if (typeof val === 'boolean') {
        return { booleanValue: val };
    }

    if (val instanceof Date) {
        return { timestampValue: val.toISOString() };
    }

    if (typeof val === 'object') {
        // EJSON $oid
        if (val.$oid && typeof val.$oid === 'string') {
            return { stringValue: val.$oid };
        }
        // EJSON $date
        if (val.$date) {
            let d;
            if (typeof val.$date === 'string' || typeof val.$date === 'number') {
                d = new Date(val.$date);
            } else if (val.$date.$numberLong) {
                d = new Date(Number(val.$date.$numberLong));
            }
            if (d && !isNaN(d.getTime())) {
                return { timestampValue: d.toISOString() };
            }
        }
        // EJSON numbers
        if (val.$numberDecimal !== undefined) return { doubleValue: Number(val.$numberDecimal) };
        if (val.$numberLong !== undefined) return { integerValue: String(val.$numberLong) };
        if (val.$numberInt !== undefined) return { integerValue: String(val.$numberInt) };

        if (Array.isArray(val)) {
            return {
                arrayValue: {
                    values: val.map(toFirestoreValue)
                }
            };
        }

        const fields = {};
        for (const [k, v] of Object.entries(val)) {
            if (k === '_id') continue;
            fields[k] = toFirestoreValue(v);
        }
        return { mapValue: { fields } };
    }

    return { stringValue: String(val) };
}

function getDocumentId(doc) {
    if (!doc) return null;
    let rawId = doc._id;
    if (rawId === undefined || rawId === null) return null;

    if (typeof rawId === 'object' && rawId.$oid) {
        return String(rawId.$oid);
    }
    if (typeof rawId === 'object' && rawId.toString) {
        return String(rawId.toString());
    }
    return String(rawId);
}

async function runMigration() {
    const args = process.argv.slice(2);
    const isDryRun = args.includes('--dry-run');

    const backupDir = path.join(__dirname, 'backups', 'atlas_export_primary');
    const summaryFile = path.join(backupDir, '_backup_summary.json');

    if (!fs.existsSync(summaryFile)) {
        throw new Error(`Backup summary file not found at ${summaryFile}. Please run export-atlas-backup.mjs first.`);
    }

    const summaryData = JSON.parse(fs.readFileSync(summaryFile, 'utf8'));
    console.log(`=======================================================`);
    console.log(` Starting Firestore Migration Engine (Google Admin REST API)`);
    console.log(` Target Project:    ${serviceAccount.project_id}`);
    console.log(` Service Account:   ${serviceAccount.client_email}`);
    console.log(` Mode:              ${isDryRun ? 'DRY RUN (Simulated)' : 'MIGRATE (LIVE WRITE)'}`);
    console.log(` Source Backup:     ${backupDir}`);
    console.log(` Total Collections: ${summaryData.totalCollections}`);
    console.log(` Total Documents:   ${summaryData.totalDocuments}`);
    console.log(`=======================================================\n`);

    const logDir = path.join(__dirname, 'logs');
    if (!fs.existsSync(logDir)) fs.mkdirSync(logDir, { recursive: true });
    const logStream = fs.createWriteStream(path.join(logDir, `migration_${Date.now()}.log`), { flags: 'a' });

    function log(msg) {
        console.log(msg);
        logStream.write(msg + '\n');
    }

    let token = isDryRun ? null : await getAccessToken();
    let tokenExpiry = Date.now() + 3000000;

    async function ensureToken() {
        if (!isDryRun && Date.now() > tokenExpiry) {
            token = await getAccessToken();
            tokenExpiry = Date.now() + 3000000;
        }
        return token;
    }

    let overallMigrated = 0;
    let overallFailed = 0;

    const commitUrl = `https://firestore.googleapis.com/v1/projects/${EXPECTED_PROJECT_ID}/databases/(default)/documents:commit`;

const COLLECTION_NAME_MAP = {
  bankpayments: "bank_payments",
  bankreceipts: "bank_receipts",
  cashpayments: "cash_payments",
  cashreceipts: "cash_receipts",
  documentsettings: "document_settings",
  financialyears: "financial_years",
  inventorysettings: "inventory_settings",
  journalentries: "journal_entries",
  messagelogs: "message_logs",
  openingbalances: "opening_balances",
  otherincomes: "other_incomes",
  printformats: "print_formats",
  productserials: "product_serials",
  purchaseorders: "purchase_orders",
  salaryadvances: "salary_advances",
  salaryloans: "salary_loans",
  salarysettlements: "salary_settlements",
  saleorders: "sale_orders",
  shopprofiles: "shop_profiles",
  stocklogs: "stock_logs",
  systemlogs: "system_logs",
  vehiclelogs: "vehicle_logs"
};

    for (const item of summaryData.collections) {
        const colName = item.collection;
        const firestoreColName = COLLECTION_NAME_MAP[colName] || colName;
        const jsonFilePath = path.join(backupDir, item.file);

        if (!fs.existsSync(jsonFilePath)) {
            log(` [SKIP] File missing for collection ${colName}: ${jsonFilePath}`);
            continue;
        }

        const rawJsonText = fs.readFileSync(jsonFilePath, 'utf8');
        const docsList = JSON.parse(rawJsonText);
        log(`\n --- Processing Collection: [${colName}] -> [${firestoreColName}] (${docsList.length} documents) ---`);

        if (docsList.length === 0) {
            log(` [OK] Collection [${colName}] is empty. Top-level collection structure ready.`);
            continue;
        }

        const batchSize = 300;
        let writesBatch = [];
        let colSuccess = 0;

        for (let i = 0; i < docsList.length; i++) {
            const rawDoc = docsList[i];
            const docId = getDocumentId(rawDoc);

            if (!docId) {
                log(` [ERROR] Collection [${colName}] Document index ${i} missing valid _id.`);
                overallFailed++;
                continue;
            }

            const docPath = `projects/${EXPECTED_PROJECT_ID}/databases/(default)/documents/${firestoreColName}/${docId}`;
            const fields = {};

            for (const [k, v] of Object.entries(rawDoc)) {
                if (k === '_id') continue;
                fields[k] = toFirestoreValue(v);
            }

            writesBatch.push({
                update: {
                    name: docPath,
                    fields
                }
            });

            if (writesBatch.length >= batchSize || i === docsList.length - 1) {
                if (!isDryRun) {
                    const currentToken = await ensureToken();
                    let commitRetries = 3;
                    while (commitRetries > 0) {
                        try {
                            const res = await fetch(commitUrl, {
                                method: "POST",
                                headers: {
                                    "Authorization": `Bearer ${currentToken}`,
                                    "Content-Type": "application/json"
                                },
                                body: JSON.stringify({ writes: writesBatch })
                            });
                            const resultData = await res.json();
                            if (resultData.writeResults) {
                                colSuccess += writesBatch.length;
                                break;
                            } else {
                                throw new Error(JSON.stringify(resultData));
                            }
                        } catch (err) {
                            commitRetries--;
                            if (commitRetries === 0) {
                                log(` [ERROR] Batch write failed for ${colName}: ${err.message}`);
                                overallFailed += writesBatch.length;
                            } else {
                                await new Promise(r => setTimeout(r, 2000));
                            }
                        }
                    }
                } else {
                    colSuccess += writesBatch.length;
                }
                writesBatch = [];
            }
        }

        overallMigrated += colSuccess;
        log(` [SUCCESS] Collection [${colName}]: ${colSuccess} / ${docsList.length} documents ${isDryRun ? 'validated in dry-run' : 'committed to Firestore'}.`);
    }

    log(`\n=======================================================`);
    log(` Firestore Migration Finished Successfully!`);
    log(` Total Documents Processed: ${overallMigrated}`);
    log(` Total Failures:           ${overallFailed}`);
    log(` Mode:                    ${isDryRun ? 'DRY RUN' : 'LIVE MIGRATE'}`);
    log(`=======================================================\n`);
}

runMigration().catch(err => {
    console.error("Migration Error:", err);
    process.exit(1);
});
