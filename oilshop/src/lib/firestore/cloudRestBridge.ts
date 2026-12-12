import crypto from "crypto";
import https from "https";
import fs from "fs";

interface ServiceAccountCreds {
  projectId: string;
  clientEmail: string;
  privateKey: string;
}

let cachedCreds: ServiceAccountCreds | null | undefined = undefined;
let cachedClockSkewSec = 0;
let lastSkewCheckAt = 0;
let cachedAccessToken = "";
let cachedTokenExpiryMs = 0;
let inFlightTokenPromise: Promise<{ token: string; projectId: string }> | null = null;

function loadRuntimeCredentials(): ServiceAccountCreds | null {
  if (typeof window !== "undefined") return null;
  if (process.env.ALHADID_OFFLINE_ONLY === "1") return null;
  if (cachedCreds !== undefined) return cachedCreds;

  const saPath = process.env.FIREBASE_SERVICE_ACCOUNT_PATH?.trim();
  if (saPath && fs.existsSync(saPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(saPath, "utf8"));
      if (parsed?.client_email && parsed?.private_key) {
        cachedCreds = {
          projectId: String(parsed.project_id || process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || "al-hadeed-traders"),
          clientEmail: String(parsed.client_email),
          privateKey: String(parsed.private_key).replace(/\\n/g, "\n"),
        };
        return cachedCreds;
      }
    } catch {
      // ignore malformed external JSON
    }
  }

  const envEmail = process.env.FIREBASE_CLIENT_EMAIL?.trim();
  const envKey = process.env.FIREBASE_PRIVATE_KEY?.trim();
  if (envEmail && envKey) {
    cachedCreds = {
      projectId: String(process.env.FIREBASE_PROJECT_ID || process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || "al-hadeed-traders"),
      clientEmail: envEmail,
      privateKey: envKey.replace(/\\n/g, "\n"),
    };
    return cachedCreds;
  }

  cachedCreds = null;
  return null;
}

const gBridgeState = globalThis as unknown as { __alhadidFirestoreQuotaUntil?: number };

export function isFirestoreQuotaCooledDown(): boolean {
  return Date.now() < (gBridgeState.__alhadidFirestoreQuotaUntil || 0);
}

export function isCloudBridgeConfigured(): boolean {
  return loadRuntimeCredentials() !== null;
}

function httpsRequestIPv4(
  urlStr: string,
  options: { method?: string; headers?: Record<string, string>; body?: string; timeoutMs?: number } = {}
): Promise<{ status: number; headers: Record<string, any>; body: string }> {
  if (urlStr.includes("firestore.googleapis.com") && isFirestoreQuotaCooledDown()) {
    return Promise.reject(new Error("Firestore quota cooldown active (429)"));
  }
  return new Promise((resolve, reject) => {
    const u = new URL(urlStr);
    const req = https.request(
      {
        hostname: u.hostname,
        port: u.port || 443,
        path: u.pathname + u.search,
        method: options.method || "GET",
        family: 4,
        headers: options.headers || {},
        timeout: options.timeoutMs || 15000,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => {
          const status = res.statusCode || 500;
          if (status === 429 && u.hostname.includes("firestore.googleapis.com")) {
            gBridgeState.__alhadidFirestoreQuotaUntil = Date.now() + 60 * 1000;
          }
          resolve({
            status,
            headers: res.headers as Record<string, any>,
            body: Buffer.concat(chunks).toString("utf8"),
          });
        });
      }
    );
    req.on("timeout", () => req.destroy(new Error(`HTTPS timeout: ${u.pathname}`)));
    req.on("error", reject);
    if (options.body) req.write(options.body);
    req.end();
  });
}

async function getAccurateUnixSeconds(): Promise<number> {
  const now = Date.now();
  if (now - lastSkewCheckAt > 10 * 60 * 1000) {
    try {
      const res = await httpsRequestIPv4("https://oauth2.googleapis.com/token", {
        method: "HEAD",
        timeoutMs: 5000,
      });
      const dateHeader = res.headers?.date;
      if (dateHeader) {
        const googleMs = Date.parse(String(dateHeader));
        if (!Number.isNaN(googleMs)) {
          cachedClockSkewSec = Math.round((googleMs - Date.now()) / 1000);
          lastSkewCheckAt = Date.now();
        }
      }
    } catch {
      // keep existing skew estimate if offline
    }
  }
  return Math.floor(Date.now() / 1000) + cachedClockSkewSec;
}

async function getOAuthAccessToken(): Promise<{ token: string; projectId: string }> {
  const creds = loadRuntimeCredentials();
  if (!creds) throw new Error("Cloud Firestore REST credentials are not configured on this runtime.");

  if (cachedAccessToken && Date.now() < cachedTokenExpiryMs - 60000) {
    return { token: cachedAccessToken, projectId: creds.projectId };
  }
  if (inFlightTokenPromise) {
    return inFlightTokenPromise;
  }

  inFlightTokenPromise = (async () => {
    const iat = await getAccurateUnixSeconds();
    const b64url = (obj: any) => Buffer.from(JSON.stringify(obj)).toString("base64url");
    const header = b64url({ alg: "RS256", typ: "JWT" });
    const payload = b64url({
      iss: creds.clientEmail,
      scope: "https://www.googleapis.com/auth/datastore",
      aud: "https://oauth2.googleapis.com/token",
      exp: iat + 3600,
      iat,
    });
    const unsigned = `${header}.${payload}`;
    const sig = crypto.createSign("RSA-SHA256").update(unsigned).sign(creds.privateKey, "base64url");
    const assertion = `${unsigned}.${sig}`;

    const body = `grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=${encodeURIComponent(assertion)}`;
    const res = await httpsRequestIPv4("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
      timeoutMs: 12000,
    });

    const parsed = JSON.parse(res.body || "{}");
    if (!parsed.access_token) {
      throw new Error(`OAuth token exchange failed (${res.status}): ${res.body}`);
    }
    cachedAccessToken = parsed.access_token;
    cachedTokenExpiryMs = Date.now() + Number(parsed.expires_in || 3500) * 1000;
    return { token: cachedAccessToken, projectId: creds.projectId };
  })();

  try {
    return await inFlightTokenPromise;
  } finally {
    inFlightTokenPromise = null;
  }
}

function toFirestoreValue(val: any): any {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === "boolean") return { booleanValue: val };
  if (typeof val === "number") {
    if (!Number.isFinite(val)) return { nullValue: null };
    return Number.isInteger(val) ? { integerValue: String(val) } : { doubleValue: val };
  }
  if (val instanceof Date) return { timestampValue: val.toISOString() };
  if (typeof val === "string") return { stringValue: val };
  if (Array.isArray(val)) return { arrayValue: { values: val.map(toFirestoreValue) } };
  if (typeof val === "object") {
    if (typeof val.toDate === "function") {
      try {
        return { timestampValue: val.toDate().toISOString() };
      } catch {
        return { nullValue: null };
      }
    }
    const fields: Record<string, any> = {};
    for (const [k, v] of Object.entries(val)) {
      if (v !== undefined) fields[k] = toFirestoreValue(v);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

function fromFirestoreValue(v: any): any {
  if (!v || typeof v !== "object") return v;
  if ("nullValue" in v) return null;
  if ("booleanValue" in v) return v.booleanValue;
  if ("integerValue" in v) return Number(v.integerValue);
  if ("doubleValue" in v) return Number(v.doubleValue);
  if ("stringValue" in v) return v.stringValue;
  if ("timestampValue" in v) return v.timestampValue;
  if ("arrayValue" in v) return (v.arrayValue?.values || []).map(fromFirestoreValue);
  if ("mapValue" in v) {
    const out: Record<string, any> = {};
    for (const [k, fv] of Object.entries(v.mapValue?.fields || {})) {
      out[k] = fromFirestoreValue(fv);
    }
    return out;
  }
  return null;
}

function docFromRest(rawDoc: any): Record<string, any> {
  const id = String(rawDoc.name || "").split("/").pop() || "";
  const out: Record<string, any> = { _id: id, id };
  for (const [k, v] of Object.entries(rawDoc.fields || {})) {
    out[k] = fromFirestoreValue(v);
  }
  return out;
}

function fieldsToRest(data: Record<string, any>): Record<string, any> {
  const fields: Record<string, any> = {};
  for (const [k, v] of Object.entries(data || {})) {
    if (k === "_id" || k === "id" || v === undefined) continue;
    fields[k] = toFirestoreValue(v);
  }
  return fields;
}

export async function restGetCollection(colName: string, limitCount = 10000): Promise<any[]> {
  const { token, projectId } = await getOAuthAccessToken();
  const baseUrl = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/${encodeURIComponent(colName)}`;
  const docs: any[] = [];
  let pageToken = "";

  while (docs.length < limitCount) {
    const pageSize = Math.min(1000, limitCount - docs.length);
    const url = `${baseUrl}?pageSize=${pageSize}${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ""}`;
    const res = await httpsRequestIPv4(url, {
      headers: { Authorization: `Bearer ${token}` },
      timeoutMs: 25000,
    });
    if (res.status === 404) break;
    if (res.status >= 400) throw new Error(`Firestore REST list failed (${res.status}): ${res.body}`);
    const json = JSON.parse(res.body || "{}");
    for (const raw of json.documents || []) {
      docs.push(docFromRest(raw));
    }
    if (!json.nextPageToken) break;
    pageToken = json.nextPageToken;
  }
  return docs;
}

export async function restQueryUpdatedSince(colName: string, sinceIso: string, maxDocs = 2000): Promise<any[]> {
  if (!sinceIso) {
    return restGetCollection(colName, maxDocs);
  }
  const { token, projectId } = await getOAuthAccessToken();
  const runQueryUrl = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents:runQuery`;
  const body = JSON.stringify({
    structuredQuery: {
      from: [{ collectionId: colName }],
      where: {
        fieldFilter: {
          field: { fieldPath: "updatedAt" },
          op: "GREATER_THAN",
          value: { stringValue: sinceIso },
        },
      },
      limit: maxDocs,
    },
  });

  const res = await httpsRequestIPv4(runQueryUrl, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body,
    timeoutMs: 20000,
  });

  if (res.status >= 400) {
    throw new Error(`Firestore REST structuredQuery failed (${res.status}): ${res.body}`);
  }
  const rows = JSON.parse(res.body || "[]");
  const docs: any[] = [];
  for (const row of rows) {
    if (row?.document) docs.push(docFromRest(row.document));
  }
  return docs;
}

export async function restGetDoc(colName: string, docId: string): Promise<any | null> {
  const { token, projectId } = await getOAuthAccessToken();
  const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/${encodeURIComponent(colName)}/${encodeURIComponent(docId)}`;
  const res = await httpsRequestIPv4(url, {
    headers: { Authorization: `Bearer ${token}` },
    timeoutMs: 12000,
  });
  if (res.status === 404) return null;
  if (res.status >= 400) throw new Error(`Firestore REST getDoc failed (${res.status}): ${res.body}`);
  return docFromRest(JSON.parse(res.body));
}

export async function restSetDoc(colName: string, docId: string, data: Record<string, any>, merge = true): Promise<void> {
  const { token, projectId } = await getOAuthAccessToken();
  const fields = fieldsToRest(data);
  const maskParams = merge
    ? Object.keys(fields)
        .map((k) => `updateMask.fieldPaths=${encodeURIComponent(k)}`)
        .join("&")
    : "";
  const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/${encodeURIComponent(colName)}/${encodeURIComponent(docId)}${maskParams ? `?${maskParams}` : ""}`;

  const res = await httpsRequestIPv4(url, {
    method: "PATCH",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ fields }),
    timeoutMs: 15000,
  });
  if (res.status >= 400) {
    throw new Error(`Firestore REST setDoc failed (${res.status}): ${res.body}`);
  }
}

export async function restDeleteDoc(colName: string, docId: string): Promise<void> {
  const { token, projectId } = await getOAuthAccessToken();
  const url = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/${encodeURIComponent(colName)}/${encodeURIComponent(docId)}`;
  const res = await httpsRequestIPv4(url, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${token}` },
    timeoutMs: 12000,
  });
  if (res.status >= 400 && res.status !== 404) {
    throw new Error(`Firestore REST deleteDoc failed (${res.status}): ${res.body}`);
  }
}

export async function restCommitBatch(
  ops: Array<{ type: "set" | "update" | "delete"; colName: string; docId: string; data?: Record<string, any> }>
): Promise<void> {
  if (!ops.length) return;
  const { token, projectId } = await getOAuthAccessToken();
  const commitUrl = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents:commit`;
  const docBase = `projects/${projectId}/databases/(default)/documents`;

  const CHUNK_SIZE = 450;
  for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
    const chunk = ops.slice(i, i + CHUNK_SIZE);
    const writes = chunk.map((op) => {
      const name = `${docBase}/${op.colName}/${op.docId}`;
      if (op.type === "delete") return { delete: name };
      const fields = fieldsToRest(op.data || {});
      return {
        update: { name, fields },
        ...(op.type === "update" ? { updateMask: { fieldPaths: Object.keys(fields) } } : {}),
      };
    });

    const res = await httpsRequestIPv4(commitUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ writes }),
      timeoutMs: 25000,
    });
    if (res.status >= 400) {
      throw new Error(`Firestore REST commit failed (${res.status}): ${res.body}`);
    }
  }
}
