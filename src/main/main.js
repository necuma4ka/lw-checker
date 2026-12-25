const { app, BrowserWindow, Menu, ipcMain, session } = require("electron");
const path = require("node:path");
const crypto = require("node:crypto");
const scanController = require("./scan-controller");
const toolsController = require("./tools-controller");

const RENDERER_DIR = path.join(__dirname, "..", "renderer");
const PRELOAD_PATH = path.join(__dirname, "preload.js");
const ICON_PATH = path.join(__dirname, "..", "assets", "icon.ico");

// Эфемерный запуск через PowerShell: профиль Electron (кэш, cookie и т. п.)
// хранится во временной папке запуска и удаляется вместе с ней после закрытия.
if (process.env.LW_CHECKER_EPHEMERAL === "1" && process.env.LW_CHECKER_USERDATA) {
  try {
    app.setPath("userData", process.env.LW_CHECKER_USERDATA);
  } catch {
    /* при ошибке остаётся профиль по умолчанию */
  }
}

/**
 * SHA-256 от ключа проверяющего (ключ в открытом виде в коде не хранится).
 * Проверка ключа выполняется только в main-процессе, renderer не имеет доступа
 * к хешу и не может открыть главное окно без успешной проверки.
 */
const ACCESS_KEY_SHA256 =
  "5479357a1330d42c9470c8dbb4bb65c5ce991e17f11e144c4ac994e0890dbddd";

const AUTH_WINDOW_SIZE = { width: 980, height: 620 };
const MAIN_WINDOW_SIZE = { width: 1280, height: 800, minWidth: 1040, minHeight: 660 };

let authWindow = null;
let mainWindow = null;
let authenticated = false;
let openingMain = false;

function normalizeKey(value) {
  if (typeof value !== "string") return "";
  return value.trim().toUpperCase();
}

function isValidKey(value) {
  const normalized = normalizeKey(value);
  if (!normalized) return false;

  const digest = crypto.createHash("sha256").update(normalized, "utf8").digest();
  const expected = Buffer.from(ACCESS_KEY_SHA256, "hex");
  return digest.length === expected.length && crypto.timingSafeEqual(digest, expected);
}

function lockDownWindow(win) {
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (event) => event.preventDefault());

  // Блокируем перезагрузку и инструменты разработчика в готовой сборке.
  win.webContents.on("before-input-event", (event, input) => {
    if (input.type !== "keyDown") return;
    const key = String(input.key || "").toLowerCase();
    const isReload = key === "f5" || (input.control && key === "r");
    const isDevTools = key === "f12" || (input.control && input.shift && key === "i");
    if (isReload || isDevTools) event.preventDefault();
  });
}

function baseWebPreferences() {
  return {
    preload: PRELOAD_PATH,
    contextIsolation: true,
    nodeIntegration: false,
    sandbox: true,
    spellcheck: false,
    devTools: true,
  };
}

function createAuthWindow() {
  authenticated = false;
  openingMain = false;

  authWindow = new BrowserWindow({
    ...AUTH_WINDOW_SIZE,
    useContentSize: true,
    frame: false,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    show: false,
    backgroundColor: "#0a0616",
    title: "LW Checker — Вход для проверяющих",
    icon: ICON_PATH,
    webPreferences: baseWebPreferences(),
  });

  authWindow.setMenu(null);
  lockDownWindow(authWindow);

  authWindow.once("ready-to-show", () => {
    if (!authWindow || authWindow.isDestroyed()) return;
    authWindow.center();
    authWindow.show();
  });

  authWindow.on("closed", () => {
    authWindow = null;
  });

  authWindow.loadFile(path.join(RENDERER_DIR, "auth.html"));
}

function createMainWindow() {
  openingMain = true;

  try {
    mainWindow = new BrowserWindow({
      ...MAIN_WINDOW_SIZE,
      useContentSize: true,
      frame: false,
      show: false,
      backgroundColor: "#0a0616",
      title: "LW Checker — Панель проверки",
      icon: ICON_PATH,
      webPreferences: baseWebPreferences(),
    });

    mainWindow.setMenu(null);
    lockDownWindow(mainWindow);

    const sendMaximizedState = () => {
      if (!mainWindow || mainWindow.isDestroyed()) return;
      mainWindow.webContents.send("window:maximized-changed", mainWindow.isMaximized());
    };

    mainWindow.on("maximize", sendMaximizedState);
    mainWindow.on("unmaximize", sendMaximizedState);

    mainWindow.once("ready-to-show", () => {
      if (!mainWindow || mainWindow.isDestroyed()) return;
      mainWindow.center();
      mainWindow.show();
      mainWindow.focus();

      if (authWindow && !authWindow.isDestroyed()) {
        authWindow.destroy();
      }
    });

    mainWindow.on("closed", () => {
      mainWindow = null;
      openingMain = false;
      scanController.handleWindowClosed();
      toolsController.resetPrograms();
    });

    mainWindow.loadFile(path.join(RENDERER_DIR, "main.html"));
  } catch (error) {
    openingMain = false;
    mainWindow = null;
    throw error;
  }
}

function getSenderWindow(event) {
  return BrowserWindow.fromWebContents(event.sender);
}

function registerIpc() {
  ipcMain.handle("auth:verify", (event, key) => {
    const sender = getSenderWindow(event);
    if (!sender || sender !== authWindow) return { ok: false };

    const ok = isValidKey(key);
    if (ok) authenticated = true;
    return { ok };
  });

  ipcMain.handle("auth:open-main", (event) => {
    const sender = getSenderWindow(event);
    if (!sender || sender !== authWindow || !authenticated) return false;

    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
      return true;
    }

    if (openingMain) return true;

    try {
      createMainWindow();
      return true;
    } catch {
      return false;
    }
  });

  ipcMain.handle("scan:start", async (event) => {
    const sender = getSenderWindow(event);
    if (!sender || sender !== mainWindow) {
      return { ok: false, error: "Проверка доступна только из панели проверки." };
    }
    return scanController.startScan(sender);
  });

  ipcMain.handle("scan:open-finding", async (event, findingId) => {
    const sender = getSenderWindow(event);
    if (!sender || sender !== mainWindow) {
      return { ok: false, error: "Доступно только из панели проверки." };
    }
    const id = String(findingId || "");
    if (id.startsWith("p-")) return toolsController.openFinding(id);
    return scanController.openFinding(id);
  });

  ipcMain.handle("scan:reset", async (event) => {
    const sender = getSenderWindow(event);
    if (!sender || sender !== mainWindow) return { ok: false };
    const ok = scanController.resetScanState();
    if (ok) toolsController.resetPrograms();
    return { ok };
  });

  ipcMain.handle("programs:list", async (event) => {
    const sender = getSenderWindow(event);
    if (!sender || sender !== mainWindow) return [];
    return toolsController.listPrograms();
  });

  ipcMain.handle("program:run", async (event, programId) => {
    const sender = getSenderWindow(event);
    if (!sender || sender !== mainWindow) {
      return { ok: false, error: "Дополнительные программы доступны только из панели проверки." };
    }
    return toolsController.runProgram(programId, sender);
  });

  ipcMain.on("window:minimize", (event) => {
    const win = getSenderWindow(event);
    if (win) win.minimize();
  });

  ipcMain.on("window:toggle-maximize", (event) => {
    const win = getSenderWindow(event);
    if (!win || !win.isMaximizable()) return;
    if (win.isMaximized()) win.unmaximize();
    else win.maximize();
  });

  ipcMain.on("window:close", (event) => {
    const win = getSenderWindow(event);
    if (win) win.close();
  });
}

const gotTheLock = app.requestSingleInstanceLock();

if (!gotTheLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    const win = mainWindow || authWindow;
    if (!win || win.isDestroyed()) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  });

  app.whenReady().then(() => {
    app.setAppUserModelId("com.lwchecker.app");
    Menu.setApplicationMenu(null);

    // Приложению не нужны разрешения браузера (камера, микрофон, геолокация и т. п.).
    session.defaultSession.setPermissionRequestHandler((_webContents, _permission, callback) => {
      callback(false);
    });

    registerIpc();
    createAuthWindow();

    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) createAuthWindow();
    });
  });

  app.on("before-quit", () => {
    scanController.cleanupAllSync();
    toolsController.resetPrograms();
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });
}
