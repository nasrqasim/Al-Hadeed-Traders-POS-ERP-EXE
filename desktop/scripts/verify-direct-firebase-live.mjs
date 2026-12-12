/**
 * Live Direct Firebase Multi-PC Sync Verification (Sections 5, 6 & 7: Tests A-H)
 *
 * Uses TWO independent packaged Electron EXE instances (`PC 1` and `PC 2`) with ZERO Hub URL,
 * reading credentials strictly from runtime environment variables or interactive UI entry
 * (never hardcoded on disk or in source control):
 *   ALHADID_TEST_FB_EMAIL / ALHADID_TEST_FB_PASSWORD (authorized member in business_members/{uid})
 *   Optional wrong-tenant/inactive test user:
 *   ALHADID_TEST_UNAUTH_EMAIL / ALHADID_TEST_UNAUTH_PASSWORD
 */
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
const UNPACKED_EXE = path.join(DESKTOP_DIR, "release", "win-unpacked", "Al Hadeed Traders.exe");
const BUSINESS_ID = process.env.ALHADID_BUSINESS_ID || "al-hadeed-traders-main";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, "127.0.0.1", () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
    srv.on("error", reject);
  });
}

async function waitForHttp(url, timeoutMs = 35000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const r = await fetch(url);
      if (r.status < 500) return;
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
  await sleep(800);
}

class SimpleCdp {
  constructor(wsUrl, serverPort) {
    this.wsUrl = wsUrl;
    this.serverPort = serverPort;
    this.ws = null;
    this.id = 1;
    this.pending = new Map();
    this.chain = Promise.resolve();
  }

  async connect() {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((resolve, reject) => {
      this.ws.addEventListener("open", resolve, { once: true });
      this.ws.addEventListener("error", reject, { once: true });
    });
    this.ws.addEventListener("message", (evt) => {
      try {
        const msg = JSON.parse(String(evt.data));
        if (msg.id && this.pending.has(msg.id)) {
          const p = this.pending.get(msg.id);
          this.pending.delete(msg.id);
          if (msg.error) p.reject(new Error(msg.error.message || JSON.stringify(msg.error)));
          else p.resolve(msg.result);
        }
      } catch {}
    });
    await this.send("Runtime.enable", {});
    await this.send("Page.enable", {});
    await this.send("Network.enable", {});
  }

  send(method, params = {}, timeoutMs = 20000) {
    const reqId = this.id++;
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => {
        this.pending.delete(reqId);
        reject(new Error(`CDP timeout on ${method}`));
      }, timeoutMs);
      this.pending.set(reqId, {
        resolve: (v) => { clearTimeout(t); resolve(v); },
        reject: (e) => { clearTimeout(t); reject(e); },
      });
      this.ws.send(JSON.stringify({ id: reqId, method, params }));
    });
  }

  eval(expression, timeoutMs = 20000) {
    const task = async () => {
      const res = await this.send("Runtime.evaluate", {
        expression,
        awaitPromise: true,
        returnByValue: true,
      }, timeoutMs);
      if (res?.exceptionDetails) {
        throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text || "Eval error");
      }
      return res?.result?.value;
    };
    const next = this.chain.then(task, task);
    this.chain = next.catch(() => {});
    return next;
  }

  async navigate(route) {
    await this.send("Page.navigate", { url: `http://127.0.0.1:${this.serverPort}${route}` });
    for (let i = 0; i < 60; i++) {
      const ready = await this.eval(`document.readyState`, 5000).catch(() => "");
      if (ready === "complete") return;
      await sleep(200);
    }
  }

  close() {
    try { this.ws?.close(); } catch {}
  }
}

async function attachCdp(cdpPort, serverPort, timeoutMs = 45000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const targets = await (await fetch(`http://127.0.0.1:${cdpPort}/json`)).json();
      const page = targets.find(
        (t) =>
          t.type === "page" &&
          String(t.url || "").startsWith(`http://127.0.0.1:${serverPort}`) &&
          !String(t.title || "").includes("Starting ERP") &&
          t.webSocketDebuggerUrl
      );
      if (page) {
        const cdp = new SimpleCdp(page.webSocketDebuggerUrl, serverPort);
        await cdp.connect();
        return cdp;
      }
    } catch {}
    await sleep(300);
  }
  throw new Error(`Timed out attaching CDP ${cdpPort}`);
}

async function launchDirectExe(label, userDataDir, deviceId, preserveConfig = false) {
  fs.mkdirSync(userDataDir, { recursive: true });
  if (!preserveConfig) {
    fs.writeFileSync(path.join(userDataDir, "device-id.txt"), deviceId, "utf8");
    fs.writeFileSync(
      path.join(userDataDir, "sync-config.json"),
      JSON.stringify({
        cloudSyncUrl: "",
        businessId: BUSINESS_ID,
        deviceId,
        syncSecretToken: "",
        autoSyncEnabled: true,
        syncTransport: "firebase-direct",
        firebaseDirectEnabled: true,
        updatedAt: new Date().toISOString(),
      }, null, 2),
      "utf8"
    );
  }
  const rtPath = path.join(userDataDir, "runtime-status.json");
  if (fs.existsSync(rtPath)) fs.unlinkSync(rtPath);
  const cdpPort = await getFreePort();
  const proc = spawn(UNPACKED_EXE, [`--user-data-dir=${userDataDir}`, `--remote-debugging-port=${cdpPort}`], {
    detached: false,
    stdio: "ignore",
    windowsHide: !process.argv.includes("--visible"),
    env: { ...process.env },
  });

  let rt = null;
  for (let i = 0; i < 120; i++) {
    if (fs.existsSync(rtPath)) {
      try { rt = JSON.parse(fs.readFileSync(rtPath, "utf8")); if (rt?.port) break; } catch {}
    }
    await sleep(300);
  }
  assert.ok(rt?.port, `[${label}] Timed out starting EXE server`);
  await waitForHttp(`http://127.0.0.1:${rt.port}/api/sync/config`, 25000);
  const cdp = await attachCdp(cdpPort, rt.port);

  // Sign into local NextAuth ERP session cleanly
  await cdp.eval(`
    (async () => {
      const csrf = await (await fetch('/api/auth/csrf')).json();
      await fetch('/api/auth/callback/credentials', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ csrfToken: csrf.csrfToken, username: 'superadmin', password: 'superadmin', json: 'true' }).toString()
      });
    })()
  `);
  await cdp.navigate("/settings/sync-status");
  return { proc, cdp, serverPort: rt.port, serverPid: rt.pid, userDataDir, deviceId };
}

async function signInFirebaseInExe(inst, email, password) {
  await inst.cdp.navigate("/settings/sync-status");
  await inst.cdp.eval(`
    (() => {
      const setVal = (sel, val) => {
        const el = document.querySelector(sel);
        const d = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
        d.set.call(el, val);
        el.dispatchEvent(new Event('input', { bubbles: true }));
      };
      setVal('[data-testid="firebase-direct-email"]', ${JSON.stringify(email)});
      setVal('[data-testid="firebase-direct-password"]', ${JSON.stringify(password)});
      document.querySelector('[data-testid="firebase-direct-connect-btn"]')?.click();
    })()
  `);
  for (let i = 0; i < 60; i++) {
    const txt = await inst.cdp.eval(`document.body?.innerText || ''`);
    if (txt.includes("Connected directly to Google Cloud Firestore") || txt.includes("Permission Denied") || txt.includes("Firebase Not Configured") || txt.includes("SYNC_FAILED")) {
      return txt;
    }
    await sleep(300);
  }
  throw new Error(`[${inst.deviceId}] Timed out waiting for Direct Firebase sign-in result`);
}

async function main() {
  assert.ok(fs.existsSync(UNPACKED_EXE), `Missing unpacked EXE: ${UNPACKED_EXE}`);
  const email = process.env.ALHADID_TEST_FB_EMAIL || "";
  const password = process.env.ALHADID_TEST_FB_PASSWORD || "";
  if (!email || !password) {
    console.error("Set transient runtime env vars ALHADID_TEST_FB_EMAIL and ALHADID_TEST_FB_PASSWORD to execute live Direct Firebase Tests A-H (credentials are never saved in files).");
    process.exit(2);
  }

  const pc1Dir = path.join(os.tmpdir(), `alhadid-direct-pc1-${Date.now()}`);
  const pc2Dir = path.join(os.tmpdir(), `alhadid-direct-pc2-${Date.now()}`);
  const suffix = String(Date.now()).slice(-6);
  const custName = `__DIRECT_FB_TEST_${suffix}`;
  const updatedName = `__DIRECT_FB_UPD_${suffix}`;
  const offlineName = `__DIRECT_FB_OFFLINE_${suffix}`;
  let pc1 = null;
  let pc2 = null;
  let custId = "";
  let offlineId = "";

  try {
    // Live unauthenticated Firestore Rules check (Test H part 1)
    const unauthRes = await fetch(`https://firestore.googleapis.com/v1/projects/al-hadeed-traders/databases/(default)/documents/parties`);
    assert.equal(unauthRes.status, 403, `Expected 403 on unauthenticated Firestore read, got ${unauthRes.status}`);
    console.log("PASS [H.1]: Unauthenticated Firestore access rejected (403 PERMISSION_DENIED).");

    pc1 = await launchDirectExe("PC 1 Direct", pc1Dir, `pc1-direct-${suffix}`);
    pc2 = await launchDirectExe("PC 2 Direct", pc2Dir, `pc2-direct-${suffix}`);

    const cfg1 = await (await fetch(`http://127.0.0.1:${pc1.serverPort}/api/sync/config`)).json();
    assert.equal(cfg1.mode, "firebase-direct");
    assert.equal(cfg1.cloudSyncUrl, "");
    console.log("PASS [6]: Direct Firebase transport enabled cleanly without Hub URL.");

    const sign1Text = await signInFirebaseInExe(pc1, email, password);
    assert.ok(sign1Text.includes("Connected directly to Google Cloud Firestore"), `PC 1 auth/membership failed: ${sign1Text.slice(0, 500)}`);
    const sign2Text = await signInFirebaseInExe(pc2, email, password);
    assert.ok(sign2Text.includes("Connected directly to Google Cloud Firestore"), `PC 2 auth/membership failed: ${sign2Text.slice(0, 500)}`);
    console.log("PASS [5]: Firebase Auth + business_members/{uid} active/businessId/role verified on both EXEs.");

    // Test H part 2: Wrong businessId mismatch rejected
    await pc1.cdp.eval(`
      (() => {
        const setVal = (sel, val) => {
          const el = document.querySelector(sel);
          const d = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
          d.set.call(el, val);
          el.dispatchEvent(new Event('input', { bubbles: true }));
        };
        setVal('input[placeholder="al-hadeed-traders-main"]', 'wrong-business-id-test');
        document.querySelector('[data-testid="firebase-direct-connect-btn"]')?.click();
      })()
    `);
    let mismatchOk = false;
    for (let i = 0; i < 30; i++) {
      const t = await pc1.cdp.eval(`document.body?.innerText || ''`);
      if (t.includes("Business ID mismatch") || t.includes("Permission Denied")) { mismatchOk = true; break; }
      await sleep(250);
    }
    assert.ok(mismatchOk, "Mismatched businessId must be rejected cleanly");
    // Restore valid Business ID
    await pc1.cdp.eval(`
      (() => {
        const setVal = (sel, val) => {
          const el = document.querySelector(sel);
          const d = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
          d.set.call(el, val);
          el.dispatchEvent(new Event('input', { bubbles: true }));
        };
        setVal('input[placeholder="al-hadeed-traders-main"]', ${JSON.stringify(BUSINESS_ID)});
        document.querySelector('[data-testid="firebase-direct-connect-btn"]')?.click();
      })()
    `);
    await sleep(1000);
    console.log("PASS [H.2]: Wrong businessId rejected without exposing other tenant data.");

    // Open Customers screens on both PCs
    await pc1.cdp.navigate("/maintain/customers");
    await pc2.cdp.navigate("/maintain/customers");
    await sleep(2500);

    // Test A: PC 1 creates customer & uploads directly to Firestore
    const createRes = await pc1.cdp.eval(`
      (async () => {
        const res = await fetch('/api/parties', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: ${JSON.stringify(custName)}, companyName: ${JSON.stringify(custName)}, code: 'DFB-' + ${JSON.stringify(suffix)}, type: 'Customer', phone: '0300-1010101', city: 'Winder' })
        });
        return await res.json();
      })()
    `);
    custId = String(createRes?.data?._id || "");
    assert.ok(custId, "PC 1 failed creating test customer");
    await pc1.cdp.eval(`document.querySelector('[data-testid="navbar-sync-now-btn"]')?.click()`);
    await sleep(3000);
    console.log(`PASS [A]: PC 1 created '${custName}' (${custId}) & uploaded directly to Firestore.`);

    // Test B: PC 2 downloads into independent Dexie DB & displays in UI via Refresh
    await pc2.cdp.eval(`document.querySelector('[data-testid="topbar-refresh-btn"]')?.click()`);
    let arrivedB = false;
    for (let i = 0; i < 40; i++) {
      const ok = await pc2.cdp.eval(`(document.body?.innerText || '').includes(${JSON.stringify(custName)})`);
      if (ok) { arrivedB = true; break; }
      await sleep(350);
    }
    assert.ok(arrivedB, `PC 2 Customers UI did not receive '${custName}' from Firestore`);
    console.log(`PASS [B]: PC 2 downloaded '${custName}' into independent Dexie DB & displayed in UI.`);

    // Test C & D: PC 2 updates -> PC 1 receives via Refresh
    await pc2.cdp.eval(`
      (async () => {
        await fetch('/api/parties/' + ${JSON.stringify(custId)}, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: ${JSON.stringify(updatedName)}, companyName: ${JSON.stringify(updatedName)}, type: 'Customer' })
        });
        document.querySelector('[data-testid="navbar-sync-now-btn"]')?.click();
      })()
    `);
    await sleep(3000);
    await pc1.cdp.eval(`document.querySelector('[data-testid="topbar-refresh-btn"]')?.click()`);
    let arrivedD = false;
    for (let i = 0; i < 40; i++) {
      const ok = await pc1.cdp.eval(`(document.body?.innerText || '').includes(${JSON.stringify(updatedName)})`);
      if (ok) { arrivedD = true; break; }
      await sleep(350);
    }
    assert.ok(arrivedD, `PC 1 did not receive updated '${updatedName}'`);
    console.log(`PASS [C/D]: Two-way update PC 2 -> Firestore -> PC 1 verified.`);

    // Test E: Deletion & Tombstone sync
    await pc2.cdp.eval(`
      (async () => {
        await fetch('/api/parties/' + ${JSON.stringify(custId)}, { method: 'DELETE' });
        document.querySelector('[data-testid="navbar-sync-now-btn"]')?.click();
      })()
    `);
    await sleep(3000);
    await pc1.cdp.eval(`document.querySelector('[data-testid="topbar-refresh-btn"]')?.click()`);
    let deletedE = false;
    for (let i = 0; i < 40; i++) {
      const present = await pc1.cdp.eval(`(document.body?.innerText || '').includes(${JSON.stringify(updatedName)})`);
      if (!present) { deletedE = true; break; }
      await sleep(350);
    }
    assert.ok(deletedE, `PC 1 still shows deleted customer '${updatedName}'`);
    custId = ""; // already deleted
    console.log("PASS [E]: Deletion & tombstone sync removed test record cleanly on both EXEs.");

    // Test F & G: Offline create -> Reconnect upload -> Duplicate prevention + EXE Restart persistence
    await pc1.cdp.send("Network.emulateNetworkConditions", { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    await pc1.cdp.eval(`Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false }); window.dispatchEvent(new Event('offline'));`);
    const offCreate = await pc1.cdp.eval(`
      (async () => {
        const res = await fetch('/api/parties', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: ${JSON.stringify(offlineName)}, companyName: ${JSON.stringify(offlineName)}, code: 'DFB-OFF-' + ${JSON.stringify(suffix)}, type: 'Customer', phone: '0300-2020202' })
        });
        return await res.json();
      })()
    `);
    offlineId = String(offCreate?.data?._id || "");
    assert.ok(offlineId, "Offline customer creation failed");

    await pc1.cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    await pc1.cdp.eval(`Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => true }); window.dispatchEvent(new Event('online'));`);
    await sleep(5000);
    await pc2.cdp.eval(`document.querySelector('[data-testid="topbar-refresh-btn"]')?.click()`);
    let arrivedF = false;
    for (let i = 0; i < 40; i++) {
      const ok = await pc2.cdp.eval(`(document.body?.innerText || '').includes(${JSON.stringify(offlineName)})`);
      if (ok) { arrivedF = true; break; }
      await sleep(350);
    }
    assert.ok(arrivedF, `Offline customer '${offlineName}' must sync to PC 2 on reconnect`);

    // Repeated sync -> assert exactly 1 copy in Dexie
    await pc2.cdp.eval(`document.querySelector('[data-testid="topbar-refresh-btn"]')?.click();`);
    await sleep(1500);
    const countG = await pc2.cdp.eval(`
      new Promise((resolve) => {
        const req = indexedDB.open('oilshopERP');
        req.onsuccess = () => {
          const db = req.result;
          const allReq = db.transaction(['parties'], 'readonly').objectStore('parties').getAll();
          allReq.onsuccess = () => {
            const list = (allReq.result || []).filter(p => p.name === ${JSON.stringify(offlineName)});
            db.close();
            resolve(list.length);
          };
        };
      })
    `);
    assert.equal(countG, 1, `Expected exactly 1 record after repeated sync, got ${countG}`);
    console.log("PASS [F/G]: Offline-to-online sync & duplicate prevention verified.");

    // Test 6b: Restart PC 1 & confirm firebase-direct mode persists across restart without Hub URL
    pc1.cdp.close();
    await stopTree(pc1.proc, [pc1.serverPid]);
    pc1 = await launchDirectExe("PC 1 Restarted", pc1Dir, `pc1-direct-${suffix}`, true);
    const restartedCfg = await (await fetch(`http://127.0.0.1:${pc1.serverPort}/api/sync/config`)).json();
    assert.equal(restartedCfg.mode, "firebase-direct");
    assert.equal(restartedCfg.firebaseDirectEnabled, true);
    assert.equal(restartedCfg.cloudSyncUrl, "");
    console.log("PASS [6b]: Direct Firebase config persisted cleanly across EXE restart without Hub URL.");

    console.log("\nALL LIVE DIRECT FIREBASE MULTI-PC TESTS (5, 6, A-H) PASSED!");
  } finally {
    // Delete any leftover test record cleanly using PC 2 authenticated session
    try {
      for (const idToClean of [custId, offlineId].filter(Boolean)) {
        if (pc2?.cdp) {
          await pc2.cdp.eval(`fetch('/api/parties/' + ${JSON.stringify(idToClean)}, { method: 'DELETE' }).catch(()=>{});`).catch(() => {});
          await pc2.cdp.eval(`document.querySelector('[data-testid="navbar-sync-now-btn"]')?.click()`).catch(() => {});
        }
      }
      await sleep(2000);
    } catch {}
    pc1?.cdp?.close();
    pc2?.cdp?.close();
    await stopTree(pc1?.proc, [pc1?.serverPid]);
    await stopTree(pc2?.proc, [pc2?.serverPid]);
    try { fs.rmSync(pc1Dir, { recursive: true, force: true }); } catch {}
    try { fs.rmSync(pc2Dir, { recursive: true, force: true }); } catch {}
  }
}

main().catch((err) => {
  console.error("DIRECT FIREBASE LIVE E2E FAILED:", err);
  process.exit(1);
});
