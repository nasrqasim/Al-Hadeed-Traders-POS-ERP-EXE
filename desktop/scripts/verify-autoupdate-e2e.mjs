import fs from "fs";
import path from "path";
import os from "os";
import http from "http";
import crypto from "crypto";
import assert from "node:assert/strict";
import { fileURLToPath } from "url";
import { spawn, spawnSync } from "child_process";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DESKTOP_DIR = path.resolve(__dirname, "..");
const RELEASE_DIR = path.join(DESKTOP_DIR, "release");
const SETUP_EXE = path.join(RELEASE_DIR, "Al-Hadeed-Traders-Setup.exe");
const BLOCKMAP_FILE = path.join(RELEASE_DIR, "Al-Hadeed-Traders-Setup.exe.blockmap");
const UNPACKED_EXE = path.join(RELEASE_DIR, "win-unpacked", "Al Hadeed Traders.exe");

async function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function computeHashes(filePath) {
  const data = fs.readFileSync(filePath);
  const sha512 = crypto.createHash("sha512").update(data).digest("base64");
  const sha256 = crypto.createHash("sha256").update(data).digest("hex");
  return { sha512, sha256, size: data.length };
}

async function stopTree(proc, pids = []) {
  for (const pid of [...pids, proc?.pid].filter(Boolean)) {
    try {
      spawnSync("taskkill", ["/pid", String(pid), "/T", "/F"], { windowsHide: true });
    } catch {}
  }
  await sleep(1000);
}

async function runScenario({
  label,
  sha256Override = null,
  expectError = false,
}) {
  const { sha512, sha256, size } = computeHashes(SETUP_EXE);
  const effectiveSha256 = sha256Override || sha256;

  const manifestJson = JSON.stringify(
    {
      appName: "Al Hadeed Traders",
      appId: "com.alhadeedtraders.erp",
      latestVersion: "1.0.1",
      releaseDate: "2026-12-11T12:00:00.000Z",
      platform: "win32",
      architecture: "x64",
      installerFileName: "Al-Hadeed-Traders-Setup.exe",
      fileSize: size,
      sha256: effectiveSha256,
      sha512,
      signature: { signed: false, status: "NotSigned", signer: null },
      shortReleaseNotes: "Automatic updater & multi-PC Cloud Firestore sync.",
      releaseNotes: "Verified release v1.0.1 with checksum & AppData protection.",
      mandatory: false,
      minSupportedVersion: "1.0.0",
    },
    null,
    2
  );

  const latestYml = [
    "version: 1.0.1",
    "files:",
    "  - url: Al-Hadeed-Traders-Setup.exe",
    `    sha512: ${sha512}`,
    `    size: ${size}`,
    "path: Al-Hadeed-Traders-Setup.exe",
    `sha512: ${sha512}`,
    "releaseDate: '2026-12-11T12:00:00.000Z'",
    "",
  ].join("\n");

  const stats = { manifestRequests: 0, latestRequests: 0, headRequests: 0, fullDownloads: 0, rangeRequests: 0, blockmapRequests: 0 };
  const updaterPendingDir = path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local"), "al-hadeed-traders-desktop-updater", "pending");
  try { fs.rmSync(updaterPendingDir, { recursive: true, force: true }); } catch {}

  const server = http.createServer((req, res) => {
    const reqUrl = (req.url || "").split("?")[0];
    if (reqUrl === "/release-manifest.json") {
      stats.manifestRequests++;
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      res.end(manifestJson);
      return;
    }
    if (reqUrl === "/latest.yml") {
      stats.latestRequests++;
      res.writeHead(200, { "Content-Type": "text/yaml; charset=utf-8" });
      res.end(latestYml);
      return;
    }
    if (reqUrl === "/Al-Hadeed-Traders-Setup.exe") {
      if (req.method === "HEAD") {
        stats.headRequests++;
        res.writeHead(200, {
          "Content-Type": "application/octet-stream",
          "Accept-Ranges": "bytes",
          "Content-Length": String(size),
        });
        res.end();
        return;
      }
      const rangeHeader = req.headers.range;
      if (rangeHeader) {
        stats.rangeRequests++;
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
      stats.fullDownloads++;
      res.writeHead(200, {
        "Content-Type": "application/octet-stream",
        "Accept-Ranges": "bytes",
        "Content-Length": String(size),
      });
      fs.createReadStream(SETUP_EXE).pipe(res);
      return;
    }
    if (reqUrl === "/Al-Hadeed-Traders-Setup.exe.blockmap" && fs.existsSync(BLOCKMAP_FILE)) {
      stats.blockmapRequests++;
      const bmSize = fs.statSync(BLOCKMAP_FILE).size;
      res.writeHead(200, {
        "Content-Type": "application/octet-stream",
        "Content-Length": String(bmSize),
      });
      fs.createReadStream(BLOCKMAP_FILE).pipe(res);
      return;
    }
    res.writeHead(404);
    res.end("Not found");
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address();
  const feedUrl = `http://127.0.0.1:${addr.port}`;
  console.log(`\n=== [${label}] Feed on ${feedUrl} ===`);

  const tempUserDataDir = path.join(os.tmpdir(), `alhadid-autoupdate-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`);
  const localDbDir = path.join(tempUserDataDir, "local-db");
  fs.mkdirSync(localDbDir, { recursive: true });

  const sentinelFile = path.join(localDbDir, "invoices.json");
  fs.writeFileSync(
    sentinelFile,
    JSON.stringify([{ _id: "AUTOUPDATE-SENTINEL-999", invoiceNo: "SI-SENTINEL-999", totalAmount: 9999 }]),
    "utf8"
  );

  fs.writeFileSync(
    path.join(tempUserDataDir, "update-config.json"),
    JSON.stringify({ feedUrl }, null, 2),
    "utf8"
  );

  let proc = null;
  let serverPid = null;

  try {
    proc = spawn(UNPACKED_EXE, [`--user-data-dir=${tempUserDataDir}`, "--verify-updater"], {
      detached: false,
      stdio: "ignore",
      windowsHide: true,
    });

    const updaterStatusPath = path.join(tempUserDataDir, "updater-status.json");
    const runtimeStatusPath = path.join(tempUserDataDir, "runtime-status.json");
    const deadline = Date.now() + 90000;
    let finalUpdaterState = null;

    while (Date.now() < deadline) {
      if (fs.existsSync(runtimeStatusPath)) {
        try {
          const rt = JSON.parse(fs.readFileSync(runtimeStatusPath, "utf8"));
          if (rt?.pid) serverPid = rt.pid;
        } catch {}
      }
      if (fs.existsSync(updaterStatusPath)) {
        try {
          const st = JSON.parse(fs.readFileSync(updaterStatusPath, "utf8"));
          if (st?.state === "update-downloaded" || st?.state === "error") {
            finalUpdaterState = st;
            break;
          }
        } catch {}
      }
      await sleep(500);
    }

    assert.ok(finalUpdaterState, `[${label}] Timed out waiting for updater final state`);
    assert.ok(stats.manifestRequests >= 1, `[${label}] release-manifest.json must have been fetched`);
    assert.ok(stats.latestRequests >= 1, `[${label}] latest.yml must have been fetched`);

    if (expectError) {
      assert.equal(finalUpdaterState.state, "error", `[${label}] Corrupt SHA-256 must fail verification safely`);
      assert.equal(finalUpdaterState.downloadedVersion, null, `[${label}] Rejected package must NOT be staged`);
      assert.ok(String(finalUpdaterState.error || "").includes("SHA-256 mismatch"), `Expected SHA-256 mismatch error, got: ${finalUpdaterState.error}`);
      console.log(`PASS [${label}]: Tampered SHA-256 rejected safely (${finalUpdaterState.error})`);
    } else {
      assert.equal(finalUpdaterState.state, "update-downloaded");
      assert.equal(finalUpdaterState.downloadedVersion, "1.0.1");
      assert.equal(finalUpdaterState.verifiedSha256, sha256);
      assert.equal(finalUpdaterState.shortReleaseNotes, "Automatic updater & multi-PC Cloud Firestore sync.");
      console.log(`PASS [${label}]: Downloaded v${finalUpdaterState.downloadedVersion}, verified SHA-256=${finalUpdaterState.verifiedSha256}`);
      console.log(`PASS [${label}]: Feed telemetry (manifest=${stats.manifestRequests}, latest.yml=${stats.latestRequests}, range=${stats.rangeRequests}, full=${stats.fullDownloads})`);
    }

    const sentinelAfter = fs.readFileSync(sentinelFile, "utf8");
    assert.ok(sentinelAfter.includes("AUTOUPDATE-SENTINEL-999"), `[${label}] Existing AppData sentinel record must stay 100% intact`);
    console.log(`PASS [${label}]: AppData local-db sentinel preserved 100% intact.`);
  } finally {
    await stopTree(proc, [serverPid]);
    await new Promise((r) => server.close(r));
    try { fs.rmSync(tempUserDataDir, { recursive: true, force: true }); } catch {}
    try { fs.rmSync(updaterPendingDir, { recursive: true, force: true }); } catch {}
  }
}

async function main() {
  assert.ok(fs.existsSync(SETUP_EXE), `Missing setup EXE: ${SETUP_EXE}`);
  assert.ok(fs.existsSync(UNPACKED_EXE), `Missing unpacked EXE: ${UNPACKED_EXE}`);

  await runScenario({ label: "Scenario 1: Valid Manifest + SHA-256 + Update Staging", expectError: false });
  await runScenario({ label: "Scenario 2: Mismatched SHA-256 Rejection & Rollback", sha256Override: "0".repeat(64), expectError: true });

  console.log("\nALL AUTO-UPDATER E2E TESTS PASSED!");
}

main().catch((err) => {
  console.error("\nAUTO-UPDATER E2E TEST FAILED:", err);
  process.exit(1);
});
