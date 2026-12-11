const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("promptBridge", {
  submit: (val) => ipcRenderer.send("desktop:prompt-response", { cancelled: false, value: String(val ?? "") }),
  cancel: () => ipcRenderer.send("desktop:prompt-response", { cancelled: true, value: null }),
});
