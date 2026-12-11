import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import crypto from 'crypto';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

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

async function testCommitWrite() {
    const token = await getAccessToken();
    console.log("Token obtained. Testing Firestore Admin Commit API...");

    const url = "https://firestore.googleapis.com/v1/projects/al-hadeed-traders/databases/(default)/documents:commit";
    const body = {
        writes: [
            {
                update: {
                    name: "projects/al-hadeed-traders/databases/(default)/documents/_systemlogs/admin_test",
                    fields: {
                        test: { booleanValue: true },
                        timestamp: { stringValue: new Date().toISOString() }
                    }
                }
            }
        ]
    };

    const res = await fetch(url, {
        method: "POST",
        headers: {
            "Authorization": `Bearer ${token}`,
            "Content-Type": "application/json"
        },
        body: JSON.stringify(body)
    });

    const responseData = await res.json();
    console.log("Firestore Commit Response:", JSON.stringify(responseData, null, 2));

    if (responseData.writeResults) {
        console.log("✅ LIVE FIRESTORE ADMIN WRITE SUCCESSFUL!");
        // Delete test doc
        await fetch(url, {
            method: "POST",
            headers: { "Authorization": `Bearer ${token}`, "Content-Type": "application/json" },
            body: JSON.stringify({
                writes: [{ delete: "projects/al-hadeed-traders/databases/(default)/documents/_systemlogs/admin_test" }]
            })
        });
        console.log("✅ CLEANUP SUCCESSFUL!");
    } else {
        console.error("❌ COMMIT FAILED:", responseData);
    }
}

testCommitWrite().catch(console.error);
