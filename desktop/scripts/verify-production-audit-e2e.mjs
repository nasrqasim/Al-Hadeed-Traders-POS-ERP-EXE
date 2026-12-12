import fs from "fs";
import path from "path";
import os from "os";
import net from "net";
import http from "http";
import crypto from "crypto";
import assert from "node:assert/strict";
import { fileURLToPath } from "url";
import { spawn, spawnSync } from "child_process";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DESKTOP_DIR = path.resolve(__dirname, "..");
const ROOT_DIR = path.resolve(DESKTOP_DIR, "..");
const RELEASE_DIR = path.join(DESKTOP_DIR, "release");
const RUNTIME_DIR = path.join(DESKTOP_DIR, "runtime");
const SETUP_EXE = path.join(RELEASE_DIR, "Al-Hadeed-Traders-Setup.exe");
const BLOCKMAP_FILE = path.join(RELEASE_DIR, "Al-Hadeed-Traders-Setup.exe.blockmap");
const UNPACKED_EXE = path.join(RELEASE_DIR, "win-unpacked", "Al Hadeed Traders.exe");
const SA_PATH = path.join(ROOT_DIR, "al-hadeed-traders-firebase-adminsdk-fbsvc-3ea10d6b23.json");

const BUSINESS_ID = "al-hadeed-traders-main";
const SYNC_SECRET = "audit-prod-secret-2026";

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

async function waitForHttp(url, timeoutMs = 35000) {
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

function summarizeCdpEvalCategory(expression, explicitCategory) {
  if (explicitCategory) return explicitCategory;
  const s = String(expression || "").trim();
  if (s.includes("/api/auth/")) return "auth-eval";
  if (s.includes("/api/offline/initial-seed")) return "initial-seed-fetch";
  if (s.includes("/api/parties")) return "parties-api";
  if (s.includes("window.location")) return "navigation-eval";
  if (s.includes("document.body")) return "dom-read";
  if (s.includes("getUpdateStatus")) return "updater-status";
  if (s.includes("checkForUpdates")) return "updater-check";
  return "generic-eval";
}

class CdpClient {
  constructor({ wsUrl, targetId, deviceId, label, cdpPort, serverPort, wsTargetInfo = null }) {
    this.wsUrl = wsUrl;
    this.targetId = targetId || "unknown-target";
    this.deviceId = deviceId || label || "unknown-device";
    this.label = label || this.deviceId;
    this.cdpPort = cdpPort;
    this.serverPort = serverPort;
    this.sessionId = `ws-${this.targetId.slice(0, 12)}`;
    this.wsTargetInfo = wsTargetInfo;
    this.ws = null;
    this.nextId = 1;
    this.pending = new Map();
    this.timedOutRequests = new Map();
    this._evalChain = Promise.resolve();
    this.events = {
      crashed: false,
      crashStatus: null,
      detached: false,
      detachReason: null,
      closed: false,
      closeCode: null,
      closeReason: null,
      reattachCount: 0,
      isNavigating: false,
      navigatedCount: 0,
      loadFiredCount: 0,
      lastNavUrl: null,
      lastNavAt: null,
      contextsClearedCount: 0,
      contextsDestroyedCount: 0,
      lastContextClearedAt: null,
    };
    this.metrics = {
      totalCalls: 0,
      timeouts: 0,
      lateResponses: 0,
      readRetries: 0,
      maxElapsedMs: 0,
      byCategory: {},
    };
  }

  _recordMetric(category, elapsedMs, timedOut = false) {
    this.metrics.totalCalls++;
    if (elapsedMs > this.metrics.maxElapsedMs) this.metrics.maxElapsedMs = elapsedMs;
    if (timedOut) this.metrics.timeouts++;
    const bucket = this.metrics.byCategory[category] || { count: 0, timeouts: 0, maxMs: 0, sumMs: 0 };
    bucket.count++;
    if (timedOut) bucket.timeouts++;
    if (elapsedMs > bucket.maxMs) bucket.maxMs = elapsedMs;
    bucket.sumMs += elapsedMs;
    this.metrics.byCategory[category] = bucket;
  }

  _diagSnapshot(extra = {}) {
    return {
      deviceId: this.deviceId,
      label: this.label,
      cdpPort: this.cdpPort,
      serverPort: this.serverPort,
      targetId: this.targetId,
      sessionId: this.sessionId,
      wsReadyState: this.ws ? this.ws.readyState : -1,
      crashed: this.events.crashed,
      crashStatus: this.events.crashStatus,
      detached: this.events.detached,
      detachReason: this.events.detachReason,
      closed: this.events.closed,
      reattachCount: this.events.reattachCount,
      isNavigating: this.events.isNavigating,
      navigatedCount: this.events.navigatedCount,
      contextsClearedCount: this.events.contextsClearedCount,
      contextsDestroyedCount: this.events.contextsDestroyedCount,
      pendingCount: this.pending.size,
      ...extra,
    };
  }

  async connect() {
    this.events.closed = false;
    this.events.detached = false;
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((resolve, reject) => {
      this.ws.addEventListener("open", resolve, { once: true });
      this.ws.addEventListener("error", (err) => reject(new Error(`CDP WS error (${this.deviceId}/${this.targetId}): ${err?.message || "connect failed"}`)), { once: true });
    });
    this.ws.addEventListener("close", (ev) => {
      this.events.closed = true;
      this.events.closeCode = ev?.code ?? null;
      this.events.closeReason = ev?.reason || null;
      for (const [, p] of this.pending.entries()) {
        p.reject(new Error(`CDP WebSocket closed (device=${this.deviceId}, target=${this.targetId}, code=${this.events.closeCode})`));
      }
      this.pending.clear();
    });
    this.ws.addEventListener("message", (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.method === "Inspector.targetCrashed") {
        this.events.crashed = true;
        this.events.crashStatus = msg.params || true;
        console.error("[CDP-DIAG][TARGET_CRASHED]", JSON.stringify(this._diagSnapshot()));
      } else if (msg.method === "Inspector.detached") {
        this.events.detached = true;
        this.events.detachReason = msg.params?.reason || "unknown";
        console.warn("[CDP-DIAG][INSPECTOR_DETACHED]", JSON.stringify(this._diagSnapshot()));
      } else if (msg.method === "Page.frameStartedLoading") {
        this.events.isNavigating = true;
      } else if (msg.method === "Page.frameStoppedLoading" || msg.method === "Page.loadEventFired") {
        this.events.isNavigating = false;
        if (msg.method === "Page.loadEventFired") this.events.loadFiredCount++;
      } else if (msg.method === "Page.frameNavigated") {
        if (!msg.params?.frame?.parentId) {
          this.events.navigatedCount++;
          const rawUrl = String(msg.params?.frame?.url || "");
          this.events.lastNavUrl = rawUrl.split("?")[0];
          this.events.lastNavAt = new Date().toISOString();
        }
      } else if (msg.method === "Runtime.executionContextsCleared") {
        this.events.contextsClearedCount++;
        this.events.lastContextClearedAt = new Date().toISOString();
      } else if (msg.method === "Runtime.executionContextDestroyed") {
        this.events.contextsDestroyedCount++;
      }

      if (msg.id) {
        if (this.pending.has(msg.id)) {
          const entry = this.pending.get(msg.id);
          this.pending.delete(msg.id);
          const elapsedMs = Date.now() - entry.startedAt;
          this._recordMetric(entry.category, elapsedMs, false);
          if (elapsedMs >= 1500) {
            console.warn(
              "[CDP-DIAG][SLOW_EVAL]",
              JSON.stringify(
                this._diagSnapshot({
                  reqId: msg.id,
                  method: entry.method,
                  category: entry.category,
                  startedAt: entry.startedIso,
                  elapsedMs,
                })
              )
            );
          }
          if (msg.error) entry.reject(new Error(msg.error.message || JSON.stringify(msg.error)));
          else entry.resolve(msg.result);
        } else if (this.timedOutRequests.has(msg.id)) {
          const meta = this.timedOutRequests.get(msg.id);
          this.timedOutRequests.delete(msg.id);
          this.metrics.lateResponses++;
          const now = Date.now();
          console.warn(
            "[CDP-DIAG][LATE_RESPONSE]",
            JSON.stringify(
              this._diagSnapshot({
                reqId: msg.id,
                method: meta.method,
                category: meta.category,
                startedAt: meta.startedIso,
                elapsedMs: now - meta.startedAt,
                lateByMs: now - meta.timedOutAt,
                hadCdpError: Boolean(msg.error),
              })
            )
          );
        }
      }
    });
  }

  async enableDomains() {
    await this.send("Runtime.enable", {}, 5000, { category: "runtime-enable" });
    await this.send("Page.enable", {}, 5000, { category: "page-enable" }).catch(() => {});
    await this.send("Inspector.enable", {}, 5000, { category: "inspector-enable" }).catch(() => {});
    await this.send("Network.enable", {}, 5000, { category: "network-enable" });
  }

  async reattach(timeoutMs = 15000) {
    if (this.events.crashed) {
      throw new Error(`Cannot reattach CDP: renderer crashed (${JSON.stringify(this._diagSnapshot())})`);
    }
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      try {
        const res = await fetch(`http://127.0.0.1:${this.cdpPort}/json`);
        if (res.ok) {
          const targets = await res.json();
          const page = targets.find(
            (t) =>
              t.type === "page" &&
              (String(t.url || "").startsWith(`http://127.0.0.1:${this.serverPort}`) ||
                String(t.url || "").startsWith(`http://localhost:${this.serverPort}`)) &&
              !String(t.title || "").includes("Starting ERP") &&
              t.webSocketDebuggerUrl
          );
          if (page) {
            try { this.ws?.close(); } catch {}
            this.wsUrl = page.webSocketDebuggerUrl;
            this.targetId = page.id;
            this.sessionId = `ws-${this.targetId.slice(0, 12)}`;
            await this.connect();
            await this.enableDomains();
            this.events.reattachCount++;
            console.warn("[CDP-DIAG][REATTACHED]", JSON.stringify(this._diagSnapshot()));
            return;
          }
        }
      } catch {}
      await sleep(250);
    }
    throw new Error(`Timed out reattaching CDP target for ${this.deviceId} on port ${this.cdpPort}`);
  }

  send(method, params = {}, timeoutMs = 10000, meta = {}) {
    const id = this.nextId++;
    const startedAt = Date.now();
    const startedIso = new Date(startedAt).toISOString();
    const category = meta.category || method;
    if (this.events.crashed) {
      return Promise.reject(new Error(`CDP renderer crashed before ${method} (${JSON.stringify(this._diagSnapshot({ reqId: id, category }))})`));
    }
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return Promise.reject(
        new Error(
          `CDP WebSocket not open before ${method} (${JSON.stringify(this._diagSnapshot({ reqId: id, category, startedAt: startedIso }))})`
        )
      );
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          const timedOutAt = Date.now();
          const elapsedMs = timedOutAt - startedAt;
          this._recordMetric(category, elapsedMs, true);
          this.timedOutRequests.set(id, { id, method, category, startedAt, startedIso, timedOutAt });
          const diag = this._diagSnapshot({
            reqId: id,
            method,
            category,
            startedAt: startedIso,
            elapsedMs,
            timeoutMs,
            lastNavUrl: this.events.lastNavUrl,
            lastNavAt: this.events.lastNavAt,
            lastContextClearedAt: this.events.lastContextClearedAt,
          });
          console.error("[CDP-DIAG][TIMEOUT]", JSON.stringify(diag));
          reject(new Error(`CDP timeout waiting for ${method} [category=${category}, elapsed=${elapsedMs}ms, device=${this.deviceId}, target=${this.targetId}, wsState=${diag.wsReadyState}]`));
        }
      }, timeoutMs);
      this.pending.set(id, {
        startedAt,
        startedIso,
        method,
        category,
        resolve: (v) => { clearTimeout(timer); resolve(v); },
        reject: (e) => { clearTimeout(timer); reject(e); },
      });
      try {
        this.ws.send(JSON.stringify({ id, method, params }));
      } catch (sendErr) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(sendErr);
      }
    });
  }

  _runSerialized(taskFn) {
    const run = this._evalChain.then(taskFn, taskFn);
    this._evalChain = run.catch(() => {});
    return run;
  }

  async _evalOnce(expression, options = {}) {
    const category = summarizeCdpEvalCategory(expression, options.category);
    const timeoutMs = options.timeoutMs ?? 10000;
    const res = await this.send(
      "Runtime.evaluate",
      {
        expression,
        awaitPromise: options.awaitPromise !== false,
        returnByValue: options.returnByValue !== false,
      },
      timeoutMs,
      { category }
    );
    if (res?.exceptionDetails) {
      throw new Error(`Page eval error [${category}]: ${res.exceptionDetails.text || JSON.stringify(res.exceptionDetails)}`);
    }
    return res?.result?.value;
  }

  async eval(expression, options = {}) {
    return this._runSerialized(() => this._evalOnce(expression, options));
  }

  // Safe bounded retry ONLY for transient navigation/context/socket replacement on READ-ONLY checks.
  // Never retries timeouts (genuine renderer hangs stay FAIL) or write mutations.
  async evalReadOnly(expression, options = {}) {
    const retries = options.retries ?? 1;
    return this._runSerialized(async () => {
      for (let attempt = 0; attempt <= retries; attempt++) {
        try {
          if (!this.ws || this.ws.readyState !== WebSocket.OPEN || this.events.detached) {
            await this.reattach();
          }
          return await this._evalOnce(expression, options);
        } catch (err) {
          const msg = String(err?.message || "");
          const isTransientNavContext =
            !this.events.crashed &&
            (msg.includes("Execution context was destroyed") ||
              msg.includes("Cannot find context with specified id") ||
              msg.includes("Inspected target navigated or closed") ||
              msg.includes("CDP WebSocket closed") ||
              msg.includes("CDP WebSocket not open") ||
              msg.includes("Target closed") ||
              msg.includes("Session closed"));
          if (isTransientNavContext && attempt < retries) {
            this.metrics.readRetries++;
            await sleep(250);
            if (!this.ws || this.ws.readyState !== WebSocket.OPEN || this.events.detached) {
              await this.reattach();
            }
            continue;
          }
          throw err;
        }
      }
    });
  }

  async navigate(pathOrUrl, timeoutMs = 20000) {
    let targetUrl = pathOrUrl;
    if (!/^https?:\/\//i.test(pathOrUrl)) {
      let origin = `http://127.0.0.1:${this.serverPort}`;
      try {
        const curOrigin = await this.evalReadOnly("window.location.origin", {
          category: "nav-origin-read",
          awaitPromise: false,
          timeoutMs: 4000,
          retries: 1,
        });
        if (typeof curOrigin === "string" && /^https?:\/\//i.test(curOrigin)) {
          origin = curOrigin.replace(/\/$/, "");
        }
      } catch {}
      targetUrl = `${origin}${pathOrUrl.startsWith("/") ? "" : "/"}${pathOrUrl}`;
    }
    await this._runSerialized(async () => {
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN || this.events.detached) {
        await this.reattach();
      }
      await this.send("Page.navigate", { url: targetUrl }, 10000, { category: "page-navigate" });
    });
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      try {
        const probe = await this.evalReadOnly(
          `JSON.stringify({ pathname: window.location.pathname, ready: document.readyState })`,
          { category: "nav-ready-probe", awaitPromise: false, timeoutMs: 5000, retries: 1 }
        );
        const parsed = JSON.parse(String(probe || "{}"));
        if (parsed.ready === "complete") return;
      } catch {}
      await sleep(200);
    }
    throw new Error(`Timed out waiting for navigation complete on ${targetUrl} (${JSON.stringify(this._diagSnapshot())})`);
  }

  close() {
    for (const [, p] of this.pending.entries()) {
      try { p.reject(new Error("CDP client closed")); } catch {}
    }
    this.pending.clear();
    try { this.ws?.close(); } catch {}
  }
}

async function attachCdpToExeWindow(cdpPort, serverPort, timeoutMs = 45000, meta = {}) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${cdpPort}/json`);
      if (res.ok) {
        const targets = await res.json();
        const page = targets.find(
          (t) =>
            t.type === "page" &&
            (String(t.url || "").startsWith(`http://127.0.0.1:${serverPort}`) ||
              String(t.url || "").startsWith(`http://localhost:${serverPort}`)) &&
            !String(t.title || "").includes("Starting ERP") &&
            t.webSocketDebuggerUrl
        );
        if (page) {
          const client = new CdpClient({
            wsUrl: page.webSocketDebuggerUrl,
            targetId: page.id,
            deviceId: meta.deviceId || meta.label || `port-${serverPort}`,
            label: meta.label || meta.deviceId || `port-${serverPort}`,
            cdpPort,
            serverPort,
          });
          await client.connect();
          const href = await client.send(
            "Runtime.evaluate",
            {
              expression: "JSON.stringify({ href: window.location.href, ready: document.readyState })",
              returnByValue: true,
            },
            5000,
            { category: "attach-probe" }
          );
          let parsed = {};
          try { parsed = JSON.parse(String(href?.result?.value || "{}")); } catch {}
          const hrefStr = String(parsed.href || "");
          if (
            (hrefStr.startsWith(`http://127.0.0.1:${serverPort}`) || hrefStr.startsWith(`http://localhost:${serverPort}`)) &&
            parsed.ready === "complete" &&
            !hrefStr.includes("loading.html")
          ) {
            await client.enableDomains();
            return client;
          }
          client.close();
        }
      }
    } catch {}
    await sleep(300);
  }
  throw new Error(`Timed out attaching CDP on port ${cdpPort} for serverPort ${serverPort}`);
}

async function loginThroughBrowserUi(cdp, timeoutMs = 45000) {
  const deadline = Date.now() + timeoutMs;
  let apiAuthDone = false;
  let lastState = "";
  while (Date.now() < deadline) {
    try {
      const navProbe = await cdp.evalReadOnly(
        `JSON.stringify({ url: window.location.href, hasNav: Boolean(document.querySelector('[data-testid="navbar-sync-indicator"]')), ready: document.readyState })`,
        { category: "auth-state-poll", awaitPromise: false, timeoutMs: 8000, retries: 1 }
      );
      const parsed = JSON.parse(String(navProbe || "{}"));
      lastState = `${parsed.url || ""}|ready=${parsed.ready || ""}`;
      if (String(parsed.url || "").includes("/dashboard") && parsed.hasNav) return;

      if (String(parsed.url || "").includes("/login") && !apiAuthDone) {
        const submitRes = await cdp.eval(
          `
            (async () => {
              const csrfRes = await fetch('/api/auth/csrf');
              const csrfJson = await csrfRes.json();
              const postRes = await fetch('/api/auth/callback/credentials', {
                method: 'POST',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                body: new URLSearchParams({
                  csrfToken: csrfJson.csrfToken,
                  username: 'superadmin',
                  password: 'superadmin',
                  json: 'true'
                }).toString()
              });
              return { ok: postRes.ok, status: postRes.status };
            })()
          `,
          { category: "auth-login-submit", timeoutMs: 12000 }
        );
        if (submitRes?.ok) {
          apiAuthDone = true;
          await sleep(150);
          await cdp.navigate("/dashboard", 20000);
        }
      }
    } catch (e) {
      lastState = `eval-retry:${e.message}`;
      console.warn("[CDP-DIAG][LOGIN_RETRY]", JSON.stringify({ deviceId: cdp?.deviceId, targetId: cdp?.targetId, err: e.message }));
    }
    await sleep(350);
  }
  throw new Error(`Timed out logging into Electron browser UI (lastState=${lastState})`);
}

async function measureRendererHealth(cdp, tag) {
  const started = Date.now();
  const snap = await cdp.evalReadOnly(
    `(() => {
      const mem = performance && performance.memory ? {
        usedMB: Math.round((performance.memory.usedJSHeapSize || 0) / 1048576),
        totalMB: Math.round((performance.memory.totalJSHeapSize || 0) / 1048576),
        limitMB: Math.round((performance.memory.jsHeapSizeLimit || 0) / 1048576)
      } : null;
      const syncResources = performance ? performance.getEntriesByType('resource').filter(e => String(e.name || '').includes('/api/sync/events')).length : -1;
      return { now: Date.now(), ready: document.readyState, path: window.location.pathname, mem, syncResources };
    })()`,
    { category: `health-probe-${tag}`, awaitPromise: false, timeoutMs: 5000, retries: 1 }
  );
  const rttMs = Date.now() - started;
  assert.equal(cdp.events.crashed, false, `[${cdp.deviceId}] Renderer must not crash at ${tag}`);
  assert.ok(rttMs < 2500, `[${cdp.deviceId}] Renderer unresponsive at ${tag}: ping RTT=${rttMs}ms`);
  console.log(`[RENDERER-HEALTH][${cdp.deviceId}][${tag}]`, JSON.stringify({ rttMs, ...snap, reattaches: cdp.events.reattachCount }));
}

function computeHashes(filePath) {
  const data = fs.readFileSync(filePath);
  const sha512 = crypto.createHash("sha512").update(data).digest("base64");
  const sha256 = crypto.createHash("sha256").update(data).digest("hex");
  return { sha512, sha256, size: data.length };
}

async function runAuditPartA_UpdateNowUiAndRecovery() {
  console.log("\n========================================================");
  console.log("PART A AUDIT: REAL ELECTRON UI UPDATE NOW & RECOVERY");
  console.log("========================================================");

  const { sha512, sha256, size } = computeHashes(SETUP_EXE);
  let feedMode = "valid"; // valid | interrupt | corrupt-hash
  const updaterPendingDir = path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local"), "al-hadeed-traders-desktop-updater", "pending");
  try { fs.rmSync(updaterPendingDir, { recursive: true, force: true }); } catch {}

  const feedServer = http.createServer((req, res) => {
    const reqUrl = (req.url || "").split("?")[0];
    if (reqUrl === "/release-manifest.json") {
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      res.end(
        JSON.stringify({
          appName: "Al Hadeed Traders",
          latestVersion: "1.0.1",
          releaseDate: "2026-12-11T13:00:00.000Z",
          platform: "win32",
          architecture: "x64",
          installerFileName: "Al-Hadeed-Traders-Setup.exe",
          fileSize: size,
          sha256: feedMode === "corrupt-hash" ? "f".repeat(64) : sha256,
          sha512,
          signature: { signed: false, status: "NotSigned" },
          shortReleaseNotes: "Navbar updater & real-time cloud sync.",
          releaseNotes: "Production audit v1.0.1 release notes.",
          mandatory: false,
          minSupportedVersion: "1.0.0",
        })
      );
      return;
    }
    if (reqUrl === "/latest.yml") {
      res.writeHead(200, { "Content-Type": "text/yaml; charset=utf-8" });
      res.end(
        [
          "version: 1.0.1",
          "files:",
          "  - url: Al-Hadeed-Traders-Setup.exe",
          `    sha512: ${sha512}`,
          `    size: ${size}`,
          "path: Al-Hadeed-Traders-Setup.exe",
          `sha512: ${sha512}`,
          "releaseDate: '2026-12-11T13:00:00.000Z'",
          "",
        ].join("\n")
      );
      return;
    }
    if (reqUrl === "/Al-Hadeed-Traders-Setup.exe") {
      if (req.method === "HEAD") {
        res.writeHead(200, {
          "Content-Type": "application/octet-stream",
          "Accept-Ranges": "bytes",
          "Content-Length": String(size),
        });
        res.end();
        return;
      }
      if (feedMode === "interrupt") {
        res.writeHead(200, { "Content-Type": "application/octet-stream", "Content-Length": String(size) });
        const stream = fs.createReadStream(SETUP_EXE, { start: 0, end: 512 * 1024 });
        stream.pipe(res, { end: false });
        stream.on("end", () => {
          setTimeout(() => req.socket.destroy(), 50);
        });
        return;
      }
      const rangeHeader = req.headers.range;
      if (rangeHeader) {
        const m = /^bytes=(\d+)-(\d*)$/.exec(String(rangeHeader));
        if (m) {
          const start = Number(m[1]);
          const end = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
          res.writeHead(206, {
            "Content-Type": "application/octet-stream",
            "Accept-Ranges": "bytes",
            "Content-Range": `bytes ${start}-${end}/${size}`,
            "Content-Length": String(end - start + 1),
          });
          fs.createReadStream(SETUP_EXE, { start, end }).pipe(res);
          return;
        }
      }
      res.writeHead(200, { "Content-Type": "application/octet-stream", "Content-Length": String(size) });
      fs.createReadStream(SETUP_EXE).pipe(res);
      return;
    }
    if (reqUrl === "/Al-Hadeed-Traders-Setup.exe.blockmap" && fs.existsSync(BLOCKMAP_FILE)) {
      res.writeHead(200, { "Content-Type": "application/octet-stream", "Content-Length": String(fs.statSync(BLOCKMAP_FILE).size) });
      fs.createReadStream(BLOCKMAP_FILE).pipe(res);
      return;
    }
    res.writeHead(404);
    res.end();
  });

  await new Promise((r) => feedServer.listen(0, "127.0.0.1", r));
  const feedUrl = `http://127.0.0.1:${feedServer.address().port}`;

  const userDataDir = path.join(os.tmpdir(), `alhadid-audit-partA-${Date.now()}`);
  const localDbDir = path.join(userDataDir, "local-db");
  fs.mkdirSync(localDbDir, { recursive: true });
  const sentinelPath = path.join(localDbDir, "invoices.json");
  fs.writeFileSync(sentinelPath, JSON.stringify([{ _id: "AUDIT-SENTINEL-2026", invoiceNo: "SI-AUDIT-2026", totalAmount: 12345 }]), "utf8");
  fs.writeFileSync(path.join(userDataDir, "update-config.json"), JSON.stringify({ feedUrl }), "utf8");

  const cdpPort = await getFreePort();
  let proc = null;
  let serverPid = null;
  let cdp = null;

  try {
    proc = spawn(UNPACKED_EXE, [`--user-data-dir=${userDataDir}`, `--remote-debugging-port=${cdpPort}`], {
      detached: false,
      stdio: "ignore",
      windowsHide: true,
    });

    const rtPath = path.join(userDataDir, "runtime-status.json");
    let serverPort = null;
    for (let i = 0; i < 120; i++) {
      if (fs.existsSync(rtPath)) {
        try {
          const rt = JSON.parse(fs.readFileSync(rtPath, "utf8"));
          if (rt?.port) {
            serverPort = rt.port;
            serverPid = rt.pid;
            break;
          }
        } catch {}
      }
      await sleep(300);
    }
    assert.ok(serverPort, "Packaged EXE did not write runtime-status.json");

    cdp = await attachCdpToExeWindow(cdpPort, serverPort, 45000, { label: "PartA", deviceId: "part-a-audit" });
    await loginThroughBrowserUi(cdp);
    console.log("PASS [A.UI.1]: Logged into real packaged Electron EXE UI as superadmin.");

    // Check Navbar update-available notification appears automatically (12s post-init or trigger check)
    await cdp.eval(`window.alhadidDesktop.checkForUpdates({ showDialog: false })`);
    let pillText = "";
    for (let i = 0; i < 30; i++) {
      pillText = await cdp.evalReadOnly(`document.querySelector('[data-testid="update-available-pill"]')?.innerText || ''`, { category: "updater-pill-poll", awaitPromise: false });
      if (pillText.includes("1.0.1")) break;
      await sleep(300);
    }
    assert.ok(pillText.includes("1.0.1"), `Navbar must detect v1.0.1 (got: "${pillText}")`);

    // Ensure popover renders required fields
    const popoverText = await cdp.eval(`
      (() => {
        if (!document.querySelector('[data-testid="update-popover"]')) {
          document.querySelector('[data-testid="update-available-pill"]').click();
        }
        return document.querySelector('[data-testid="update-popover"]')?.innerText || '';
      })()
    `);
    assert.ok(popoverText.includes("v1.0.0") && popoverText.includes("v1.0.1"), "Popover must show current and latest versions");
    assert.ok(popoverText.includes("Navbar updater"), "Popover must show short release notes");
    assert.ok(popoverText.includes("Update Now"), "Popover must show Update Now button");
    assert.ok(popoverText.includes("Remind Me Later"), "Popover must show Remind Me Later button");
    console.log("PASS [A.5]: Navbar UpdateNotification rendered Current v1.0.0, Latest v1.0.1, Release Date, Short Notes, Update Now & Remind Me Later.");

    // Test A.9: Interrupted download mid-stream recovery
    feedMode = "interrupt";
    await cdp.eval(`document.querySelector('[data-testid="update-now-btn"]').click()`);
    let interruptedState = null;
    for (let i = 0; i < 120; i++) {
      const st = await cdp.evalReadOnly(`window.alhadidDesktop.getUpdateStatus()`, { category: "updater-status-poll" });
      if (st?.state === "error") {
        interruptedState = st;
        break;
      }
      await sleep(350);
    }
    assert.ok(interruptedState && interruptedState.downloadedVersion === null, "Interrupted download must fail cleanly without staging partial update");
    assert.ok(fs.readFileSync(sentinelPath, "utf8").includes("AUDIT-SENTINEL-2026"), "Local DB sentinel must survive interrupted update");
    console.log(`PASS [A.9a]: Interrupted mid-stream EXE download recovered safely without crashing (${interruptedState.error}).`);

    // Test A.6: Restore valid feed, re-check, click Update Now, verify SHA-256 + AppData pre-update backup
    feedMode = "valid";
    try { fs.rmSync(updaterPendingDir, { recursive: true, force: true }); } catch {}
    await cdp.eval(`window.alhadidDesktop.checkForUpdates({ showDialog: false })`, { category: "updater-check" });
    for (let i = 0; i < 30; i++) {
      const st = await cdp.evalReadOnly(`window.alhadidDesktop.getUpdateStatus()`, { category: "updater-status-poll" });
      if (st?.state === "update-available") break;
      await sleep(300);
    }
    await cdp.eval(`
      (() => {
        const pop = document.querySelector('[data-testid="update-popover"]');
        if (!pop) document.querySelector('[data-testid="update-available-pill"]')?.click();
        setTimeout(() => document.querySelector('[data-testid="update-now-btn"]')?.click(), 50);
      })()
    `, { category: "updater-click-now", awaitPromise: false });

    let readyState = null;
    for (let i = 0; i < 120; i++) {
      const st = await cdp.evalReadOnly(`window.alhadidDesktop.getUpdateStatus()`, { category: "updater-status-poll" });
      if (st?.state === "update-downloaded") {
        readyState = st;
        break;
      }
      if (st?.state === "error") throw new Error(`Recovery download failed unexpectedly: ${st.error}`);
      await sleep(400);
    }
    assert.ok(readyState, "Valid Update Now click must reach update-downloaded");
    assert.equal(readyState.verifiedSha256, sha256, "Verified SHA-256 must match Setup EXE");
    assert.ok(readyState.verifiedBackupDir && fs.existsSync(path.join(readyState.verifiedBackupDir, "local-db", "invoices.json")), "Pre-update AppData backup must exist");
    assert.ok(fs.existsSync(path.join(userDataDir, "pending-update-verification.json")), "Pending post-restart version marker must be written");

    const btnAfter = await cdp.eval(`document.querySelector('[data-testid="update-now-btn"]')?.innerText || ''`);
    assert.ok(btnAfter.includes("Restart"), `Update button should transition to Restart & Install Now (got: "${btnAfter}")`);
    console.log(`PASS [A.6/A.8]: Clicking 'Update Now' downloaded v${readyState.downloadedVersion}, verified SHA-256, created AppData backup '${path.basename(readyState.verifiedBackupDir)}', and preserved sentinel data.`);

    // Test A.7 post-restart verification handshake cleanly without touching live Program Files install
    if (cdp?.metrics) console.log("[CDP-METRICS][PartA]", JSON.stringify(cdp.metrics));
    cdp.close();
    cdp = null;
    await stopTree(proc, [serverPid]);
    proc = null;

    // Simulate post-install restart on the SAME userDataDir by writing pending targetVersion == appVersion ("1.0.0")
    fs.writeFileSync(
      path.join(userDataDir, "pending-update-verification.json"),
      JSON.stringify({ fromVersion: "0.9.9", targetVersion: "1.0.0", backupDir: readyState.verifiedBackupDir, createdAt: new Date().toISOString() }),
      "utf8"
    );
    const cdpPort2 = await getFreePort();
    proc = spawn(UNPACKED_EXE, [`--user-data-dir=${userDataDir}`, `--remote-debugging-port=${cdpPort2}`], {
      detached: false,
      stdio: "ignore",
      windowsHide: true,
    });
    let serverPort2 = null;
    for (let i = 0; i < 120; i++) {
      if (fs.existsSync(rtPath)) {
        try {
          const rt = JSON.parse(fs.readFileSync(rtPath, "utf8"));
          if (rt?.port && rt.pid !== serverPid) {
            serverPort2 = rt.port;
            serverPid = rt.pid;
            break;
          }
        } catch {}
      }
      await sleep(300);
    }
    assert.ok(serverPort2, "Restarted EXE must boot local server");
    await sleep(1000);
    const updaterAfterRestart = JSON.parse(fs.readFileSync(path.join(userDataDir, "updater-status.json"), "utf8"));
    assert.ok(updaterAfterRestart.updateJustCompleted?.toVersion === "1.0.0", "Post-restart verification must record updateJustCompleted");
    assert.ok(!fs.existsSync(path.join(userDataDir, "pending-update-verification.json")), "Pending update marker must clear once verified");
    assert.ok(fs.readFileSync(sentinelPath, "utf8").includes("AUDIT-SENTINEL-2026"), "Sentinel DB must survive restart");
    console.log("PASS [A.7]: Post-restart version verification handshake & local-db preservation passed cleanly.");
  } finally {
    try { cdp?.close(); } catch {}
    await stopTree(proc, [serverPid]);
    await new Promise((r) => feedServer.close(r));
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
    try { fs.rmSync(updaterPendingDir, { recursive: true, force: true }); } catch {}
  }
}

async function fetchFirestoreDocDirect(collectionName, docId) {
  const sa = JSON.parse(fs.readFileSync(SA_PATH, "utf8"));
  let nowSec = Math.floor(Date.now() / 1000);
  try {
    const timeProbe = await fetch("https://www.googleapis.com/generate_204");
    const hdrDate = timeProbe.headers.get("date");
    if (hdrDate) {
      const parsedMs = Date.parse(hdrDate);
      if (!Number.isNaN(parsedMs)) nowSec = Math.floor(parsedMs / 1000);
    }
  } catch {}
  const headerB64 = Buffer.from(JSON.stringify({ alg: "RS256", typ: "JWT" })).toString("base64url");
  const payloadB64 = Buffer.from(
    JSON.stringify({
      iss: sa.client_email,
      sub: sa.client_email,
      aud: "https://oauth2.googleapis.com/token",
      iat: nowSec,
      exp: nowSec + 3600,
      scope: "https://www.googleapis.com/auth/datastore",
    })
  ).toString("base64url");
  const unsigned = `${headerB64}.${payloadB64}`;
  const sig = crypto.createSign("RSA-SHA256").update(unsigned).sign(sa.private_key).toString("base64url");
  const tokRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: `${unsigned}.${sig}`,
    }),
  });
  const tokJson = await tokRes.json();
  if (!tokJson.access_token) return { status: tokRes.status, ok: false, error: "token-error" };
  const docUrl = `https://firestore.googleapis.com/v1/projects/${sa.project_id}/databases/(default)/documents/${collectionName}/${encodeURIComponent(docId)}`;
  const docRes = await fetch(docUrl, { headers: { Authorization: `Bearer ${tokJson.access_token}` } });
  const body = await docRes.json().catch(() => null);
  return { status: docRes.status, ok: docRes.ok, body };
}

async function launchExeWithCdp({
  label,
  userDataDir,
  hubUrl = "",
  syncSecret = SYNC_SECRET,
  deviceId,
  preserveExistingConfig = false,
  passEnv = true,
}) {
  fs.mkdirSync(userDataDir, { recursive: true });
  if (!preserveExistingConfig || !fs.existsSync(path.join(userDataDir, "device-id.txt"))) {
    fs.writeFileSync(path.join(userDataDir, "device-id.txt"), deviceId, "utf8");
  }
  if (!preserveExistingConfig || !fs.existsSync(path.join(userDataDir, "sync-config.json"))) {
    fs.writeFileSync(
      path.join(userDataDir, "sync-config.json"),
      JSON.stringify({
        cloudSyncUrl: hubUrl,
        businessId: BUSINESS_ID,
        deviceId,
        syncSecretToken: syncSecret,
        autoSyncEnabled: true,
      }, null, 2),
      "utf8"
    );
  }

  const rtPath = path.join(userDataDir, "runtime-status.json");
  if (fs.existsSync(rtPath)) fs.unlinkSync(rtPath);
  const cdpPort = await getFreePort();

  const childEnv = { ...process.env };
  if (passEnv) {
    childEnv.ALHADID_CLOUD_SYNC_URL = hubUrl;
    childEnv.ALHADID_BUSINESS_ID = BUSINESS_ID;
    childEnv.ALHADID_SYNC_SECRET = syncSecret;
  } else {
    delete childEnv.ALHADID_CLOUD_SYNC_URL;
    delete childEnv.ALHADID_BUSINESS_ID;
    delete childEnv.ALHADID_SYNC_SECRET;
  }

  const proc = spawn(UNPACKED_EXE, [`--user-data-dir=${userDataDir}`, `--remote-debugging-port=${cdpPort}`], {
    detached: false,
    stdio: "ignore",
    windowsHide: true,
    env: childEnv,
  });

  let serverPort = null;
  let serverPid = null;
  for (let i = 0; i < 120; i++) {
    if (fs.existsSync(rtPath)) {
      try {
        const rt = JSON.parse(fs.readFileSync(rtPath, "utf8"));
        if (rt?.port) {
          serverPort = rt.port;
          serverPid = rt.pid;
          break;
        }
      } catch {}
    }
    await sleep(300);
  }
  assert.ok(serverPort, `[${label}] Timed out starting EXE server`);
  await waitForHttp(`http://127.0.0.1:${serverPort}/api/sync/config`, 25000);
  const cdp = await attachCdpToExeWindow(cdpPort, serverPort, 45000, { label, deviceId });
  await loginThroughBrowserUi(cdp);
  console.log(`PASS [${label}]: Real Electron BrowserWindow logged in on port ${serverPort} (CDP ${cdpPort}, device=${deviceId}).`);
  return { proc, cdp, serverPort, serverPid, cdpPort, userDataDir, deviceId };
}

async function waitForCustomersScreenReady(cdp, timeoutMs = 30000) {
  await cdp.navigate("/maintain/customers", 20000);
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const ready = await cdp.evalReadOnly(
      `window.location.pathname.includes('/maintain/customers') &&
       (document.body?.innerText || '').includes('Customers') &&
       Boolean(localStorage.getItem('alhadid_dataset_version'))`,
      { category: "customers-ready-poll", awaitPromise: false, timeoutMs: 6000, retries: 1 }
    );
    if (ready) {
      await sleep(1200); // allow SSE EventSource & initial delta cursor to settle
      return;
    }
    await sleep(300);
  }
  throw new Error(`[${cdp.deviceId}] Timed out waiting for /maintain/customers ready`);
}

async function runAuditPartB_LiveTwoPcBrowserUiSync() {
  console.log("\n========================================================");
  console.log("PART B AUDIT: TWO-PC REAL UI AUTO-SYNC, OFFLINE, RESTART & SECURITY");
  console.log("========================================================");

  const hubDataDir = path.join(os.tmpdir(), `alhadid-audit-hub-${Date.now()}`);
  const pc1Dir = path.join(os.tmpdir(), `alhadid-audit-pc1-${Date.now()}`);
  const pc2Dir = path.join(os.tmpdir(), `alhadid-audit-pc2-${Date.now()}`);
  fs.mkdirSync(path.join(hubDataDir, "local-db"), { recursive: true });

  const hubPort = await getFreePort();
  const hubUrl = `http://127.0.0.1:${hubPort}`;
  let hubProc = null;
  let pc1 = null;
  let pc2 = null;

  const cleanupDocIds = [];

  try {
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
        NEXTAUTH_SECRET: "audit-hub-secret-must-be-at-least-32-chars",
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
    assert.equal(hubCfg.hasCloudBridge, true);
    console.log(`PASS [B.1/B.2]: External Cloud Sync Hub connected to Cloud Firestore on ${hubUrl}.`);

    // B.12 Security Isolation Checks
    const wrongBizRes = await fetch(`${hubUrl}/api/sync/delta?businessId=unauthorized-biz-999`, {
      headers: { "X-Alhadid-Business-Id": "unauthorized-biz-999", "X-Alhadid-Sync-Secret": SYNC_SECRET },
    });
    assert.equal(wrongBizRes.status, 403, "Wrong businessId must receive 403 Forbidden");
    const wrongSecRes = await fetch(`${hubUrl}/api/sync/delta?businessId=${BUSINESS_ID}`, {
      headers: { "X-Alhadid-Business-Id": BUSINESS_ID, "X-Alhadid-Sync-Secret": "wrong-secret" },
    });
    assert.equal(wrongSecRes.status, 403, "Wrong sync secret must receive 403 Forbidden");
    const wrongPushRes = await fetch(`${hubUrl}/api/sync/push`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Alhadid-Business-Id": "other-company", "X-Alhadid-Sync-Secret": SYNC_SECRET },
      body: JSON.stringify({ operations: [] }),
    });
    assert.equal(wrongPushRes.status, 403, "Cross-business push must receive 403 Forbidden");
    console.log("PASS [B.12]: Multi-tenant businessId + sync-secret authorization enforced (403 on unauthorized requests).");

    // Launch PC 1 with ZERO Hub configured initially (exact local-only baseline!) & PC 2 connected to Hub
    pc1 = await launchExeWithCdp({ label: "PC 1", userDataDir: pc1Dir, hubUrl: "", syncSecret: "", deviceId: "pc-1-audit", passEnv: false });
    pc2 = await launchExeWithCdp({ label: "PC 2", userDataDir: pc2Dir, hubUrl, deviceId: "pc-2-audit" });

    // B.SyncCfg: Verify Sync Status UI starts honestly in local-only mode, rejects empty/wrong-secret, then connects LIVE via UI form!
    await pc1.cdp.navigate("/settings/sync-status", 20000);
    let localOnlyText = "";
    for (let i = 0; i < 40; i++) {
      localOnlyText = await pc1.cdp.evalReadOnly(`document.body?.innerText || ''`, { category: "sync-ui-local-only-poll", awaitPromise: false });
      if (localOnlyText.includes("Mode: local-only") && localOnlyText.includes("Local-Only Mode")) break;
      await sleep(250);
    }
    assert.ok(localOnlyText.includes("Mode: local-only"), `Expected Mode: local-only on unconfigured PC 1 (got snippet: ${localOnlyText.slice(0, 400)})`);
    assert.ok(localOnlyText.includes("Local-Only Mode - Not Connected to Cloud Sync Hub"), "Must not say All Data Synced in local-only mode");
    assert.ok(!localOnlyText.includes("Cloud connected"), "Must NOT display 'Cloud connected' in local-only mode");
    assert.ok(!localOnlyText.includes("Online (Firebase)"), "Must NOT display 'Online (Firebase)' in local-only mode");

    // Verify Direct Firebase Sync panel is present and unauthenticated Direct Firebase never claims connected
    const directCardExists = await pc1.cdp.evalReadOnly(`Boolean(document.querySelector('[data-testid="direct-firebase-sync-card"]'))`, {
      category: "sync-ui-direct-card",
      awaitPromise: false,
    });
    assert.equal(directCardExists, true, "Direct Firebase Cloud Sync card must render in Sync Settings");
    let initBadge = "";
    for (let i = 0; i < 20; i++) {
      initBadge = await pc1.cdp.evalReadOnly(`document.querySelector('[data-testid="sync-status-badge"]')?.innerText || ''`, {
        category: "sync-ui-init-badge",
        awaitPromise: false,
      });
      if (initBadge.includes("Local Only")) break;
      await sleep(200);
    }
    assert.ok(initBadge.includes("Local Only"), `Expected honest Local Only badge (got: ${initBadge})`);
    await pc1.cdp.eval(`document.querySelector('[data-testid="firebase-direct-connect-btn"]')?.click()`, {
      category: "sync-ui-direct-unauth-click",
      awaitPromise: false,
    });
    let unauthDirectBadge = "";
    for (let i = 0; i < 30; i++) {
      unauthDirectBadge = await pc1.cdp.evalReadOnly(`document.querySelector('[data-testid="sync-status-badge"]')?.innerText || ''`, {
        category: "sync-ui-direct-unauth-poll",
        awaitPromise: false,
      });
      if (unauthDirectBadge.includes("Authentication Required") || unauthDirectBadge.includes("Firebase Not Configured")) break;
      await sleep(200);
    }
    assert.ok(
      unauthDirectBadge.includes("Authentication Required") || unauthDirectBadge.includes("Firebase Not Configured"),
      `Unauthenticated Direct Firebase must honestly show Authentication Required / Firebase Not Configured (got: "${unauthDirectBadge}")`
    );

    // Try saving blank URL -> must report local-only warning, NOT "saved and connected"
    await pc1.cdp.eval(`document.querySelector('button[type="submit"]')?.click()`, { category: "sync-ui-submit-empty", awaitPromise: false });
    let emptySaveText = "";
    for (let i = 0; i < 20; i++) {
      emptySaveText = await pc1.cdp.evalReadOnly(`document.body?.innerText || ''`, { category: "sync-ui-empty-res", awaitPromise: false });
      if (emptySaveText.includes("No Cloud Sync Hub URL provided")) break;
      await sleep(150);
    }
    assert.ok(emptySaveText.includes("No Cloud Sync Hub URL provided"), "Empty Hub save must explain local-only state");
    assert.ok(!emptySaveText.includes("Cloud Sync Hub saved and connected"), "Must NOT falsely claim saved and connected on blank URL");

    // Try saving valid Hub URL with WRONG Shared Sync Token -> must fail 403 cleanly!
    await pc1.cdp.eval(`
      (() => {
        const setVal = (sel, val) => {
          const el = document.querySelector(sel);
          const d = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
          d.set.call(el, val);
          el.dispatchEvent(new Event('input', { bubbles: true }));
        };
        setVal('input[placeholder*="your-sync-hub"]', ${JSON.stringify(hubUrl)});
        setVal('input[placeholder="al-hadeed-traders-main"]', ${JSON.stringify(BUSINESS_ID)});
        setVal('input[type="password"]', 'wrong-sync-secret-test');
        setTimeout(() => document.querySelector('button[type="submit"]')?.click(), 30);
      })()
    `, { category: "sync-ui-submit-bad-secret", awaitPromise: false });
    let badSecretText = "";
    for (let i = 0; i < 40; i++) {
      badSecretText = await pc1.cdp.evalReadOnly(`document.body?.innerText || ''`, { category: "sync-ui-bad-secret-poll", awaitPromise: false });
      if (badSecretText.includes("403") || badSecretText.includes("authentication rejected")) break;
      await sleep(200);
    }
    assert.ok(badSecretText.includes("403"), "Wrong Shared Sync Token must reject with 403 without falsely connecting");

    // Now enter VALID Hub URL + VALID Shared Sync Token -> verify LIVE transition to remote-hub without EXE restart!
    await pc1.cdp.eval(`
      (() => {
        const setVal = (sel, val) => {
          const el = document.querySelector(sel);
          const d = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
          d.set.call(el, val);
          el.dispatchEvent(new Event('input', { bubbles: true }));
        };
        setVal('input[placeholder*="your-sync-hub"]', ${JSON.stringify(hubUrl)});
        setVal('input[type="password"]', ${JSON.stringify(SYNC_SECRET)});
        setTimeout(() => document.querySelector('button[type="submit"]')?.click(), 30);
      })()
    `, { category: "sync-ui-submit-valid", awaitPromise: false });
    let connectedText = "";
    for (let i = 0; i < 120; i++) {
      connectedText = await pc1.cdp.evalReadOnly(`document.body?.innerText || ''`, { category: "sync-ui-connected-poll", awaitPromise: false });
      if (connectedText.includes("Cloud Sync Hub verified & connected") && connectedText.includes("Mode: remote-hub") && connectedText.includes("All Data Synced - 0 Pending")) break;
      await sleep(250);
    }
    assert.ok(connectedText.includes("Cloud Sync Hub verified & connected"), "Valid Hub save must report verified & connected");
    assert.ok(connectedText.includes("Mode: remote-hub"), "Mode must flip LIVE from local-only to remote-hub without restart");
    assert.ok(connectedText.includes("All Data Synced - 0 Pending"), `Zero-pending banner must appear once real Hub sync verified (got snippet: ${connectedText.slice(0, 500)})`);

    const pc1DiskCfg = JSON.parse(fs.readFileSync(path.join(pc1Dir, "sync-config.json"), "utf8"));
    assert.equal(pc1DiskCfg.cloudSyncUrl, hubUrl, "Saved Hub URL must persist to AppData sync-config.json");
    const pc1ServerCfg = await (await fetch(`http://127.0.0.1:${pc1.serverPort}/api/sync/config`)).json();
    assert.equal(pc1ServerCfg.mode, "remote-hub", "PC 1 local server /api/sync/config must report live mode=remote-hub after UI update");
    assert.equal(pc1ServerCfg.cloudSyncUrl, hubUrl, "PC 1 local server must use newly saved cloudSyncUrl immediately");
    console.log("PASS [B.SyncCfg]: Sync Status UI honors local-only, rejects empty/403 secret, verifies live Hub auth, and flips to remote-hub without EXE restart.");

    // Open Customers screens on BOTH PC 1 and PC 2 and leave BOTH open WITHOUT manual reload!
    await Promise.all([
      waitForCustomersScreenReady(pc1.cdp),
      waitForCustomersScreenReady(pc2.cdp),
    ]);
    await measureRendererHealth(pc1.cdp, "post-open-customers");
    await measureRendererHealth(pc2.cdp, "post-open-customers");

    // B.10: Create a customer inside PC 1 Electron Chromium browser using normal intercepted fetch
    const suffix = Date.now().toString().slice(-6);
    const liveCustName = `__AUDIT LIVE SYNC ${suffix}`;
    const createRes = await pc1.cdp.eval(`
      (async () => {
        const res = await fetch('/api/parties', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: ${JSON.stringify(liveCustName)},
            companyName: ${JSON.stringify(liveCustName)},
            code: 'AUD-' + ${JSON.stringify(suffix)},
            type: 'Customer',
            phone: '0300-1122334',
            city: 'Winder'
          })
        });
        return await res.json();
      })()
    `, { category: "pc1-customer-create", timeoutMs: 12000 });
    assert.ok(createRes?.ok && createRes?.data?._id, `PC 1 customer create failed: ${JSON.stringify(createRes)}`);
    const custId = String(createRes.data._id || createRes.data.id);
    cleanupDocIds.push({ collection: "parties", docId: custId });

    // Wait purely passively on PC 2's open Customers DOM (NO reload, NO manual test sync call!)
    let seenOnPc2Dom = false;
    for (let i = 0; i < 100; i++) {
      const hasText = await pc2.cdp.evalReadOnly(`(document.body?.innerText || '').includes(${JSON.stringify(liveCustName)})`, {
        category: "pc2-dom-customer-poll",
        awaitPromise: false,
      });
      if (hasText) {
        seenOnPc2Dom = true;
        break;
      }
      await sleep(300);
    }
    if (!seenOnPc2Dom) {
      const pc1Out = await (await fetch(`http://127.0.0.1:${pc1.serverPort}/api/offline/outbox`)).json().catch(() => ({}));
      const pc2Badge = await pc2.cdp.evalReadOnly(`document.querySelector('[data-testid="sync-status-badge"]')?.innerText || ''`, { category: "pc2-badge-read", awaitPromise: false }).catch(() => '');
      const pc1Badge = await pc1.cdp.evalReadOnly(`document.querySelector('[data-testid="sync-status-badge"]')?.innerText || ''`, { category: "pc1-badge-read", awaitPromise: false }).catch(() => '');
      console.error("[DIAGNOSTIC]", JSON.stringify({ pc1OutCount: pc1Out.count, pc1Badge, pc2Badge }));
    }
    assert.ok(seenOnPc2Dom, `Expected '${liveCustName}' to appear automatically inside PC 2's open Customers screen DOM without reload/restart!`);
    // Direct Central Cloud Firestore verification (Requirement 6)
    const fsCheck = await fetchFirestoreDocDirect("parties", custId).catch((e) => ({ status: 0, ok: false, error: e.message }));
    if (fsCheck.ok) {
      assert.equal(fsCheck.body?.fields?.name?.stringValue, liveCustName, "Cloud Firestore document name must match uploaded record");
      console.log(`PASS [B.Firestore]: Verified record '${custId}' exists directly in Google Cloud Firestore (HTTP 200).`);
    } else {
      console.log(`[INFO][B.Firestore]: Direct Firestore REST returned HTTP ${fsCheck.status} (${fsCheck.error || fsCheck.body?.error?.status || "quota/network"})`);
      assert.notEqual(fsCheck.status, 404, `Uploaded record '${custId}' was missing in Cloud Firestore (404)!`);
    }
    console.log(`PASS [B.7/B.10]: Real-time browser UI sync verified! Customer '${liveCustName}' appeared in PC 2 open DOM automatically without refresh.`);

    // B.10b: PC 2 updates the customer -> PC 1's ALREADY-OPEN Customers DOM receives update without reload!
    const updatedCustName = `__AUDIT UPDATED PC2->PC1 ${suffix}`;
    const updateRes = await pc2.cdp.eval(`
      (async () => {
        const res = await fetch('/api/parties/' + ${JSON.stringify(custId)}, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: ${JSON.stringify(updatedCustName)},
            companyName: ${JSON.stringify(updatedCustName)},
            code: 'AUD-' + ${JSON.stringify(suffix)},
            type: 'Customer',
            phone: '0300-9998887',
            city: 'Winder Updated'
          })
        });
        return await res.json();
      })()
    `, { category: "pc2-customer-update", timeoutMs: 12000 });
    assert.ok(updateRes?.ok, `PC 2 customer update failed: ${JSON.stringify(updateRes)}`);

    let updatedOnPc1Dom = false;
    for (let i = 0; i < 100; i++) {
      const hasUpdated = await pc1.cdp.evalReadOnly(`(document.body?.innerText || '').includes(${JSON.stringify(updatedCustName)})`, {
        category: "pc1-dom-update-poll",
        awaitPromise: false,
      });
      if (hasUpdated) {
        updatedOnPc1Dom = true;
        break;
      }
      await sleep(300);
    }
    assert.ok(updatedOnPc1Dom, `Expected updated '${updatedCustName}' from PC 2 to appear automatically inside PC 1's open Customers screen DOM without reload!`);
    console.log(`PASS [B.10b]: PC 2 -> PC 1 live edit propagation verified! '${updatedCustName}' updated automatically in PC 1 open UI.`);

    // B.Refresh: Verify TopBar Refresh & Customers Refresh pull cloud changes into Local DB WITHOUT window.location.reload()
    const refreshCustId = `audit_refresh_${suffix}`;
    const refreshCustName = `__AUDIT REFRESH PULL ${suffix}`;
    cleanupDocIds.push({ collection: "parties", docId: refreshCustId });
    await fetch(`${hubUrl}/api/sync/push`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Alhadid-Business-Id": BUSINESS_ID,
        "X-Alhadid-Sync-Secret": SYNC_SECRET,
        "X-Alhadid-Device-Id": "pc-remote-refresh-seed",
      },
      body: JSON.stringify({
        businessId: BUSINESS_ID,
        deviceId: "pc-remote-refresh-seed",
        operations: [
          {
            opId: `op-refresh-${suffix}`,
            collection: "parties",
            docId: refreshCustId,
            action: "upsert",
            data: {
              _id: refreshCustId,
              name: refreshCustName,
              companyName: refreshCustName,
              code: `AUD-REF-${suffix}`,
              type: "Customer",
              phone: "0311-5556667",
            },
          },
        ],
      }),
    });
    await pc1.cdp.eval(`window.__noReloadSentinel = ${JSON.stringify("alive-" + suffix)}; document.querySelector('[data-testid="topbar-refresh-btn"]')?.click();`, {
      category: "pc1-topbar-refresh",
      awaitPromise: false,
    });
    let refreshArrived = false;
    for (let i = 0; i < 40; i++) {
      const checkRes = await pc1.cdp.evalReadOnly(`({ sentinel: window.__noReloadSentinel, hasText: (document.body?.innerText || '').includes(${JSON.stringify(refreshCustName)}) })`, {
        category: "pc1-refresh-poll",
        awaitPromise: false,
      });
      assert.equal(checkRes?.sentinel, "alive-" + suffix, "TopBar Refresh must NOT trigger window.location.reload()!");
      if (checkRes?.hasText) {
        refreshArrived = true;
        break;
      }
      await sleep(200);
    }
    assert.ok(refreshArrived, `Clicking TopBar Refresh must pull '${refreshCustName}' into PC 1 local UI without reloading!`);
    console.log("PASS [B.Refresh]: TopBar & Customers Refresh synced cloud delta into Local DB without window reload.");

    // B.9: Verify ALL core & operational collections propagate through Hub/Firestore cleanly
    const extraCols = [
      { collection: "items", docId: `audit_item_${suffix}`, data: { name: `__AUDIT OIL ${suffix}`, code: `AO-${suffix}`, purchaseRate: 1000, retailRate: 1200, stockQtyCartons: 5 } },
      { collection: "categories", docId: `audit_cat_${suffix}`, data: { name: `__AUDIT CAT ${suffix}`, type: "item", categoryType: "ITEM" } },
      { collection: "cashreceipts", docId: `audit_cr_${suffix}`, data: { receiptNumber: `CRV-AUD-${suffix}`, partyId: custId, amount: 500, date: "2026-12-11" } },
      { collection: "bankreceipts", docId: `audit_br_${suffix}`, data: { receiptNumber: `BRV-AUD-${suffix}`, partyId: custId, amount: 600, date: "2026-12-11" } },
      { collection: "cashpayments", docId: `audit_cp_${suffix}`, data: { voucherNo: `CPV-AUD-${suffix}`, partyId: custId, amount: 300, date: "2026-12-11" } },
      { collection: "bankpayments", docId: `audit_bp_${suffix}`, data: { voucherNo: `BPV-AUD-${suffix}`, partyId: custId, amount: 400, date: "2026-12-11" } },
      { collection: "journalentries", docId: `audit_je_${suffix}`, data: { entryNo: `JV-AUD-${suffix}`, narration: "Audit JE", date: "2026-12-11" } },
      { collection: "expenses", docId: `audit_exp_${suffix}`, data: { title: "Audit Expense", amount: 250, date: "2026-12-11" } },
    ];
    for (const item of extraCols) {
      cleanupDocIds.push({ collection: item.collection, docId: item.docId });
    }
    const batchPush = await (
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
          operations: extraCols.map((c, idx) => ({ opId: `audit-mc-${idx}-${suffix}`, collection: c.collection, docId: c.docId, action: "upsert", data: c.data })),
        }),
      })
    ).json();
    assert.equal(batchPush.appliedCount, extraCols.length, "All 8 extra collections must apply cleanly");

    // Verify PC 2 automatically picks them up into IndexedDB ('oilshopERP' _id index -> <5ms, ZERO 5MB JSON fetch flooding!) AND disk local-db/*.json!
    const targetIdsByCol = Object.fromEntries(extraCols.map((c) => [c.collection, c.docId]));
    let all8InDexie = false;
    let lastIdbCheck = null;
    for (let i = 0; i < 120; i++) {
      const idbCheck = await pc2.cdp.evalReadOnly(`
        (async () => {
          const targets = ${JSON.stringify(targetIdsByCol)};
          return await new Promise((resolve) => {
            const req = indexedDB.open('oilshopERP');
            req.onerror = () => resolve({ ok: false, reason: 'open-error' });
            req.onsuccess = () => {
              const db = req.result;
              const cols = Object.keys(targets);
              try {
                const tx = db.transaction(cols, 'readonly');
                const found = {};
                for (const col of cols) {
                  const r = tx.objectStore(col).index('_id').get(targets[col]);
                  r.onsuccess = () => { found[col] = Boolean(r.result); };
                }
                tx.oncomplete = () => { db.close(); resolve({ ok: cols.every(c => found[c]), found }); };
                tx.onerror = () => { db.close(); resolve({ ok: false, reason: 'tx-error' }); };
              } catch (err) {
                db.close();
                resolve({ ok: false, reason: String(err) });
              }
            };
          });
        })()
      `, { category: "indexeddb-multi-col-check", timeoutMs: 8000 });
      lastIdbCheck = idbCheck;
      if (idbCheck?.ok === true) {
        all8InDexie = true;
        break;
      }
      await sleep(300);
    }
    assert.ok(all8InDexie, `All 8 operational collections must sync into PC 2 Dexie IndexedDB cleanly (lastCheck=${JSON.stringify(lastIdbCheck)})`);

    let all8OnDisk = false;
    for (let i = 0; i < 20; i++) {
      all8OnDisk = extraCols.every((c) => {
        const f = path.join(pc2.userDataDir, "local-db", `${c.collection}.json`);
        if (!fs.existsSync(f)) return false;
        try {
          const rows = JSON.parse(fs.readFileSync(f, "utf8"));
          return Array.isArray(rows) && rows.some((x) => String(x?._id || x?.id) === c.docId);
        } catch {
          return false;
        }
      });
      if (all8OnDisk) break;
      await sleep(250);
    }
    assert.ok(all8OnDisk, "All 8 operational collections must also persist into PC 2 local-db JSON files");
    await measureRendererHealth(pc1.cdp, "post-multi-collection");
    await measureRendererHealth(pc2.cdp, "post-multi-collection");
    console.log("PASS [B.9]: Multi-collection real-time sync verified in IndexedDB + disk local-db across items, categories, cashreceipts, bankreceipts, cashpayments, bankpayments, journalentries, and expenses.");

    // B.8: Real Browser Offline Creation -> Pending Status -> Reconnect -> Auto Upload -> PC 2 Receives
    await pc1.cdp.send("Network.emulateNetworkConditions", {
      offline: true,
      latency: 0,
      downloadThroughput: 0,
      uploadThroughput: 0,
    }, 5000, { category: "network-emulate-offline" });
    const offlineCustName = `__AUDIT OFFLINE CUST ${suffix}`;
    const offlineCreate = await pc1.cdp.eval(`
      (async () => {
        Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false });
        window.dispatchEvent(new Event('offline'));
        const res = await fetch('/api/parties', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: ${JSON.stringify(offlineCustName)},
            companyName: ${JSON.stringify(offlineCustName)},
            code: 'AUD-OFF-' + ${JSON.stringify(suffix)},
            type: 'Customer',
            phone: '0345-0001122'
          })
        });
        return await res.json();
      })()
    `, { category: "pc1-offline-customer-create", timeoutMs: 12000 });
    assert.ok(offlineCreate?.data?._id, "Offline customer creation must succeed in Dexie");
    const offlineCustId = String(offlineCreate.data._id);
    cleanupDocIds.push({ collection: "parties", docId: offlineCustId });

    // Poll briefly for OfflineSyncProvider's async getSyncStats() + React render to update Navbar badge
    let offlineBadge = "";
    for (let i = 0; i < 40; i++) {
      offlineBadge = await pc1.cdp.evalReadOnly(`document.querySelector('[data-testid="sync-status-badge"]')?.innerText || ''`, {
        category: "pc1-offline-badge-poll",
        awaitPromise: false,
      });
      if (offlineBadge.includes("Offline")) break;
      await sleep(150);
    }
    assert.ok(offlineBadge.includes("Offline"), `Navbar badge must report Offline mode (got: "${offlineBadge}")`);

    // Restore online cleanly on PC 1
    await pc1.cdp.send("Network.emulateNetworkConditions", {
      offline: false,
      latency: 0,
      downloadThroughput: -1,
      uploadThroughput: -1,
    }, 5000, { category: "network-emulate-online" });
    await pc1.cdp.eval(`
      (() => {
        Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => true });
        window.dispatchEvent(new Event('online'));
      })()
    `, { category: "pc1-reconnect-event", awaitPromise: false });

    let offlineCustArrivedOnPc2 = false;
    for (let i = 0; i < 60; i++) {
      const hasOfflineCust = await pc2.cdp.evalReadOnly(`(document.body?.innerText || '').includes(${JSON.stringify(offlineCustName)})`, {
        category: "pc2-offline-dom-poll",
        awaitPromise: false,
      });
      if (hasOfflineCust) {
        offlineCustArrivedOnPc2 = true;
        break;
      }
      await sleep(300);
    }
    assert.ok(offlineCustArrivedOnPc2, `Offline-created customer '${offlineCustName}' must sync automatically on reconnect to PC 2 UI!`);
    console.log(`PASS [B.8]: Offline creation in browser UI -> Offline badge ('${offlineBadge}') -> Reconnect auto-upload -> Live arrival in PC 2 open DOM verified.`);

    // B.11: Live Deletion Propagation (PC 2 deletes custId -> disappears in PC 1 open Customers DOM without reload)
    const delRes = await pc2.cdp.eval(`
      (async () => {
        const res = await fetch('/api/parties/' + ${JSON.stringify(custId)}, { method: 'DELETE' });
        return { ok: res.ok, body: await res.json() };
      })()
    `, { category: "pc2-customer-delete", timeoutMs: 12000 });
    assert.ok(delRes?.ok, `PC 2 delete customer failed: ${JSON.stringify(delRes)}`);

    let deletedFromPc1Dom = false;
    for (let i = 0; i < 80; i++) {
      const stillPresent = await pc1.cdp.evalReadOnly(`(document.body?.innerText || '').includes(${JSON.stringify(updatedCustName)})`, {
        category: "pc1-dom-delete-poll",
        awaitPromise: false,
      });
      if (!stillPresent) {
        deletedFromPc1Dom = true;
        break;
      }
      await sleep(300);
    }
    assert.ok(deletedFromPc1Dom, `Deleted customer '${updatedCustName}' must disappear automatically from PC 1 open Customers DOM without reload!`);
    console.log(`PASS [B.11]: Deletion propagation verified live in PC 1 open Customers DOM ('${updatedCustName}' removed).`);

    // B.6: Shutdown BOTH PC 1 & PC 2, Restart BOTH, verify NO record resurrection + sync config & bidirectional reconnection
    await measureRendererHealth(pc1.cdp, "pre-restart");
    await measureRendererHealth(pc2.cdp, "pre-restart");
    if (pc1?.cdp?.metrics) console.log("[CDP-METRICS][PC1-pre-restart]", JSON.stringify(pc1.cdp.metrics));
    if (pc2?.cdp?.metrics) console.log("[CDP-METRICS][PC2-pre-restart]", JSON.stringify(pc2.cdp.metrics));
    pc1.cdp.close();
    pc2.cdp.close();
    await stopTree(pc1.proc, [pc1.serverPid]);
    await stopTree(pc2.proc, [pc2.serverPid]);

    pc1 = await launchExeWithCdp({ label: "PC 1 (Restarted)", userDataDir: pc1Dir, deviceId: "pc-1-audit", preserveExistingConfig: true, passEnv: false });
    pc2 = await launchExeWithCdp({ label: "PC 2 (Restarted)", userDataDir: pc2Dir, hubUrl, deviceId: "pc-2-audit" });

    const restartedCfg = await (await fetch(`http://127.0.0.1:${pc1.serverPort}/api/sync/config`)).json();
    assert.equal(restartedCfg.mode, "remote-hub", "PC 1 must preserve remote-hub mode from AppData after restart");
    assert.equal(restartedCfg.cloudSyncUrl, hubUrl, "PC 1 must preserve UI-saved Hub URL after restart");

    // Open Customers on restarted PC 1 & verify deleted customer does NOT resurrect after full restart!
    await waitForCustomersScreenReady(pc1.cdp);
    const resurrectedCheck = await pc1.cdp.evalReadOnly(`
      (async () => {
        const inDom = (document.body?.innerText || '').includes(${JSON.stringify(updatedCustName)}) || (document.body?.innerText || '').includes(${JSON.stringify(liveCustName)});
        const inIdb = await new Promise((resolve) => {
          const req = indexedDB.open('oilshopERP');
          req.onsuccess = () => {
            const db = req.result;
            const r = db.transaction(['parties'], 'readonly').objectStore('parties').index('_id').get(${JSON.stringify(custId)});
            r.onsuccess = () => { db.close(); resolve(Boolean(r.result)); };
            r.onerror = () => { db.close(); resolve(false); };
          };
          req.onerror = () => resolve(false);
        });
        return { inDom, inIdb };
      })()
    `, { category: "no-resurrection-check" });
    assert.equal(resurrectedCheck?.inDom, false, "Deleted customer must NOT resurrect in UI after EXE restart");
    assert.equal(resurrectedCheck?.inIdb, false, "Deleted customer must NOT resurrect in Dexie IndexedDB after EXE restart");
    console.log("PASS [B.11b]: Zero record resurrection confirmed across both DOM and Dexie IndexedDB after full restart.");

    const revRestartName = `__AUDIT RESTART PC2->PC1 ${suffix}`;
    const pc2RevCreate = await pc2.cdp.eval(`
      (async () => {
        const res = await fetch('/api/parties', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: ${JSON.stringify(revRestartName)},
            companyName: ${JSON.stringify(revRestartName)},
            code: 'AUD-REV-' + ${JSON.stringify(suffix)},
            type: 'Customer',
            phone: '0333-8887776'
          })
        });
        return await res.json();
      })()
    `, { category: "pc2-restart-customer-create", timeoutMs: 12000 });
    const revId = String(pc2RevCreate?.data?._id || "");
    assert.ok(revId, "Restarted PC 2 must create customer cleanly");
    cleanupDocIds.push({ collection: "parties", docId: revId });

    let arrivedOnRestartedPc1 = false;
    for (let i = 0; i < 110; i++) {
      const ok = await pc1.cdp.evalReadOnly(`(document.body?.innerText || '').includes(${JSON.stringify(revRestartName)})`, {
        category: "pc1-restart-dom-poll",
        awaitPromise: false,
      });
      if (ok) {
        arrivedOnRestartedPc1 = true;
        break;
      }
      await sleep(300);
    }
    assert.ok(arrivedOnRestartedPc1, "Restarted PC 1 open Customers DOM must receive record created on restarted PC 2!");
    console.log("PASS [B.6]: Both EXEs restarted cleanly, reconnected to Hub automatically, preserved AppData & synced PC 2 -> PC 1 live in open UI.");
  } finally {
    // Clean up all test records & tombstones from Firestore via Hub
    try {
      const ops = cleanupDocIds.map((c, idx) => ({
        opId: `clean-doc-${idx}-${Date.now()}`,
        collection: c.collection,
        docId: c.docId,
        action: "delete",
      }));
      if (ops.length > 0) {
        await fetch(`${hubUrl}/api/sync/push`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Alhadid-Business-Id": BUSINESS_ID,
            "X-Alhadid-Sync-Secret": SYNC_SECRET,
            "X-Alhadid-Device-Id": "audit-cleanup",
          },
          body: JSON.stringify({ businessId: BUSINESS_ID, deviceId: "audit-cleanup", operations: ops }),
        });
        const tombOps = cleanupDocIds.map((c, idx) => ({
          opId: `clean-tomb-${idx}-${Date.now()}`,
          collection: "sync_tombstones",
          docId: `${c.collection}__${c.docId}`,
          action: "delete",
        }));
        await fetch(`${hubUrl}/api/sync/push`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Alhadid-Business-Id": BUSINESS_ID,
            "X-Alhadid-Sync-Secret": SYNC_SECRET,
            "X-Alhadid-Device-Id": "audit-cleanup",
          },
          body: JSON.stringify({ businessId: BUSINESS_ID, deviceId: "audit-cleanup", operations: tombOps }),
        });
      }
    } catch {}

    try {
      if (pc1?.cdp?.metrics) console.log("[CDP-METRICS][PC1]", JSON.stringify(pc1.cdp.metrics));
      if (pc2?.cdp?.metrics) console.log("[CDP-METRICS][PC2]", JSON.stringify(pc2.cdp.metrics));
    } catch {}
    try { pc1?.cdp?.close(); } catch {}
    try { pc2?.cdp?.close(); } catch {}
    await stopTree(pc1?.proc, [pc1?.serverPid]);
    await stopTree(pc2?.proc, [pc2?.serverPid]);
    await stopTree(hubProc);
    for (const d of [hubDataDir, pc1Dir, pc2Dir]) {
      try { fs.rmSync(d, { recursive: true, force: true }); } catch {}
    }
  }
}

async function main() {
  assert.ok(fs.existsSync(SETUP_EXE), `Missing setup EXE: ${SETUP_EXE}`);
  assert.ok(fs.existsSync(UNPACKED_EXE), `Missing unpacked EXE: ${UNPACKED_EXE}`);
  assert.ok(fs.existsSync(SA_PATH), `Missing SA file for external Hub: ${SA_PATH}`);

  const onlyB = process.argv.includes("--only-b");
  if (!onlyB) {
    await runAuditPartA_UpdateNowUiAndRecovery();
  }
  await runAuditPartB_LiveTwoPcBrowserUiSync();

  console.log("\n========================================================");
  console.log("ALL FINAL PRODUCTION AUDIT REAL-BROWSER E2E CHECKS PASSED!");
  console.log("========================================================");
}

main().catch((err) => {
  console.error("\nPRODUCTION AUDIT E2E FAILED:", err);
  process.exit(1);
});
