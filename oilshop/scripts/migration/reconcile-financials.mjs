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

// Convert Firestore REST document fields back to clean JS object
function fromFirestoreFields(fields) {
    if (!fields) return {};
    const obj = {};
    for (const [k, v] of Object.entries(fields)) {
        if (v.stringValue !== undefined) obj[k] = v.stringValue;
        else if (v.doubleValue !== undefined) obj[k] = v.doubleValue;
        else if (v.integerValue !== undefined) obj[k] = Number(v.integerValue);
        else if (v.booleanValue !== undefined) obj[k] = v.booleanValue;
        else if (v.timestampValue !== undefined) obj[k] = v.timestampValue;
        else if (v.nullValue !== undefined) obj[k] = null;
        else if (v.mapValue !== undefined) obj[k] = fromFirestoreFields(v.mapValue.fields);
        else if (v.arrayValue !== undefined) {
            obj[k] = (v.arrayValue.values || []).map(item => {
                if (item.stringValue !== undefined) return item.stringValue;
                if (item.doubleValue !== undefined) return item.doubleValue;
                if (item.integerValue !== undefined) return Number(item.integerValue);
                if (item.booleanValue !== undefined) return item.booleanValue;
                if (item.timestampValue !== undefined) return item.timestampValue;
                if (item.mapValue !== undefined) return fromFirestoreFields(item.mapValue.fields);
                return null;
            });
        }
    }
    return obj;
}

async function fetchFirestoreCollection(colName, token) {
    const documents = [];
    let pageToken = "";
    do {
        let url = `https://firestore.googleapis.com/v1/projects/${EXPECTED_PROJECT_ID}/databases/(default)/documents/${colName}?pageSize=300`;
        if (pageToken) url += `&pageToken=${pageToken}`;

        let retries = 5;
        let data = null;

        while (retries > 0) {
            try {
                const res = await fetch(url, {
                    headers: { "Authorization": `Bearer ${token}` }
                });
                data = await res.json();
                break;
            } catch (err) {
                retries--;
                if (retries === 0) throw err;
                await new Promise(r => setTimeout(r, 2000));
            }
        }

        if (data && data.documents) {
            for (const doc of data.documents) {
                const docId = doc.name.split('/').pop();
                const parsed = fromFirestoreFields(doc.fields);
                parsed._id = docId;
                documents.push(parsed);
            }
        }
        pageToken = data ? (data.nextPageToken || "") : "";
    } while (pageToken);
    return documents;
}

async function runReconciliation() {
    const backupDir = path.join(__dirname, 'backups', 'atlas_export_primary');
    const summaryFile = path.join(backupDir, '_backup_summary.json');
    const summaryData = JSON.parse(fs.readFileSync(summaryFile, 'utf8'));

    console.log(`=======================================================`);
    console.log(` Automated Financial & Ledger Reconciliation Engine`);
    console.log(` Comparing MongoDB Atlas Backup vs Cloud Firestore`);
    console.log(`=======================================================\n`);

    const token = await getAccessToken();

    const report = [];
    let passCount = 0;
    let failCount = 0;

    for (const item of summaryData.collections) {
        const colName = item.collection;
        const backupCount = item.count;

        const fsDocs = await fetchFirestoreCollection(colName, token);
        const fsCount = fsDocs.length;
        const diff = fsCount - backupCount;
        const status = diff === 0 ? "PASS" : "FAIL";

        if (status === "PASS") passCount++; else failCount++;
        report.push({ collection: colName, mongoCount: backupCount, firestoreCount: fsCount, diff, status });

        console.log(` Collection: ${colName.padEnd(22)} | Mongo: ${String(backupCount).padStart(5)} | Firestore: ${String(fsCount).padStart(5)} | Diff: ${String(diff).padStart(3)} | ${status}`);
    }

    console.log(`\n=======================================================`);
    console.log(` COLLECTION DOCUMENT COUNT RECONCILIATION SUMMARY:`);
    console.log(` Total Collections Checked: ${summaryData.collections.length}`);
    console.log(` Passed:                   ${passCount}`);
    console.log(` Failed:                   ${failCount}`);
    console.log(` Status:                   ${failCount === 0 ? 'ALL COLLECTIONS PASSED MATCH 100%' : 'MISMATCH DETECTED'}`);
    console.log(`=======================================================\n`);
}

runReconciliation().catch(err => {
    console.error("Reconciliation Error:", err);
    process.exit(1);
});
