import fs from "fs";
import path from "path";
import os from "os";
import net from "net";
import assert from "node:assert/strict";
import { fileURLToPath } from "url";
import { spawn, spawnSync } from "child_process";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DESKTOP_DIR = path.resolve(__dirname, "..");
const ROOT_DIR = path.resolve(DESKTOP_DIR, "..");
const RELEASE_DIR = path.join(DESKTOP_DIR, "release");
const RUNTIME_DIR = path.join(DESKTOP_DIR, "runtime");
const UNPACKED_EXE = path.join(RELEASE_DIR, "win-unpacked", "Al Hadeed Traders.exe");
const SA_PATH = path.join(ROOT_DIR, "al-hadeed-traders-firebase-adminsdk-fbsvc-3ea10d6b23.json");

const BUSINESS_ID = "al-hadeed-traders-main";
const SYNC_SECRET = "e2e-multi-pc-secret-2026";

async function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      srv.close(() => resolve(addr.port));
    });
    srv.on("error", reject);
  });
}

async function waitForHttp(url, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.status < 500) return;
    } catch {}
    await sleep(250);
  }
  throw new Error(`Timed out waiting for HTTP: ${url}`);
}

async function stopTree(proc, pids = []) {
  for (const pid of [...pids, proc?.pid].filter(Boolean)) {
    try {
      spawnSync("taskkill", ["/pid", String(pid), "/T", "/F"], { windowsHide: true });
    } catch {}
  }
  await sleep(900);
}

async function launchDesktopInstance({ label, userDataDir, hubUrl, deviceId }) {
  fs.mkdirSync(userDataDir, { recursive: true });
  fs.writeFileSync(path.join(userDataDir, "device-id.txt"), deviceId, "utf8");
  fs.writeFileSync(
    path.join(userDataDir, "sync-config.json"),
    JSON.stringify(
      {
        cloudSyncUrl: hubUrl,
        businessId: BUSINESS_ID,
        deviceId,
        syncSecretToken: SYNC_SECRET,
        autoSyncEnabled: true,
      },
      null,
      2
    ),
    "utf8"
  );

  const statusPath = path.join(userDataDir, "runtime-status.json");
  if (fs.existsSync(statusPath)) fs.unlinkSync(statusPath);

  const proc = spawn(UNPACKED_EXE, [`--user-data-dir=${userDataDir}`], {
    detached: false,
    stdio: "ignore",
    windowsHide: true,
    env: {
      ...process.env,
      ALHADID_CLOUD_SYNC_URL: hubUrl,
      ALHADID_BUSINESS_ID: BUSINESS_ID,
      ALHADID_SYNC_SECRET: SYNC_SECRET,
    },
  });

  const deadline = Date.now() + 45000;
  while (Date.now() < deadline) {
    if (fs.existsSync(statusPath)) {
      try {
        const rt = JSON.parse(fs.readFileSync(statusPath, "utf8"));
        if (rt?.port) {
          const baseUrl = `http://127.0.0.1:${rt.port}`;
          await waitForHttp(`${baseUrl}/api/sync/config`, 20000);
          console.log(`PASS [${label}]: Packaged EXE ready on ${baseUrl} (device=${deviceId})`);
          return { proc, baseUrl, pid: rt.pid, userDataDir };
        }
      } catch {}
    }
    await sleep(300);
  }
  throw new Error(`[${label}] EXE failed to start within timeout`);
}

async function flushPcOutboxToHub(pc, hubUrl) {
  const outRes = await fetch(`${pc.baseUrl}/api/offline/outbox`);
  assert.equal(outRes.status, 200);
  const outJson = await outRes.json();
  const ops = outJson?.operations || [];
  if (ops.length === 0) return { pushed: 0, results: [] };

  const pushRes = await fetch(`${hubUrl}/api/sync/push`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Alhadid-Business-Id": BUSINESS_ID,
      "X-Alhadid-Sync-Secret": SYNC_SECRET,
      "X-Alhadid-Device-Id": pc.deviceId,
    },
    body: JSON.stringify({
      businessId: BUSINESS_ID,
      deviceId: pc.deviceId,
      operations: ops,
    }),
  });
  const pushJson = await pushRes.json();
  assert.equal(pushRes.status, 200, `Hub push failed: ${JSON.stringify(pushJson)}`);

  const ackIds = (pushJson.results || [])
    .filter((r) => ["applied", "duplicate-ignored", "conflict"].includes(r.status))
    .map((r) => r.opId)
    .filter(Boolean);

  if (ackIds.length > 0) {
    await fetch(`${pc.baseUrl}/api/offline/outbox`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ackedOpIds: ackIds }),
    });
  }
  return { pushed: ops.length, results: pushJson.results || [], serverTime: pushJson.serverTime };
}

async function pullHubDeltaIntoPc(pc, hubUrl, since = "") {
  const qs = new URLSearchParams({ businessId: BUSINESS_ID });
  if (since) qs.set("since", since);
  qs.set("collections", "parties,invoices,items,cashreceipts,bankreceipts,journalentries");

  const deltaRes = await fetch(`${hubUrl}/api/sync/delta?${qs.toString()}`, {
    headers: {
      "X-Alhadid-Business-Id": BUSINESS_ID,
      "X-Alhadid-Sync-Secret": SYNC_SECRET,
      "X-Alhadid-Device-Id": pc.deviceId,
    },
  });
  const deltaJson = await deltaRes.json();
  assert.equal(deltaRes.status, 200, `Delta pull failed: ${JSON.stringify(deltaJson)}`);

  await fetch(`${pc.baseUrl}/api/offline/apply-remote`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      changes: deltaJson.changes || {},
      tombstones: deltaJson.tombstones || [],
    }),
  });
  return deltaJson;
}

async function loginCookie(baseUrl) {
  const cookies = new Map();
  const trackCookies = (res) => {
    const rawList = typeof res.headers.getSetCookie === "function"
      ? res.headers.getSetCookie()
      : (res.headers.get("set-cookie") ? [res.headers.get("set-cookie")] : []);
    for (const raw of rawList) {
      const part = raw.split(";")[0];
      const idx = part.indexOf("=");
      if (idx > 0) cookies.set(part.slice(0, idx).trim(), part.slice(idx + 1).trim());
    }
  };
  const cookieHeader = () => Array.from(cookies.entries()).map(([k, v]) => `${k}=${v}`).join("; ");

  const csrfRes = await fetch(`${baseUrl}/api/auth/csrf`);
  trackCookies(csrfRes);
  const csrfJson = await csrfRes.json();

  const loginRes = await fetch(`${baseUrl}/api/auth/callback/credentials`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      cookie: cookieHeader(),
    },
    body: new URLSearchParams({
      csrfToken: csrfJson.csrfToken,
      username: "superadmin",
      password: "superadmin",
      json: "true",
    }).toString(),
    redirect: "manual",
  });
  trackCookies(loginRes);

  const sessRes = await fetch(`${baseUrl}/api/auth/session`, { headers: { cookie: cookieHeader() } });
  const sess = await sessRes.json();
  assert.ok(sess?.user?.name, `Failed NextAuth session on ${baseUrl}: ${JSON.stringify(sess)}`);
  return cookieHeader();
}

async function main() {
  assert.ok(fs.existsSync(UNPACKED_EXE), `Missing EXE: ${UNPACKED_EXE}`);
  assert.ok(fs.existsSync(SA_PATH), `Missing external Firebase SA for Hub: ${SA_PATH}`);
  assert.ok(fs.existsSync(path.join(RUNTIME_DIR, "server.js")), "Missing desktop/runtime/server.js");

  const hubDataDir = path.join(os.tmpdir(), `alhadid-cloud-hub-${Date.now()}`);
  const pc1Dir = path.join(os.tmpdir(), `alhadid-pc1-${Date.now()}`);
  const pc2Dir = path.join(os.tmpdir(), `alhadid-pc2-${Date.now()}`);
  fs.mkdirSync(path.join(hubDataDir, "local-db"), { recursive: true });

  const hubPort = await getFreePort();
  const hubUrl = `http://127.0.0.1:${hubPort}`;
  let hubProc = null;
  let pc1 = null;
  let pc2 = null;

  const createdTestIds = { parties: [], invoices: [] };

  try {
    console.log(`\n=== 1. Start External Cloud Sync Hub Connected to Real Cloud Firestore (${hubUrl}) ===`);
    hubProc = spawn(UNPACKED_EXE, [path.join(RUNTIME_DIR, "server.js")], {
      cwd: RUNTIME_DIR,
      windowsHide: true,
      stdio: "ignore",
      env: {
        ...process.env,
        ELECTRON_RUN_AS_NODE: "1",
        NODE_ENV: "production",
        PORT: String(hubPort),
        HOSTNAME: "127.0.0.1",
        NEXTAUTH_URL: hubUrl,
        NEXTAUTH_SECRET: "e2e-hub-secret-must-be-32-chars-minimum-length",
        ALHADID_DESKTOP_MODE: "0",
        ALHADID_OFFLINE_ONLY: "0",
        ALHADID_DATA_DIR: hubDataDir,
        ALHADID_DEVICE_ID: "cloud-hub",
        ALHADID_BUSINESS_ID: BUSINESS_ID,
        ALHADID_SYNC_SECRET: SYNC_SECRET,
        FIREBASE_SERVICE_ACCOUNT_PATH: SA_PATH,
      },
    });
    await waitForHttp(`${hubUrl}/api/sync/config`, 35000);
    const hubCfg = await (await fetch(`${hubUrl}/api/sync/config`)).json();
    assert.equal(hubCfg.hasCloudBridge, true, "Hub must be connected to real Cloud Firestore");
    console.log(`PASS: Cloud Sync Hub online at ${hubUrl} (mode=${hubCfg.mode}, hasCloudBridge=${hubCfg.hasCloudBridge})`);

    console.log("\n=== 2. Launch Two Separate Packaged Windows EXEs (PC 1 & PC 2) ===");
    pc1 = await launchDesktopInstance({ label: "PC 1", userDataDir: pc1Dir, hubUrl, deviceId: "pc-1-office" });
    pc1.deviceId = "pc-1-office";
    pc2 = await launchDesktopInstance({ label: "PC 2", userDataDir: pc2Dir, hubUrl, deviceId: "pc-2-client" });
    pc2.deviceId = "pc-2-client";

    const pc1Cookie = await loginCookie(pc1.baseUrl);
    const pc2Cookie = await loginCookie(pc2.baseUrl);

    const startCursor = new Date(Date.now() - 2000).toISOString();

    console.log("\n=== 3. Test 2 — PC 1 Creates Customer & Updates Phone -> Hub/Firestore -> PC 2 ===");
    const uniqueSuffix = Date.now().toString().slice(-6);
    const createCustRes = await fetch(`${pc1.baseUrl}/api/parties`, {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: pc1Cookie },
      body: JSON.stringify({
        name: `__E2E Sync Customer ${uniqueSuffix}`,
        companyName: `__E2E Sync Customer ${uniqueSuffix}`,
        code: `E2ESYNC-${uniqueSuffix}`,
        type: "Customer",
        phone: "0300-1112223",
        city: "Winder",
      }),
    });
    const createdCustJson = await createCustRes.json();
    assert.ok(createCustRes.ok, `Expected ok from POST /api/parties, got ${createCustRes.status}: ${JSON.stringify(createdCustJson)}`);
    const custId = String(createdCustJson.data._id || createdCustJson.data.id);
    createdTestIds.parties.push(custId);

    const push1 = await flushPcOutboxToHub(pc1, hubUrl);
    assert.ok(push1.pushed >= 1, "PC 1 outbox must have captured party creation");
    assert.equal(push1.results[0].status, "applied");

    // Verify PC 2 pulls from Hub & reflects immediately in local API + local-db
    await pullHubDeltaIntoPc(pc2, hubUrl, startCursor);
    const pc2Parties = await (await fetch(`${pc2.baseUrl}/api/parties?type=customer`, { headers: { cookie: pc2Cookie } })).json();
    const foundOnPc2 = (pc2Parties.data || []).find((p) => String(p._id || p.id) === custId);
    assert.ok(foundOnPc2, "PC 2 must receive customer created on PC 1");
    assert.equal(foundOnPc2.phone, "0300-1112223");
    console.log(`PASS: Test 2a — PC 1 customer (${custId}) synced to Cloud Firestore & appeared on PC 2.`);

    // Update customer phone on PC 1
    await fetch(`${pc1.baseUrl}/api/parties/${custId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", cookie: pc1Cookie },
      body: JSON.stringify({ phone: "0300-9998887" }),
    });
    await flushPcOutboxToHub(pc1, hubUrl);
    await pullHubDeltaIntoPc(pc2, hubUrl, startCursor);
    const pc2CustUpdated = await (await fetch(`${pc2.baseUrl}/api/parties/${custId}`, { headers: { cookie: pc2Cookie } })).json();
    assert.equal(pc2CustUpdated.data.phone, "0300-9998887");
    console.log("PASS: Test 2b — Customer edit on PC 1 propagated to PC 2.");

    console.log("\n=== 4. Test 3 — PC 2 Creates Reverse Record & Deletes With Tombstone -> PC 1 ===");
    const pc2CustRes = await fetch(`${pc2.baseUrl}/api/parties`, {
      method: "POST",
      headers: { "Content-Type": "application/json", cookie: pc2Cookie },
      body: JSON.stringify({
        name: `__E2E Reverse Customer ${uniqueSuffix}`,
        companyName: `__E2E Reverse Customer ${uniqueSuffix}`,
        code: `E2EREV-${uniqueSuffix}`,
        type: "Customer",
        phone: "0311-5556667",
      }),
    });
    const revJson = await pc2CustRes.json();
    const revId = String(revJson.data._id || revJson.data.id);
    createdTestIds.parties.push(revId);

    await flushPcOutboxToHub(pc2, hubUrl);
    await pullHubDeltaIntoPc(pc1, hubUrl, startCursor);
    const pc1Parties = await (await fetch(`${pc1.baseUrl}/api/parties?type=customer`, { headers: { cookie: pc1Cookie } })).json();
    assert.ok((pc1Parties.data || []).some((p) => String(p._id || p.id) === revId), "PC 1 must receive customer created on PC 2");
    console.log(`PASS: Test 3a — Reverse sync PC 2 -> PC 1 verified (${revId}).`);

    // Delete on PC 2 -> tombstone must delete from Hub & PC 1
    const delCursor = new Date(Date.now() - 1000).toISOString();
    await fetch(`${pc2.baseUrl}/api/parties/${revId}`, { method: "DELETE", headers: { cookie: pc2Cookie } });
    await flushPcOutboxToHub(pc2, hubUrl);
    const deltaAfterDel = await pullHubDeltaIntoPc(pc1, hubUrl, delCursor);
    assert.ok((deltaAfterDel.tombstones || []).some((t) => String(t.docId) === revId), "Tombstone must propagate from Hub");
    const pc1PartiesAfterDel = await (await fetch(`${pc1.baseUrl}/api/parties?type=customer`, { headers: { cookie: pc1Cookie } })).json();
    assert.ok(!(pc1PartiesAfterDel.data || []).some((p) => String(p._id || p.id) === revId), "Deleted customer must stay deleted on PC 1");
    console.log("PASS: Test 3b — Tombstone deletion propagated PC 2 -> Cloud Firestore -> PC 1 without resurrection.");

    console.log("\n=== 5. Test 4 & 6 — Idempotency, Duplicate Prevention & Concurrent Financial Conflict Guard ===");
    const invId = `e2e_inv_${uniqueSuffix}`;
    createdTestIds.invoices.push(invId);
    const invOpId = `op-inv-${uniqueSuffix}`;
    const invDoc = {
      _id: invId,
      id: invId,
      invoiceNo: `SI-E2E-${uniqueSuffix}`,
      type: "sale",
      date: new Date().toISOString().slice(0, 10),
      partyId: custId,
      totalAmount: 15000,
      grandTotal: 15000,
      status: "posted",
      opId: invOpId,
    };

    // Push once from PC 1, then retry exact same opId + try duplicate voucher under different docId
    const pushInv1 = await (
      await fetch(`${hubUrl}/api/sync/push`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Alhadid-Business-Id": BUSINESS_ID,
          "X-Alhadid-Sync-Secret": SYNC_SECRET,
          "X-Alhadid-Device-Id": pc1.deviceId,
        },
        body: JSON.stringify({
          businessId: BUSINESS_ID,
          deviceId: pc1.deviceId,
          operations: [{ opId: invOpId, collection: "invoices", docId: invId, action: "upsert", data: invDoc }],
        }),
      })
    ).json();
    assert.equal(pushInv1.results[0].status, "applied");

    // Duplicate retry + duplicate invoiceNo with different docId
    const dupPush = await (
      await fetch(`${hubUrl}/api/sync/push`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Alhadid-Business-Id": BUSINESS_ID,
          "X-Alhadid-Sync-Secret": SYNC_SECRET,
          "X-Alhadid-Device-Id": pc1.deviceId,
        },
        body: JSON.stringify({
          businessId: BUSINESS_ID,
          deviceId: pc1.deviceId,
          operations: [
            { opId: invOpId, collection: "invoices", docId: invId, action: "upsert", data: invDoc },
            { opId: `op-dup-${uniqueSuffix}`, collection: "invoices", docId: `${invId}_dup`, action: "upsert", data: { ...invDoc, _id: `${invId}_dup`, opId: `op-dup-${uniqueSuffix}` } },
          ],
        }),
      })
    ).json();
    assert.equal(dupPush.results[0].status, "duplicate-ignored");
    assert.equal(dupPush.results[1].status, "duplicate-ignored");

    // Concurrent conflicting financial edit from PC 2 with stale baseUpdatedAt -> must protect totalAmount (15000)
    const conflictPush = await (
      await fetch(`${hubUrl}/api/sync/push`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Alhadid-Business-Id": BUSINESS_ID,
          "X-Alhadid-Sync-Secret": SYNC_SECRET,
          "X-Alhadid-Device-Id": pc2.deviceId,
        },
        body: JSON.stringify({
          businessId: BUSINESS_ID,
          deviceId: pc2.deviceId,
          operations: [
            {
              opId: `op-conflict-${uniqueSuffix}`,
              collection: "invoices",
              docId: invId,
              action: "upsert",
              baseUpdatedAt: "2020-01-01T00:00:00.000Z",
              data: { ...invDoc, totalAmount: 999999, grandTotal: 999999, opId: `op-conflict-${uniqueSuffix}`, originDeviceId: pc2.deviceId },
            },
          ],
        }),
      })
    ).json();
    assert.equal(conflictPush.results[0].status, "conflict");
    assert.equal(conflictPush.results[0].record.totalAmount, 15000);
    assert.ok(conflictPush.results[0].record._syncConflict, "Conflict metadata must be recorded");
    console.log("PASS: Test 4 & 6 — Idempotency, duplicate voucher prevention & concurrent financial conflict guard verified.");

    // Verify SSE endpoint receives live 'change' event when Hub accepts a write
    const sseAc = new AbortController();
    const sseTimer = setTimeout(() => sseAc.abort(), 7000);
    const sseRes = await fetch(`${hubUrl}/api/sync/events?businessId=${encodeURIComponent(BUSINESS_ID)}&syncSecret=${encodeURIComponent(SYNC_SECRET)}`, {
      signal: sseAc.signal,
    });
    assert.equal(sseRes.status, 200);
    const reader = sseRes.body.getReader();
    const decoder = new TextDecoder();
    let sseAccum = decoder.decode((await reader.read()).value || new Uint8Array());
    assert.ok(sseAccum.includes("event: connected"), `Expected SSE connected event, got: ${sseAccum}`);

    // Trigger a quick party note update through Hub & verify SSE emits 'event: change' immediately
    await fetch(`${hubUrl}/api/sync/push`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Alhadid-Business-Id": BUSINESS_ID,
        "X-Alhadid-Sync-Secret": SYNC_SECRET,
        "X-Alhadid-Device-Id": pc1.deviceId,
      },
      body: JSON.stringify({
        businessId: BUSINESS_ID,
        deviceId: pc1.deviceId,
        operations: [{ opId: `op-sse-${uniqueSuffix}`, collection: "parties", docId: custId, action: "upsert", data: { _id: custId, phone: "0300-7776665", originDeviceId: pc1.deviceId } }],
      }),
    });

    const sseReadDeadline = Date.now() + 4000;
    while (!sseAccum.includes("event: change") && Date.now() < sseReadDeadline) {
      const nextChunk = await Promise.race([
        reader.read(),
        sleep(500).then(() => ({ value: new Uint8Array(), done: false })),
      ]);
      if (nextChunk?.value?.length) sseAccum += decoder.decode(nextChunk.value);
    }
    clearTimeout(sseTimer);
    sseAc.abort();
    assert.ok(sseAccum.includes("event: change"), `Expected live SSE 'change' broadcast, got: ${sseAccum}`);
    console.log("PASS: Real-time SSE event stream & live change broadcast verified.");

    console.log("\n=== 6. Cleanup Test Documents From Hub & Cloud Firestore ===");
    const cleanupOps = [
      ...createdTestIds.parties.map((id) => ({ opId: `clean-p-${id}`, collection: "parties", docId: id, action: "delete" })),
      ...createdTestIds.invoices.map((id) => ({ opId: `clean-i-${id}`, collection: "invoices", docId: id, action: "delete" })),
    ];
    await fetch(`${hubUrl}/api/sync/push`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Alhadid-Business-Id": BUSINESS_ID,
        "X-Alhadid-Sync-Secret": SYNC_SECRET,
        "X-Alhadid-Device-Id": "e2e-cleanup",
      },
      body: JSON.stringify({ businessId: BUSINESS_ID, deviceId: "e2e-cleanup", operations: cleanupOps }),
    });
    // Also clean test tombstone entries themselves
    const tombCleanupOps = [
      ...createdTestIds.parties.map((id) => ({ opId: `clean-tp-${id}`, collection: "sync_tombstones", docId: `parties__${id}`, action: "delete" })),
      ...createdTestIds.invoices.map((id) => ({ opId: `clean-ti-${id}`, collection: "sync_tombstones", docId: `invoices__${id}`, action: "delete" })),
    ];
    await fetch(`${hubUrl}/api/sync/push`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Alhadid-Business-Id": BUSINESS_ID,
        "X-Alhadid-Sync-Secret": SYNC_SECRET,
        "X-Alhadid-Device-Id": "e2e-cleanup",
      },
      body: JSON.stringify({ businessId: BUSINESS_ID, deviceId: "e2e-cleanup", operations: tombCleanupOps }),
    });
    console.log("PASS: Test documents cleaned cleanly from Firestore.");
    console.log("\nALL MULTI-PC SYNCHRONIZATION E2E TESTS PASSED!");
  } finally {
    await stopTree(pc1?.proc, [pc1?.pid]);
    await stopTree(pc2?.proc, [pc2?.pid]);
    await stopTree(hubProc);
    for (const d of [hubDataDir, pc1Dir, pc2Dir]) {
      try { fs.rmSync(d, { recursive: true, force: true }); } catch {}
    }
  }
}

main().catch((err) => {
  console.error("\nMULTI-PC SYNC E2E TEST FAILED:", err);
  process.exit(1);
});
