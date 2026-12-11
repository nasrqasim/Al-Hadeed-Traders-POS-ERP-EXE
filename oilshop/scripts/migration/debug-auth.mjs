import dns from 'node:dns';
dns.setDefaultResultOrder('ipv4first');

import fs from 'fs';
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

function parseFirestoreValue(val) {
    if (!val) return null;
    if (val.stringValue !== undefined) return val.stringValue;
    if (val.integerValue !== undefined) return parseInt(val.integerValue, 10);
    if (val.doubleValue !== undefined) return parseFloat(val.doubleValue);
    if (val.booleanValue !== undefined) return val.booleanValue;
    if (val.timestampValue !== undefined) return val.timestampValue;
    if (val.nullValue !== undefined) return null;
    if (val.mapValue !== undefined) {
        const obj = {};
        for (const [k, v] of Object.entries(val.mapValue.fields || {})) {
            obj[k] = parseFirestoreValue(v);
        }
        return obj;
    }
    return val;
}

async function debugAuth() {
    const token = await getAccessToken();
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

    const users = [];
    for (const item of results) {
        if (!item.document) continue;
        const docId = item.document.name.split('/').pop();
        const rawFields = item.document.fields || {};
        const parsed = { _id: docId, id: docId };
        for (const [k, v] of Object.entries(rawFields)) {
            parsed[k] = parseFirestoreValue(v);
        }
        users.push(parsed);
    }

    console.log("=== FIRESTORE USERS DEBUG ===");
    console.log(JSON.stringify(users, null, 2));

    const testPassword = "Najeeb@ErpAdmin";
    const testUsername = "superadmin";

    console.log(`\nTesting login for username="${testUsername}", password="${testPassword}":`);
    const foundUser = users.find(u => u.username === testUsername || u.email === testUsername || u.name === testUsername);
    if (!foundUser) {
        console.log("-> USER NOT FOUND IN FIRESTORE!");
    } else {
        console.log("-> User found:", foundUser);
        const match = bcrypt.compareSync(testPassword, foundUser.password);
        console.log("-> Password match result:", match);
    }
}

debugAuth().catch(console.error);
