const { contextBridge, ipcRenderer, webFrame } = require("electron");

if (process.env.ALHADID_PROMPT_DIALOG === "1") {
  contextBridge.exposeInMainWorld("promptBridge", {
    submit: (val) => ipcRenderer.send("desktop:prompt-response", { cancelled: false, value: String(val ?? "") }),
    cancel: () => ipcRenderer.send("desktop:prompt-response", { cancelled: true, value: null }),
  });
} else {
  contextBridge.exposeInMainWorld("alhadidDesktop", {
    isDesktop: true,
    platform: process.platform,
    openExternal: (url) => ipcRenderer.send("desktop:open-external", url),
    openDataDir: () => ipcRenderer.send("desktop:open-data-dir"),
    getAppInfo: () => ipcRenderer.invoke("desktop:app-info"),
    checkForUpdates: (opts) => ipcRenderer.invoke("desktop:check-updates", opts),
    getUpdateStatus: () => ipcRenderer.invoke("desktop:update-status"),
    downloadUpdateNow: () => ipcRenderer.invoke("desktop:download-update"),
    installUpdateNow: () => ipcRenderer.invoke("desktop:install-update"),
    dismissUpdate: (version) => ipcRenderer.invoke("desktop:dismiss-update", version),
    notifyNetworkOnline: () => ipcRenderer.invoke("desktop:network-online"),
    getSyncConfig: () => ipcRenderer.invoke("desktop:get-sync-config"),
    setSyncConfig: (cfg) => ipcRenderer.invoke("desktop:set-sync-config", cfg),
    onUpdateStatus: (callback) => {
      if (typeof callback !== "function") return () => {};
      const handler = (_event, payload) => callback(payload);
      ipcRenderer.on("desktop:update-status-changed", handler);
      return () => ipcRenderer.removeListener("desktop:update-status-changed", handler);
    },
  });

  contextBridge.exposeInMainWorld("__electronPromptSync", (message, defaultValue) => {
    return ipcRenderer.sendSync("desktop:prompt", {
      message: String(message || ""),
      defaultValue: defaultValue !== undefined ? String(defaultValue) : "",
    });
  });

  // Polyfill window.prompt inside renderer main world (Electron omits native window.prompt)
  try {
    webFrame.executeJavaScript(`
      (function () {
        if (typeof window.__electronPromptSync === "function") {
          window.prompt = function (message, defaultValue) {
            return window.__electronPromptSync(message, defaultValue);
          };
        }
      })();
    `).catch(() => {});
  } catch {}
}
