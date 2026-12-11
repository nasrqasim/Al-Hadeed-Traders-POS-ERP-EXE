import admin from 'firebase-admin';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const EXPECTED_PROJECT_ID = "al-hadeed-traders";

function findKeyFile() {
    const candidateDirs = [
        path.join(__dirname, '..', '..'), // oilshop
        path.join(__dirname, '..', '..', '..') // d:\Alhadid traders
    ];

    for (const dir of candidateDirs) {
        if (!fs.existsSync(dir)) continue;
        const files = fs.readdirSync(dir);
        for (const file of files) {
            if (file.endsWith('.json') && (file.includes('firebase-admin') || file.includes('firebase-service-account') || file.includes('al-hadeed-traders'))) {
                return path.join(dir, file);
            }
        }
    }
    return null;
}

async function testAdminCredential() {
    const keyPath = findKeyFile();

    console.log(`=======================================================`);
    console.log(` Firebase Admin Credential & Connection Test`);
    console.log(` Key File Path: ${keyPath || 'NOT FOUND'}`);
    console.log(`=======================================================\n`);

    if (!keyPath || !fs.existsSync(keyPath)) {
        console.error(`❌ ERROR: Service account JSON key file not found.`);
        process.exit(1);
    }

    const keyData = JSON.parse(fs.readFileSync(keyPath, 'utf8'));

    if (keyData.project_id !== EXPECTED_PROJECT_ID) {
        console.error(`❌ ERROR: Service account project_id mismatch! Found: "${keyData.project_id}", Expected: "${EXPECTED_PROJECT_ID}"`);
        process.exit(1);
    }

    console.log(` [PASS] Service Account Project ID verified: "${keyData.project_id}"`);
    console.log(` [PASS] Client Email: "${keyData.client_email}"`);

    if (!admin.apps.length) {
        admin.initializeApp({
            credential: admin.credential.cert(keyData),
            projectId: EXPECTED_PROJECT_ID
        });
    }

    const db = admin.firestore();

    console.log(` Testing read connection to Cloud Firestore (default)...`);
    const collectionsSnap = await db.listCollections();
    console.log(` [PASS] Successfully connected to Cloud Firestore!`);
    console.log(` Existing Firestore Top-Level Collections: ${collectionsSnap.length}`);
    collectionsSnap.forEach(col => console.log(`   - ${col.id}`));

    console.log(`\n=======================================================`);
    console.log(` SUCCESS: Firebase Admin SDK Initialized & Verified!`);
    console.log(`=======================================================\n`);
}

testAdminCredential().catch(err => {
    console.error("❌ Admin Test Failed:", err);
    process.exit(1);
});
