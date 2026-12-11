const { app, BrowserWindow, Menu, shell, ipcMain, session, dialog } = require("electron");
const path = require("path");
const fs = require("fs");
const net = require("net");
const http = require("http");
const https = require("https");
const crypto = require("crypto");
const { spawn, spawnSync } = require("child_process");
let autoUpdater = null;
try {
  ({ autoUpdater } = require("electron-updater"));
} catch (err) {
  console.warn("[Updater] electron-updater unavailable:", err?.message || err);
}

// Allow isolated test profile via --user-data-dir=... without colliding with real shop profile
const customUserDataArg = process.argv.find((a) => a.startsWith("--user-data-dir="));
if (customUserDataArg) {
  const customDir = customUserDataArg.slice("--user-data-dir=".length).trim();
  if (customDir) {
    app.setPath("userData", path.resolve(customDir));
  }
}

const isVerifyUpdater = process.argv.includes("--verify-updater");

const gotSingleLock = app.requestSingleInstanceLock();
if (!gotSingleLock) {
  app.quit();
}

let mainWindow = null;
let serverProcess = null;
let serverPort = 34711;
let isQuitting = false;
let logStream = null;
let updateCheckInFlight = false;
let manualCheckRequested = false;
let manualShowDialog = false;
let lastNetworkCheckAt = 0;
let periodicCheckTimer = null;
let directDownloadedSetupPath = null;
let manifestSignatureExpectation = null;
let lastUserConfig = null;
let updateState = {
  state: "idle",
  currentVersion: app.getVersion(),
  availableVersion: null,
  downloadedVersion: null,
  releaseDate: null,
  shortReleaseNotes: null,
  releaseNotes: null,
  downloadUrl: null,
  expectedSha256: null,
  verifiedSha256: null,
  signatureStatus: null,
  mandatory: false,
  minSupportedVersion: null,
  dismissedVersion: null,
  progress: null,
  lastCheckedAt: null,
  feedUrl: null,
  verifiedBackupDir: null,
  updateJustCompleted: null,
  error: null,
};

function parseSemver(ver) {
  const cleaned = String(ver || "0.0.0").trim().replace(/^v/i, "");
  const [core, pre = ""] = cleaned.split("-", 2);
  const parts = core.split(".").map((n) => Number.parseInt(n, 10) || 0);
  return {
    major: parts[0] || 0,
    minor: parts[1] || 0,
    patch: parts[2] || 0,
    pre,
  };
}

function compareSemver(a, b) {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (pa.major !== pb.major) return pa.major > pb.major ? 1 : -1;
  if (pa.minor !== pb.minor) return pa.minor > pb.minor ? 1 : -1;
  if (pa.patch !== pb.patch) return pa.patch > pb.patch ? 1 : -1;
  if (pa.pre === pb.pre) return 0;
  if (!pa.pre) return 1;
  if (!pb.pre) return -1;
  return pa.pre > pb.pre ? 1 : -1;
}

function copyDirSyncSafe(src, dest) {
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    if (entry.isDirectory()) copyDirSyncSafe(s, d);
    else if (entry.isFile()) fs.copyFileSync(s, d);
  }
}

function createPreUpdateBackup(userDataDir, fromVersion, targetVersion) {
  const safeTarget = String(targetVersion || "next").replace(/[^0-9A-Za-z._-]/g, "_");
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const backupDir = path.join(userDataDir, "db-backups", `pre-update-v${fromVersion}-to-v${safeTarget}-${stamp}`);
  fs.mkdirSync(backupDir, { recursive: true });

  const localDbDir = path.join(userDataDir, "local-db");
  if (fs.existsSync(localDbDir)) {
    copyDirSyncSafe(localDbDir, path.join(backupDir, "local-db"));
  }
  for (const cfgFile of ["sync-config.json", "device-id.txt", "update-config.json"]) {
    const src = path.join(userDataDir, cfgFile);
    if (fs.existsSync(src)) {
      fs.copyFileSync(src, path.join(backupDir, cfgFile));
    }
  }

  const pendingPath = path.join(userDataDir, "pending-update-verification.json");
  fs.writeFileSync(
    pendingPath,
    JSON.stringify(
      {
        fromVersion,
        targetVersion: String(targetVersion || ""),
        backupDir,
        createdAt: new Date().toISOString(),
      },
      null,
      2
    ),
    "utf8"
  );
  return backupDir;
}

function readOrInitSyncConfig(userDataDir, deviceId) {
  const cfgPath = path.join(userDataDir, "sync-config.json");
  const envHubUrl = (process.env.ALHADID_CLOUD_SYNC_URL || "").trim();
  const envBusinessId = (process.env.ALHADID_BUSINESS_ID || "").trim();
  const defaults = {
    cloudSyncUrl: envHubUrl,
    businessId: envBusinessId || "al-hadeed-traders-main",
    deviceId,
    syncSecretToken: (process.env.ALHADID_SYNC_SECRET || "").trim(),
    autoSyncEnabled: true,
    syncTransport: (process.env.ALHADID_SYNC_TRANSPORT || "auto").trim(),
    firebaseDirectEnabled: process.env.ALHADID_FIREBASE_DIRECT === "1",
    updatedAt: new Date().toISOString(),
  };

  try {
    if (fs.existsSync(cfgPath)) {
      const existing = JSON.parse(fs.readFileSync(cfgPath, "utf8"));
      return {
        ...defaults,
        ...existing,
        cloudSyncUrl: envHubUrl || String(existing.cloudSyncUrl || "").trim(),
        businessId: envBusinessId || String(existing.businessId || "al-hadeed-traders-main"),
        deviceId,
      };
    }
  } catch {}

  try {
    fs.writeFileSync(cfgPath, JSON.stringify(defaults, null, 2), "utf8");
  } catch {}
  return defaults;
}

function getRuntimeDir() {
  return app.isPackaged
    ? path.join(process.resourcesPath, "runtime")
    : path.join(__dirname, "runtime");
}

function ensureUserDataSetup() {
  const userDataDir = app.getPath("userData");
  const localDbDir = path.join(userDataDir, "local-db");
  const logsDir = path.join(userDataDir, "logs");

  fs.mkdirSync(localDbDir, { recursive: true });
  fs.mkdirSync(logsDir, { recursive: true });

  const secretPath = path.join(userDataDir, "runtime-secret.key");
  let nextAuthSecret = "";
  try {
    if (fs.existsSync(secretPath)) {
      nextAuthSecret = fs.readFileSync(secretPath, "utf8").trim();
    }
    if (!nextAuthSecret || nextAuthSecret.length < 32) {
      nextAuthSecret = crypto.randomBytes(32).toString("hex");
      fs.writeFileSync(secretPath, nextAuthSecret, { encoding: "utf8", mode: 0o600 });
    }
  } catch {
    nextAuthSecret = crypto.randomBytes(32).toString("hex");
  }

  // Optional external credential file provided by operator on their PC (never bundled in EXE)
  const externalSaPath = path.join(userDataDir, "firebase-service-account.json");
  const hasExternalSa = fs.existsSync(externalSaPath);

  // Persistent stable per-device identifier (survives updates & restarts)
  const deviceIdPath = path.join(userDataDir, "device-id.txt");
  let deviceId = "";
  try {
    if (fs.existsSync(deviceIdPath)) {
      deviceId = fs.readFileSync(deviceIdPath, "utf8").trim();
    }
    if (!deviceId) {
      deviceId = `pc-${crypto.randomBytes(6).toString("hex")}`;
      fs.writeFileSync(deviceIdPath, deviceId, "utf8");
    }
  } catch {
    deviceId = `pc-${crypto.randomBytes(6).toString("hex")}`;
  }

  const syncConfig = readOrInitSyncConfig(userDataDir, deviceId);

  // Verify post-update version transition without touching local-db
  try {
    const pendingPath = path.join(userDataDir, "pending-update-verification.json");
    if (fs.existsSync(pendingPath)) {
      const pending = JSON.parse(fs.readFileSync(pendingPath, "utf8"));
      const currentVer = app.getVersion();
      if (pending?.targetVersion && compareSemver(currentVer, pending.targetVersion) >= 0) {
        updateState.updateJustCompleted = {
          fromVersion: pending.fromVersion,
          toVersion: currentVer,
          verifiedAt: new Date().toISOString(),
          backupDir: pending.backupDir || null,
          dataPreserved: fs.existsSync(localDbDir),
        };
        try {
          fs.unlinkSync(pendingPath);
        } catch {}
      }
    }
  } catch {}

  const logFile = path.join(logsDir, "desktop-server.log");
  try {
    logStream = fs.createWriteStream(logFile, { flags: "a" });
    logStream.write(`\n=== [${new Date().toISOString()}] Desktop ERP Startup (v${app.getVersion()}, device=${deviceId}) ===\n`);
  } catch {
    logStream = null;
  }

  lastUserConfig = {
    userDataDir,
    localDbDir,
    logsDir,
    nextAuthSecret,
    externalSaPath: hasExternalSa ? externalSaPath : "",
    deviceId,
    syncConfig,
  };
  return lastUserConfig;
}

function findAvailablePort(preferredPort = 34711) {
  return new Promise((resolve) => {
    const tryPort = (portToTry) => {
      const srv = net.createServer();
      srv.unref();
      srv.on("error", () => {
        if (portToTry !== 0) {
          tryPort(0);
        } else {
          resolve(34711);
        }
      });
      srv.listen(portToTry, "127.0.0.1", () => {
        const addr = srv.address();
        const chosen = typeof addr === "object" && addr ? addr.port : preferredPort;
        srv.close(() => resolve(chosen));
      });
    };
    tryPort(preferredPort);
  });
}

function waitForLocalServer(port, timeoutMs = 30000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const check = () => {
      if (Date.now() - start > timeoutMs) {
        return reject(new Error("Timed out waiting for local ERP server to start."));
      }
      const req = http.get(
        { host: "127.0.0.1", port, path: "/login", timeout: 1500 },
        (res) => {
          res.resume();
          if (res.statusCode && res.statusCode < 500) {
            return resolve();
          }
          setTimeout(check, 150);
        }
      );
      req.on("error", () => setTimeout(check, 150));
      req.on("timeout", () => {
        req.destroy();
        setTimeout(check, 150);
      });
    };
    check();
  });
}

function stopLocalServer() {
  if (!serverProcess) return;
  try {
    const pid = serverProcess.pid;
    serverProcess.kill("SIGTERM");
    if (process.platform === "win32" && pid) {
      setTimeout(() => {
        try {
          spawn("taskkill", ["/pid", String(pid), "/T", "/F"], { windowsHide: true });
        } catch {}
      }, 600);
    }
  } catch {}
  serverProcess = null;
}

function startLocalServer(port, userConfig) {
  const runtimeDir = getRuntimeDir();
  const serverEntry = path.join(runtimeDir, "server.js");

  if (!fs.existsSync(serverEntry)) {
    throw new Error(`Bundled Next.js standalone server not found at: ${serverEntry}`);
  }

  // Build strict sanitized env (explicitly omit cloud/Vercel/Admin secrets)
  const cleanEnv = { ...process.env };
  delete cleanEnv.FIREBASE_PRIVATE_KEY;
  delete cleanEnv.FIREBASE_CLIENT_EMAIL;
  delete cleanEnv.MONGODB_URI;
  delete cleanEnv.WHATSAPP_ACCESS_TOKEN;
  delete cleanEnv.GOOGLE_APPLICATION_CREDENTIALS;

  const childEnv = {
    ...cleanEnv,
    ELECTRON_RUN_AS_NODE: "1",
    NODE_ENV: "production",
    PORT: String(port),
    HOSTNAME: "127.0.0.1",
    NEXTAUTH_URL: `http://127.0.0.1:${port}`,
    NEXTAUTH_SECRET: userConfig.nextAuthSecret,
    ALHADID_DESKTOP_MODE: "1",
    ALHADID_DATA_DIR: userConfig.userDataDir,
    ALHADID_DEVICE_ID: userConfig.deviceId,
    ALHADID_BUSINESS_ID: userConfig.syncConfig?.businessId || "al-hadeed-traders-main",
    ALHADID_CLOUD_SYNC_URL: userConfig.syncConfig?.cloudSyncUrl || "",
    ALHADID_SYNC_SECRET: userConfig.syncConfig?.syncSecretToken || "",
    ALHADID_OFFLINE_ONLY: userConfig.externalSaPath ? "0" : "1",
    ...(userConfig.externalSaPath ? { FIREBASE_SERVICE_ACCOUNT_PATH: userConfig.externalSaPath } : {}),
  };

  serverProcess = spawn(process.execPath, [serverEntry], {
    cwd: runtimeDir,
    env: childEnv,
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });

  if (serverProcess.stdout) {
    serverProcess.stdout.on("data", (chunk) => {
      if (logStream) logStream.write(chunk);
    });
  }
  if (serverProcess.stderr) {
    serverProcess.stderr.on("data", (chunk) => {
      if (logStream) logStream.write(chunk);
    });
  }
  serverProcess.on("exit", (code) => {
    if (logStream) logStream.write(`[Server Exited] code=${code}\n`);
    if (!isQuitting && mainWindow && !mainWindow.isDestroyed()) {
      dialog.showErrorBox(
        "Al Hadeed Traders ERP - Server Stopped",
        `The local ERP engine stopped unexpectedly (exit code ${code}). Please restart the application.\nLogs: ${userConfig.logsDir}`
      );
    }
  });
}

function buildAppMenu() {
  const template = [
    {
      label: "Al Hadeed ERP",
      submenu: [
        { label: "Dashboard", accelerator: "Alt+Home", click: () => mainWindow?.loadURL(`http://127.0.0.1:${serverPort}/dashboard`) },
        { label: "Sync Status", click: () => mainWindow?.loadURL(`http://127.0.0.1:${serverPort}/settings/sync-status`) },
        { type: "separator" },
        { label: "Check for Software Updates...", click: () => triggerUpdateCheck({ manual: true, showDialog: true }) },
        { label: "Open Local Data Folder", click: () => shell.openPath(app.getPath("userData")) },
        { type: "separator" },
        { label: "Print Page", accelerator: "CmdOrCtrl+P", click: () => mainWindow?.webContents.print() },
        { type: "separator" },
        { role: "quit", label: "Exit" },
      ],
    },
    {
      label: "Edit",
      submenu: [
        { role: "undo" },
        { role: "redo" },
        { type: "separator" },
        { role: "cut" },
        { role: "copy" },
        { role: "paste" },
        { role: "selectAll" },
      ],
    },
    {
      label: "View",
      submenu: [
        { label: "Back", accelerator: "Alt+Left", click: () => mainWindow?.webContents.canGoBack() && mainWindow.webContents.goBack() },
        { label: "Forward", accelerator: "Alt+Right", click: () => mainWindow?.webContents.canGoForward() && mainWindow.webContents.goForward() },
        { type: "separator" },
        { role: "reload" },
        { role: "forceReload" },
        { type: "separator" },
        { role: "resetZoom" },
        { role: "zoomIn" },
        { role: "zoomOut" },
        { type: "separator" },
        { role: "togglefullscreen" },
        { role: "toggleDevTools" },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createMainWindow() {
  const iconPng = path.join(__dirname, "assets", "icon.png");
  mainWindow = new BrowserWindow({
    width: 1380,
    height: 860,
    minWidth: 1024,
    minHeight: 680,
    title: "Al Hadeed Traders - Oil Shop ERP",
    icon: fs.existsSync(iconPng) ? iconPng : undefined,
    show: true,
    backgroundColor: "#0f172a",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  mainWindow.loadFile(path.join(__dirname, "loading.html"));
  mainWindow.maximize();

  // Grant clipboard read/write for WhatsApp invoice image copying
  session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => {
    if (permission === "clipboard-read" || permission === "clipboard-sanitized-write" || permission === "notifications") {
      callback(true);
    } else {
      callback(false);
    }
  });

  // Patch window.prompt inside renderer world after every load
  mainWindow.webContents.on("did-finish-load", () => {
    mainWindow?.webContents.executeJavaScript(`
      (function () {
        if (typeof window.__electronPromptSync === "function") {
          window.prompt = function (message, defaultValue) {
            return window.__electronPromptSync(message, defaultValue);
          };
        }
      })();
    `).catch(() => {});
  });

  // Handle popups: internal print/blank previews stay inside Electron; WhatsApp / external links open OS browser
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    const lowerUrl = String(url || "").toLowerCase();
    const isLocalOrigin = lowerUrl.startsWith(`http://127.0.0.1:${serverPort}`) || lowerUrl.startsWith("about:blank") || lowerUrl === "";
    if (!isLocalOrigin && (lowerUrl.startsWith("http://") || lowerUrl.startsWith("https://"))) {
      shell.openExternal(url);
      return { action: "deny" };
    }
    return {
      action: "allow",
      overrideBrowserWindowOptions: {
        width: 1120,
        height: 800,
        autoHideMenuBar: true,
        webPreferences: {
          contextIsolation: true,
          nodeIntegration: false,
        },
      },
    };
  });

  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

// IPC: Synchronous prompt dialog for Supervisor PIN / edit modals
ipcMain.on("desktop:prompt", (event, args) => {
  const message = String(args?.message || "Enter value:");
  const defaultValue = String(args?.defaultValue || "");
  let resolved = false;

  const promptWin = new BrowserWindow({
    parent: mainWindow || undefined,
    modal: Boolean(mainWindow),
    width: 420,
    height: 210,
    resizable: false,
    minimizable: false,
    maximizable: false,
    autoHideMenuBar: true,
    title: "Al Hadeed Traders ERP",
    backgroundColor: "#0f172a",
    webPreferences: {
      preload: path.join(__dirname, "prompt-preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  const finish = (val) => {
    if (resolved) return;
    resolved = true;
    ipcMain.removeAllListeners("desktop:prompt-response");
    event.returnValue = val;
    if (!promptWin.isDestroyed()) promptWin.close();
  };

  ipcMain.once("desktop:prompt-response", (_evt, payload) => {
    finish(payload?.cancelled ? null : payload?.value ?? "");
  });

  promptWin.on("closed", () => {
    finish(null);
  });

  promptWin.loadFile(path.join(__dirname, "prompt.html"), {
    query: { message, defaultValue },
  });
});

ipcMain.on("desktop:open-external", (_evt, url) => {
  if (typeof url === "string" && (url.startsWith("https://") || url.startsWith("http://"))) {
    shell.openExternal(url);
  }
});

ipcMain.on("desktop:open-data-dir", () => {
  shell.openPath(app.getPath("userData"));
});

ipcMain.handle("desktop:app-info", () => ({
  version: app.getVersion(),
  userDataDir: app.getPath("userData"),
  localDbDir: path.join(app.getPath("userData"), "local-db"),
  deviceId: lastUserConfig?.deviceId || null,
  syncConfig: lastUserConfig?.syncConfig || null,
  port: serverPort,
  offlineOnly: !lastUserConfig?.externalSaPath,
  updater: updateState,
}));

ipcMain.handle("desktop:update-status", () => updateState);

ipcMain.handle("desktop:check-updates", async (_evt, opts = {}) => {
  return triggerUpdateCheck({ manual: true, showDialog: Boolean(opts?.showDialog) });
});

ipcMain.handle("desktop:dismiss-update", (_evt, version) => {
  writeUpdaterStatus({ dismissedVersion: version || updateState.availableVersion });
  return { ok: true, state: updateState };
});

ipcMain.handle("desktop:network-online", async () => {
  const now = Date.now();
  if (now - lastNetworkCheckAt < 60000) {
    return { ok: true, throttled: true, state: updateState };
  }
  lastNetworkCheckAt = now;
  return triggerUpdateCheck({ manual: false, showDialog: false });
});

ipcMain.handle("desktop:get-sync-config", () => {
  const userDataDir = app.getPath("userData");
  const deviceId = lastUserConfig?.deviceId || "pc-local";
  const cfg = readOrInitSyncConfig(userDataDir, deviceId);
  if (lastUserConfig) lastUserConfig.syncConfig = cfg;
  return cfg;
});

ipcMain.handle("desktop:set-sync-config", (_evt, nextCfg = {}) => {
  const userDataDir = app.getPath("userData");
  const deviceId = lastUserConfig?.deviceId || "pc-local";
  const current = readOrInitSyncConfig(userDataDir, deviceId);
  const merged = {
    ...current,
    ...(typeof nextCfg.cloudSyncUrl === "string" ? { cloudSyncUrl: nextCfg.cloudSyncUrl.trim().replace(/\/+$/, "") } : {}),
    ...(typeof nextCfg.businessId === "string" && nextCfg.businessId.trim() ? { businessId: nextCfg.businessId.trim() } : {}),
    ...(typeof nextCfg.syncSecretToken === "string" ? { syncSecretToken: nextCfg.syncSecretToken.trim() } : {}),
    ...(typeof nextCfg.autoSyncEnabled === "boolean" ? { autoSyncEnabled: nextCfg.autoSyncEnabled } : {}),
    ...(typeof nextCfg.syncTransport === "string" ? { syncTransport: nextCfg.syncTransport.trim() } : {}),
    ...(typeof nextCfg.firebaseDirectEnabled === "boolean" ? { firebaseDirectEnabled: nextCfg.firebaseDirectEnabled } : {}),
    deviceId,
    updatedAt: new Date().toISOString(),
  };
  const cfgPath = path.join(userDataDir, "sync-config.json");
  const tmpPath = cfgPath + ".tmp";
  fs.writeFileSync(tmpPath, JSON.stringify(merged, null, 2), "utf8");
  fs.renameSync(tmpPath, cfgPath);
  if (lastUserConfig) lastUserConfig.syncConfig = merged;
  return { ok: true, config: merged };
});

ipcMain.handle("desktop:download-update", async () => {
  return downloadAvailableUpdate();
});

ipcMain.handle("desktop:install-update", () => {
  const targetVer = updateState.downloadedVersion || updateState.availableVersion;
  if (!targetVer) {
    return { ok: false, reason: "no-downloaded-update" };
  }
  try {
    const userDataDir = app.getPath("userData");
    const backupDir = createPreUpdateBackup(userDataDir, app.getVersion(), targetVer);
    writeUpdaterStatus({ verifiedBackupDir: backupDir });
  } catch (err) {
    return { ok: false, reason: `pre-update-backup-failed: ${err?.message || err}` };
  }

  if (directDownloadedSetupPath && fs.existsSync(directDownloadedSetupPath)) {
    const setupPath = directDownloadedSetupPath;
    setImmediate(() => {
      isQuitting = true;
      const args = isVerifyUpdater ? ["/S"] : [];
      try {
        const child = spawn(setupPath, args, {
          detached: true,
          stdio: "ignore",
          windowsHide: isVerifyUpdater,
        });
        child.unref();
      } catch (err) {
        writeUpdaterLog("ERROR", `Failed to launch setup installer: ${err?.message || err}`);
      }
      app.quit();
    });
    return { ok: true, method: "direct-installer" };
  }

  if (autoUpdater && updateState.downloadedVersion) {
    setImmediate(() => {
      isQuitting = true;
      autoUpdater.quitAndInstall();
    });
    return { ok: true, method: "electron-updater" };
  }
  return { ok: false, reason: "no-downloaded-update" };
});

function writeUpdaterLog(level, message) {
  const line = `[Updater:${level}] ${typeof message === "string" ? message : JSON.stringify(message)}\n`;
  if (logStream) {
    try {
      logStream.write(line);
    } catch {}
  }
}

function writeUpdaterStatus(patch) {
  updateState = { ...updateState, ...patch, currentVersion: app.getVersion() };
  try {
    const statusPath = path.join(app.getPath("userData"), "updater-status.json");
    const tmpPath = statusPath + ".tmp";
    fs.writeFileSync(tmpPath, JSON.stringify(updateState, null, 2), "utf8");
    fs.renameSync(tmpPath, statusPath);
  } catch (err) {
    writeUpdaterLog("WARN", `Failed to persist updater status: ${err?.message || err}`);
  }
  if (mainWindow && !mainWindow.isDestroyed()) {
    try {
      mainWindow.webContents.send("desktop:update-status-changed", updateState);
    } catch {}
  }
}

function resolveManifestUrl(customFeedUrl) {
  if (customFeedUrl) {
    if (customFeedUrl.endsWith(".json")) return customFeedUrl;
    return `${customFeedUrl.replace(/\/+$/, "")}/release-manifest.json`;
  }
  return "https://github.com/nasrqasim/Al-Hadeed-Traders-POS-ERP-EXE/releases/latest/download/release-manifest.json";
}

function httpGetBuffer(urlString, timeoutMs = 10000, redirectsLeft = 4, onProgress = null) {
  return new Promise((resolve, reject) => {
    let parsed;
    try {
      parsed = new URL(urlString);
    } catch (e) {
      reject(e);
      return;
    }
    const client = parsed.protocol === "https:" ? https : http;
    const req = client.get(
      parsed,
      {
        family: 4,
        headers: {
          "User-Agent": `Al-Hadeed-Traders-ERP/${app.getVersion()}`,
          Accept: "application/json,application/octet-stream,*/*",
        },
        timeout: timeoutMs,
      },
      (res) => {
        if ([301, 302, 303, 307, 308].includes(res.statusCode || 0) && res.headers.location && redirectsLeft > 0) {
          res.resume();
          const nextUrl = new URL(res.headers.location, parsed).toString();
          httpGetBuffer(nextUrl, timeoutMs, redirectsLeft - 1, onProgress).then(resolve, reject);
          return;
        }
        if ((res.statusCode || 500) >= 400) {
          res.resume();
          reject(new Error(`HTTP ${res.statusCode} for ${urlString}`));
          return;
        }
        const total = Number(res.headers["content-length"] || 0);
        let transferred = 0;
        const chunks = [];
        res.on("data", (chunk) => {
          chunks.push(chunk);
          transferred += chunk.length;
          if (typeof onProgress === "function") {
            onProgress(transferred, total);
          }
        });
        res.on("end", () => resolve(Buffer.concat(chunks)));
        res.on("error", reject);
      }
    );
    req.on("timeout", () => {
      req.destroy(new Error(`Request timeout (${timeoutMs}ms): ${urlString}`));
    });
    req.on("error", reject);
  });
}

function downloadFileWithProgress(urlString, destPartPath, timeoutMs = 120000, redirectsLeft = 4, onProgress = null) {
  return new Promise((resolve, reject) => {
    let parsed;
    try {
      parsed = new URL(urlString);
    } catch (e) {
      reject(e);
      return;
    }
    const client = parsed.protocol === "https:" ? https : http;
    const req = client.get(
      parsed,
      {
        family: 4,
        headers: { "User-Agent": `Al-Hadeed-Traders-ERP/${app.getVersion()}` },
        timeout: timeoutMs,
      },
      (res) => {
        if ([301, 302, 303, 307, 308].includes(res.statusCode || 0) && res.headers.location && redirectsLeft > 0) {
          res.resume();
          const nextUrl = new URL(res.headers.location, parsed).toString();
          downloadFileWithProgress(nextUrl, destPartPath, timeoutMs, redirectsLeft - 1, onProgress).then(resolve, reject);
          return;
        }
        if ((res.statusCode || 500) >= 400) {
          res.resume();
          reject(new Error(`HTTP ${res.statusCode} downloading installer`));
          return;
        }
        const total = Number(res.headers["content-length"] || 0);
        let transferred = 0;
        const startedAt = Date.now();
        fs.mkdirSync(path.dirname(destPartPath), { recursive: true });
        const ws = fs.createWriteStream(destPartPath);
        res.on("data", (chunk) => {
          transferred += chunk.length;
          if (typeof onProgress === "function") {
            const elapsedSec = Math.max(0.05, (Date.now() - startedAt) / 1000);
            onProgress({
              percent: total > 0 ? Math.min(100, Math.round((transferred / total) * 100)) : 0,
              transferred,
              total,
              bytesPerSecond: Math.round(transferred / elapsedSec),
            });
          }
        });
        res.pipe(ws);
        ws.on("finish", () => ws.close(() => resolve(destPartPath)));
        ws.on("error", reject);
        res.on("error", reject);
      }
    );
    req.on("timeout", () => req.destroy(new Error("Installer download timed out")));
    req.on("error", reject);
  });
}

function verifyDownloadedPackage(filePath, expectedSha256, signatureExpectation) {
  if (!filePath || !fs.existsSync(filePath)) {
    throw new Error("Downloaded installer file is missing.");
  }
  const stat = fs.statSync(filePath);
  if (stat.size < 1024) {
    throw new Error(`Downloaded installer is invalid/truncated (${stat.size} bytes).`);
  }

  // Verify PE/DOS 'MZ' executable header
  const headerFd = fs.openSync(filePath, "r");
  const headerBuf = Buffer.alloc(2);
  fs.readSync(headerFd, headerBuf, 0, 2, 0);
  fs.closeSync(headerFd);
  if (headerBuf[0] !== 0x4d || headerBuf[1] !== 0x5a) {
    throw new Error("Downloaded file is not a valid Windows executable (missing PE MZ header).");
  }

  // Verify exact SHA-256 checksum
  const hash = crypto.createHash("sha256");
  const fd = fs.openSync(filePath, "r");
  const buf = Buffer.alloc(1024 * 1024);
  let bytesRead = 0;
  try {
    while ((bytesRead = fs.readSync(fd, buf, 0, buf.length, null)) > 0) {
      hash.update(buf.subarray(0, bytesRead));
    }
  } finally {
    fs.closeSync(fd);
  }
  const actualSha256 = hash.digest("hex");
  if (expectedSha256 && actualSha256.toLowerCase() !== String(expectedSha256).trim().toLowerCase()) {
    throw new Error(`SHA-256 mismatch! Expected ${expectedSha256}, got ${actualSha256}. Update rejected for safety.`);
  }

  // Verify Authenticode signature if release manifest asserts the installer was signed
  let signatureStatus = "UnsignedAllowed";
  if (process.platform === "win32" && signatureExpectation?.signed) {
    const escaped = filePath.replace(/'/g, "''");
    const psCmd = `$s = Get-AuthenticodeSignature -FilePath '${escaped}'; [pscustomobject]@{ Status=$s.Status.ToString(); Thumbprint=if($s.SignerCertificate){$s.SignerCertificate.Thumbprint}else{$null} } | ConvertTo-Json -Compress`;
    const res = spawnSync("powershell", ["-NoProfile", "-Command", psCmd], { encoding: "utf8", windowsHide: true });
    const parsed = res.status === 0 && res.stdout ? JSON.parse(res.stdout.trim()) : null;
    if (!parsed || parsed.Status !== "Valid") {
      throw new Error(`Digital signature verification failed (status=${parsed?.Status || "Unknown"}).`);
    }
    if (signatureExpectation.thumbprint && parsed.Thumbprint && parsed.Thumbprint.toLowerCase() !== String(signatureExpectation.thumbprint).toLowerCase()) {
      throw new Error(`Unexpected signer thumbprint: ${parsed.Thumbprint}`);
    }
    signatureStatus = "Valid";
  }

  return { sha256: actualSha256, size: stat.size, signatureStatus };
}

async function fetchManifestIfAvailable(customFeedUrl) {
  const manifestUrl = resolveManifestUrl(customFeedUrl);
  try {
    const raw = await httpGetBuffer(manifestUrl, 8000);
    const parsed = JSON.parse(raw.toString("utf8"));
    if (parsed && parsed.latestVersion) {
      return { manifest: parsed, manifestUrl };
    }
  } catch {
    // Manifest is optional fallback alongside electron-updater latest.yml
  }
  return { manifest: null, manifestUrl };
}

function resolveCustomFeedUrl(userConfig) {
  const envUrl = process.env.ALHADID_UPDATE_FEED_URL?.trim();
  if (envUrl) return envUrl;
  try {
    const cfgPath = path.join(userConfig.userDataDir, "update-config.json");
    if (fs.existsSync(cfgPath)) {
      const cfg = JSON.parse(fs.readFileSync(cfgPath, "utf8"));
      if (typeof cfg?.feedUrl === "string" && cfg.feedUrl.trim()) {
        return cfg.feedUrl.trim();
      }
    }
  } catch (err) {
    writeUpdaterLog("WARN", `Failed to read update-config.json: ${err?.message || err}`);
  }
  return null;
}

function initAutoUpdater(userConfig) {
  if (!autoUpdater) {
    writeUpdaterStatus({ state: "unavailable" });
    return;
  }
  autoUpdater.autoDownload = isVerifyUpdater;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.allowDowngrade = false;
  autoUpdater.logger = {
    info: (m) => writeUpdaterLog("INFO", m),
    warn: (m) => writeUpdaterLog("WARN", m),
    error: (m) => writeUpdaterLog("ERROR", m),
  };

  const customFeedUrl = resolveCustomFeedUrl(userConfig);
  if (customFeedUrl) {
    autoUpdater.setFeedURL({ provider: "generic", url: customFeedUrl });
    writeUpdaterStatus({ feedUrl: customFeedUrl });
    writeUpdaterLog("INFO", `Using custom update feed: ${customFeedUrl}`);
  } else {
    writeUpdaterStatus({ feedUrl: "github:nasrqasim/Al-Hadeed-Traders-POS-ERP-EXE" });
  }

  autoUpdater.on("checking-for-update", () => {
    writeUpdaterStatus({
      state: "checking",
      lastCheckedAt: new Date().toISOString(),
      error: null,
    });
  });

  autoUpdater.on("update-available", (info) => {
    const version = info?.version || null;
    if (updateState.downloadedVersion && version === updateState.downloadedVersion) {
      writeUpdaterStatus({
        state: "update-downloaded",
        availableVersion: version,
        error: null,
      });
      return;
    }
    writeUpdaterStatus({
      state: "update-available",
      availableVersion: version,
      releaseDate: info?.releaseDate || updateState.releaseDate,
      error: null,
    });
  });

  autoUpdater.on("update-not-available", (info) => {
    const wasManual = manualCheckRequested;
    const showDlg = manualShowDialog;
    manualCheckRequested = false;
    manualShowDialog = false;
    // Keep update-available if centralized manifest already detected newer version
    if (updateState.availableVersion && compareSemver(updateState.availableVersion, app.getVersion()) > 0) {
      return;
    }
    writeUpdaterStatus({
      state: "up-to-date",
      availableVersion: info?.version || app.getVersion(),
      progress: null,
      error: null,
    });
    if (wasManual && showDlg && !isVerifyUpdater && mainWindow && !mainWindow.isDestroyed()) {
      dialog.showMessageBox(mainWindow, {
        type: "info",
        title: "Software Updates — Al Hadeed Traders ERP",
        message: "You are running the latest version.",
        detail: `Installed version: v${app.getVersion()}`,
      }).catch(() => {});
    }
  });

  autoUpdater.on("download-progress", (progressObj) => {
    writeUpdaterStatus({
      state: "downloading",
      progress: {
        percent: Math.round(progressObj?.percent || 0),
        transferred: progressObj?.transferred || 0,
        total: progressObj?.total || 0,
        bytesPerSecond: progressObj?.bytesPerSecond || 0,
      },
    });
  });

  autoUpdater.on("update-downloaded", async (info) => {
    const version = info?.version || updateState.availableVersion || "new";
    manualCheckRequested = false;
    manualShowDialog = false;
    try {
      writeUpdaterStatus({ state: "verifying" });
      const verification = verifyDownloadedPackage(
        info?.downloadedFile,
        updateState.expectedSha256,
        manifestSignatureExpectation
      );
      writeUpdaterLog(
        "INFO",
        `Verified update package v${version}: sha256=${verification.sha256}, size=${verification.size}, sig=${verification.signatureStatus}`
      );
      writeUpdaterStatus({
        state: "update-downloaded",
        availableVersion: version,
        downloadedVersion: version,
        verifiedSha256: verification.sha256,
        signatureStatus: verification.signatureStatus,
        progress: null,
        error: null,
      });
    } catch (verifyErr) {
      const msg = String(verifyErr?.message || verifyErr);
      writeUpdaterLog("ERROR", `Downloaded update verification FAILED — rolling back: ${msg}`);
      try {
        if (info?.downloadedFile && fs.existsSync(info.downloadedFile)) {
          fs.unlinkSync(info.downloadedFile);
        }
      } catch {}
      writeUpdaterStatus({
        state: "error",
        downloadedVersion: null,
        verifiedSha256: null,
        progress: null,
        error: msg,
      });
      return;
    }
    if (!isVerifyUpdater && mainWindow && !mainWindow.isDestroyed()) {
      try {
        const res = await dialog.showMessageBox(mainWindow, {
          type: "info",
          buttons: ["Restart and Install Now", "Install Later on Exit"],
          defaultId: 0,
          cancelId: 1,
          title: "Update Ready — Al Hadeed Traders ERP",
          message: `Al Hadeed Traders ERP v${version} is verified and ready to install.`,
          detail:
            "All local offline invoices, balances, and pending sync queues in AppData are backed up and preserved automatically. Restart now to apply the update?",
        });
        if (res.response === 0) {
          const userDataDir = app.getPath("userData");
          createPreUpdateBackup(userDataDir, app.getVersion(), version);
          setImmediate(() => {
            isQuitting = true;
            autoUpdater.quitAndInstall();
          });
        }
      } catch {}
    }
  });

  autoUpdater.on("error", (err) => {
    const wasManual = manualCheckRequested;
    const showDlg = manualShowDialog;
    manualCheckRequested = false;
    manualShowDialog = false;
    const msg = String(err?.message || err || "Unknown update error");
    writeUpdaterLog("WARN", `Auto-update check failed (continuing offline normally): ${msg}`);
    // Preserve valid manifest-detected update state if latest.yml isn't hosted
    if (updateState.availableVersion && compareSemver(updateState.availableVersion, app.getVersion()) > 0 && updateState.downloadUrl && !updateState.verifiedSha256) {
      writeUpdaterStatus({
        state: updateState.state === "downloading" ? "error" : "update-available",
        progress: null,
        error: updateState.state === "downloading" ? msg : null,
      });
      return;
    }
    // Preserve error status transparently so UI shows Retry / safe fallback
    writeUpdaterStatus({
      state: "error",
      progress: null,
      error: msg,
    });
    if (wasManual && showDlg && !isVerifyUpdater && mainWindow && !mainWindow.isDestroyed()) {
      dialog.showMessageBox(mainWindow, {
        type: "info",
        title: "Update Check — Al Hadeed Traders ERP",
        message: "Could not check for updates right now.",
        detail: `The app continues working normally offline.\n\nDetails: ${msg}`,
      }).catch(() => {});
    }
  });
}

async function downloadAvailableUpdate() {
  if (!updateState.availableVersion && !updateState.downloadUrl) {
    return { ok: false, reason: "no-update-available" };
  }
  if (updateState.downloadedVersion) {
    return { ok: true, alreadyDownloaded: true, state: updateState };
  }
  try {
    const userDataDir = app.getPath("userData");
    const backupDir = createPreUpdateBackup(userDataDir, app.getVersion(), updateState.availableVersion);
    writeUpdaterStatus({ verifiedBackupDir: backupDir, state: "downloading", error: null });
  } catch (err) {
    writeUpdaterStatus({ state: "error", error: `Pre-update DB backup failed: ${err?.message || err}` });
    return { ok: false, error: updateState.error };
  }

  // Try electron-updater blockmap delta/download first when feed supports latest.yml
  if (autoUpdater) {
    try {
      await autoUpdater.downloadUpdate();
      return { ok: Boolean(updateState.downloadedVersion), state: updateState };
    } catch (euErr) {
      writeUpdaterLog("WARN", `electron-updater download failed, checking direct manifest URL: ${euErr?.message || euErr}`);
    }
  }

  if (!updateState.downloadUrl || !/^https?:\/\//i.test(updateState.downloadUrl)) {
    return { ok: false, error: updateState.error || "Download URL unavailable" };
  }

  const pendingDir = path.join(app.getPath("userData"), "pending-updates");
  const targetFile = path.join(pendingDir, `Al-Hadeed-Traders-Setup-${updateState.availableVersion}.exe`);
  const partFile = `${targetFile}.part`;
  try {
    await downloadFileWithProgress(updateState.downloadUrl, partFile, 120000, 4, (progress) => {
      writeUpdaterStatus({ state: "downloading", progress });
    });
    writeUpdaterStatus({ state: "verifying" });
    const verification = verifyDownloadedPackage(partFile, updateState.expectedSha256, manifestSignatureExpectation);
    if (fs.existsSync(targetFile)) fs.unlinkSync(targetFile);
    fs.renameSync(partFile, targetFile);
    directDownloadedSetupPath = targetFile;
    writeUpdaterStatus({
      state: "update-downloaded",
      downloadedVersion: updateState.availableVersion,
      verifiedSha256: verification.sha256,
      signatureStatus: verification.signatureStatus,
      progress: null,
      error: null,
    });
    return { ok: true, method: "direct-manifest", state: updateState };
  } catch (err) {
    try { if (fs.existsSync(partFile)) fs.unlinkSync(partFile); } catch {}
    try { if (fs.existsSync(targetFile)) fs.unlinkSync(targetFile); } catch {}
    directDownloadedSetupPath = null;
    writeUpdaterStatus({
      state: "error",
      downloadedVersion: null,
      progress: null,
      error: String(err?.message || err),
    });
    return { ok: false, error: updateState.error, state: updateState };
  }
}

async function triggerUpdateCheck({ manual = false, showDialog = false } = {}) {
  if (!autoUpdater) return { ok: false, reason: "updater-unavailable" };
  if (updateCheckInFlight) return { ok: true, inFlight: true, state: updateState };
  if (updateState.downloadedVersion) {
    if (manual && showDialog && !isVerifyUpdater && mainWindow && !mainWindow.isDestroyed()) {
      dialog.showMessageBox(mainWindow, {
        type: "info",
        buttons: ["Restart and Install Now", "Later"],
        defaultId: 0,
        cancelId: 1,
        title: "Update Ready — Al Hadeed Traders ERP",
        message: `Al Hadeed Traders ERP v${updateState.downloadedVersion} is verified and ready.`,
        detail: "Would you like to restart now to install it?",
      }).then((res) => {
        if (res.response === 0) {
          ipcMain.emit("desktop:install-now-internal");
          const userDataDir = app.getPath("userData");
          createPreUpdateBackup(userDataDir, app.getVersion(), updateState.downloadedVersion);
          setImmediate(() => {
            isQuitting = true;
            autoUpdater.quitAndInstall();
          });
        }
      }).catch(() => {});
    }
    return { ok: true, alreadyDownloaded: true, state: updateState };
  }
  updateCheckInFlight = true;
  manualCheckRequested = Boolean(manual);
  manualShowDialog = Boolean(showDialog);
  writeUpdaterStatus({ state: "checking", lastCheckedAt: new Date().toISOString(), error: null });

  try {
    const customFeedUrl = lastUserConfig ? resolveCustomFeedUrl(lastUserConfig) : null;
    const { manifest } = await fetchManifestIfAvailable(customFeedUrl);
    if (manifest && manifest.latestVersion) {
      manifestSignatureExpectation = manifest.signature || null;
      const newer = compareSemver(manifest.latestVersion, app.getVersion()) > 0;
      if (newer) {
        writeUpdaterStatus({
          state: "update-available",
          availableVersion: manifest.latestVersion,
          releaseDate: manifest.releaseDate || null,
          shortReleaseNotes: manifest.shortReleaseNotes || null,
          releaseNotes: manifest.releaseNotes || null,
          downloadUrl: manifest.downloadUrl || null,
          expectedSha256: manifest.sha256 || null,
          signatureStatus: manifest.signature?.status || null,
          mandatory: Boolean(manifest.mandatory),
          minSupportedVersion: manifest.minSupportedVersion || null,
          error: null,
        });
      }
    }

    await autoUpdater.checkForUpdates();
    return { ok: true, state: updateState };
  } catch (err) {
    const msg = String(err?.message || err);
    // If centralized manifest already succeeded and found a newer version, allow direct download even if latest.yml is absent
    if (updateState.availableVersion && compareSemver(updateState.availableVersion, app.getVersion()) > 0 && updateState.downloadUrl) {
      writeUpdaterStatus({ state: "update-available", error: null });
      return { ok: true, manifestOnly: true, state: updateState };
    }
    writeUpdaterLog("WARN", `checkForUpdates failed: ${msg}`);
    writeUpdaterStatus({ state: "error", error: msg });
    return { ok: false, error: msg, state: updateState };
  } finally {
    updateCheckInFlight = false;
  }
}

app.on("second-instance", () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

app.whenReady().then(async () => {
  buildAppMenu();
  createMainWindow();

  const userConfig = ensureUserDataSetup();
  initAutoUpdater(userConfig);
  try {
    serverPort = await findAvailablePort(34711);
    startLocalServer(serverPort, userConfig);
    await waitForLocalServer(serverPort, 30000);
    try {
      fs.writeFileSync(
        path.join(userConfig.userDataDir, "runtime-status.json"),
        JSON.stringify({
          port: serverPort,
          pid: serverProcess?.pid || null,
          localDbDir: userConfig.localDbDir,
          offlineOnly: !userConfig.externalSaPath,
          startedAt: new Date().toISOString(),
        }),
        "utf8"
      );
    } catch {}
    if (mainWindow && !mainWindow.isDestroyed()) {
      await mainWindow.loadURL(`http://127.0.0.1:${serverPort}/dashboard`);
    }
    if (isVerifyUpdater) {
      setTimeout(() => {
        triggerUpdateCheck({ manual: false });
      }, 500);
    } else if (app.isPackaged) {
      setTimeout(() => {
        triggerUpdateCheck({ manual: false });
      }, 12000);
      periodicCheckTimer = setInterval(() => {
        triggerUpdateCheck({ manual: false });
      }, 4 * 60 * 60 * 1000);
      periodicCheckTimer.unref();
    }
  } catch (err) {
    console.error("Desktop startup error:", err);
    if (logStream) logStream.write(`[Startup Error] ${err?.stack || err?.message || err}\n`);
    dialog.showErrorBox(
      "Al Hadeed Traders ERP - Startup Error",
      `Failed to launch local offline ERP engine:\n${err?.message || err}`
    );
  }
});

app.on("before-quit", () => {
  isQuitting = true;
  stopLocalServer();
  if (logStream) {
    try {
      logStream.end();
    } catch {}
  }
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});
