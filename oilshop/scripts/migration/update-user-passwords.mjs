import dns from 'node:dns';
dns.setDefaultResultOrder('ipv4first');

import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import https from 'https';

https.globalAgent = new https.Agent({ family: 4, keepAlive: true });

const EXPECTED_PROJECT_ID = "al-hadeed-traders";
const keyPath = "d:/Alhadid traders/al-hadeed-traders-firebase-adminsdk-fbsvc-3ea10d6b23.json";
const serviceAccount = JSON.parse(fs.readFileSync(keyPath, 'utf8'));

function base64url(str) {
    return Buffer.from(str).toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

async function getAccessToken() {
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

async function updateUserPasswords() {
    const token = await getAccessToken();
    const hash = bcrypt.hashSync("Najeeb@ErpAdmin", 10);
    console.log("Generated password hash for Najeeb@ErpAdmin:", hash);

    // Fetch existing users from Firestore
    const runQueryUrl = `https://firestore.googleapis.com/v1/projects/${EXPECTED_PROJECT_ID}/databases/(default)/documents:runQuery`;
    const res = await fetch(runQueryUrl, {
        method: 'POST',
        headers: {
            'Authorization': `Bearer ${token}`,
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({
            structuredQuery: {
                from: [{ collectionId: 'users' }],
                limit: 100
            }
        })
    });
    const results = await res.json();

    for (const item of results) {
        if (!item.document) continue;
        const docName = item.document.name;
        const docId = docName.split('/').pop();
        const fields = item.document.fields || {};

        const username = fields.username?.stringValue || fields.email?.stringValue || fields.name?.stringValue;
        console.log(`User found in Firestore: docId=${docId}, username=${username}, role=${fields.role?.stringValue}`);

        // Update password hash for superadmin and admin accounts to Najeeb@ErpAdmin
        const updateUrl = `https://firestore.googleapis.com/v1/${docName}?updateMask.fieldPaths=password&updateMask.fieldPaths=isActive&updateMask.fieldPaths=username`;
        const patchPayload = {
            fields: {
                ...fields,
                password: { stringValue: hash },
                isActive: { booleanValue: true },
                username: { stringValue: username }
            }
        };

        const updateRes = await fetch(updateUrl, {
            method: 'PATCH',
            headers: {
                'Authorization': `Bearer ${token}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(patchPayload)
        });
        const updateData = await updateRes.json();
        console.log(`Updated user ${username} password to Najeeb@ErpAdmin. Result:`, updateData.name ? "SUCCESS" : updateData);
    }
}

updateUserPasswords().catch(console.error);
