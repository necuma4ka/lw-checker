const { contextBridge, ipcRenderer } = require("electron");

function subscribe(channel, callback) {
  if (typeof callback !== "function") return () => {};
  const listener = (_event, value) => callback(value);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld("lw", {
  // Авторизация по ключу проверяющего. Проверка выполняется только в main-процессе.
  verifyKey: (key) => ipcRenderer.invoke("auth:verify", typeof key === "string" ? key : ""),
  openMain: () => ipcRenderer.invoke("auth:open-main"),

  // Проверка игрока (скрытый верификатор).
  startScan: () => ipcRenderer.invoke("scan:start"),
  openFinding: (findingId) => ipcRenderer.invoke("scan:open-finding", String(findingId || "")),
  resetScan: () => ipcRenderer.invoke("scan:reset"),
  onScanProgress: (callback) => subscribe("scan:progress", callback),

  // Дополнительные программы проверяющего.
  listPrograms: () => ipcRenderer.invoke("programs:list"),
  runProgram: (programId) => ipcRenderer.invoke("program:run", String(programId || "")),

  // Управление текущим окном.
  windowMinimize: () => ipcRenderer.send("window:minimize"),
  windowToggleMaximize: () => ipcRenderer.send("window:toggle-maximize"),
  windowClose: () => ipcRenderer.send("window:close"),
  onMaximizedChange: (callback) => subscribe("window:maximized-changed", callback),
});
