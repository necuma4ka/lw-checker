"use strict";

const { app, utilityProcess, shell } = require("electron");
const fs = require("node:fs");
const fsp = fs.promises;
const path = require("node:path");
const os = require("node:os");
const crypto = require("node:crypto");
const { execFile, spawn } = require("node:child_process");

const {
  SCAN_STEPS,
  SIGNATURE_STEPS,
  SYSTEM_STEPS,
  TOTAL_UNITS,
  TARGET_URL,
} = require("../shared/signatures");

const AUTO_CLOSE_MS = 60000;
const MAX_RESULT_FINDINGS = 600;
const READY_TIMEOUT_MS = 105000;
const STEP_TIMEOUT_MS = 70000;
const TOTAL_TIMEOUT_MS = 180000;

let active = null;
let pendingDirs = new Set();

const SIGNATURE_UI = {
  phase: "signatures",
  phaseLabel: "СИГНАТУРЫ",
  title: "Поиск сигнатур читов",
  subtitle: "Тексты сигнатур последовательно передаются верификатору",
};

const STEP_UI = {
  "jar-intel": {
    phase: "audit",
    phaseLabel: "АНАЛИЗ JAR",
    title: "Аудит JAR-клиентов",
    subtitle: "Проверка метаданных Fabric/Forge/NeoForge и путей классов чит-клиентов",
  },
  "java-launcher-log": {
    phase: "system",
    phaseLabel: "СИСТЕМНЫЕ ПРОВЕРКИ",
    title: "Проверка JavaLauncher.log",
    subtitle: "Анализ журнала запусков Java на подозрительные записи",
  },
  "utorrent-configs": {
    phase: "system",
    phaseLabel: "СИСТЕМНЫЕ ПРОВЕРКИ",
    title: "Проверка конфигурации uTorrent",
    subtitle: "Поиск подозрительных файлов и упоминаний читов в uTorrent\\configs",
  },
  browsers: {
    phase: "browsers",
    phaseLabel: "БРАУЗЕРЫ",
    title: "Проверка браузеров",
    subtitle: "Поиск активных сессий и сохранённых аккаунтов во всех браузерах",
  },
};

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function formatNumber(n) {
  return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
}

function isDev() {
  return !app.isPackaged;
}

function getAutoCloseMs() {
  if (isDev()) {
    const raw = process.env.LW_CHECKER_TEST_AUTO_CLOSE_MS;
    if (raw) {
      const value = Number(raw);
      if (Number.isFinite(value) && value >= 500 && value <= 300000) return Math.floor(value);
    }
  }
  return AUTO_CLOSE_MS;
}

function getTestStepDelayMs() {
  if (!isDev()) return 0;
  const raw = Number(process.env.LW_CHECKER_TEST_STEP_DELAY_MS);
  return Number.isFinite(raw) && raw > 0 ? Math.min(400, Math.floor(raw)) : 0;
}

function getTestHoldDoneMs() {
  if (!isDev()) return 0;
  const raw = Number(process.env.LW_CHECKER_TEST_HOLD_DONE_MS);
  return Number.isFinite(raw) && raw > 0 ? Math.min(5000, Math.floor(raw)) : 0;
}

/**
 * Возвращает область сканирования. В режиме разработки тестовые переменные
 * окружения позволяют подменить папки на фикстуры; в собранном приложении они
 * игнорируются.
 */
function resolveEnvironment() {
  const home = app.getPath("home");
  const localReal =
    process.env.LOCALAPPDATA || path.join(home, "AppData", "Local");
  const roamingReal = app.getPath("appData") || process.env.APPDATA || path.join(home, "AppData", "Roaming");

  if (isDev() && process.env.LW_CHECKER_TEST_SCAN_ROOT) {
    const fixtureRoot = path.resolve(process.env.LW_CHECKER_TEST_SCAN_ROOT);
    const localFixture = process.env.LW_CHECKER_TEST_LOCALAPPDATA
      ? path.resolve(process.env.LW_CHECKER_TEST_LOCALAPPDATA)
      : path.join(fixtureRoot, "__empty_local__");
    const roamingFixture = process.env.LW_CHECKER_TEST_APPDATA
      ? path.resolve(process.env.LW_CHECKER_TEST_APPDATA)
      : path.join(fixtureRoot, "__empty_roaming__");
    return {
      roots: [{ path: fixtureRoot, label: "Тестовый полигон", role: "test" }],
      localAppData: localFixture,
      appData: roamingFixture,
    };
  }

  const roots = [];
  // Бюджеты не дают одной огромной папке (например, Рабочему столу) съесть весь лимит
  // индекса и оставить без проверки AppData, где часто прячутся читы.
  const descriptors = [
    ["desktop", "Рабочий стол", "user", 24000, 5500],
    ["downloads", "Загрузки", "user", 10000, 2500],
    ["documents", "Документы", "user", 14000, 4500],
    ["roaming", "AppData\\Roaming", "roaming", 16000, 6000],
    ["local", "AppData\\Local", "local", 16000, 6500],
  ];
  for (const [key, label, role, fileBudget, dirBudget] of descriptors) {
    try {
      if (key === "roaming" || key === "local") {
        roots.push({ path: role === "local" ? localReal : roamingReal, label, role, fileBudget, dirBudget });
        continue;
      }
      const p = app.getPath(key);
      if (p) roots.push({ path: p, label, role, fileBudget, dirBudget });
    } catch {
      /* папка может отсутствовать */
    }
  }

  return { roots, localAppData: localReal, appData: roamingReal };
}

function previewInput(step) {
  let text = String(step.input || "");
  if (step.kind === "names") {
    text = text.replace(/(^|\|\s*)1\.16\.5(\s*\||$)/, "$11.21.11+$2");
  }
  text = text.replace(/\s+/g, " ").trim();
  if (step.group === "system") return text;
  return text.length > 108 ? `${text.slice(0, 107)}…` : text;
}

function stepTextFor(step) {
  if (step.group === "signature") {
    const number = SIGNATURE_STEPS.findIndex((s) => s.id === step.id) + 1;
    return `Сигнатуры · ${number} / ${SIGNATURE_STEPS.length}`;
  }
  if (step.group === "internal") return "Аудит JAR · 1 / 1";
  const number = SYSTEM_STEPS.findIndex((s) => s.id === step.id) + 1;
  return `Системные проверки · ${number} / ${SYSTEM_STEPS.length}`;
}

function counterFor(record) {
  const files = record.indexStats ? formatNumber(record.indexStats.files) : "0";
  return `Файлов в области поиска: ${files} · совпадений: ${record.rawFindingsCount}`;
}

function emitProgress(record, payload) {
  if (!record.win || record.win.isDestroyed()) return;
  try {
    record.win.webContents.send("scan:progress", payload);
  } catch {
    /* окно уже закрывается */
  }
}

function emitScanningProgress(record, step, completedUnits, feedIndex) {
  const ui = SIGNATURE_UI;
  const extra = step ? STEP_UI[step.id] || {} : {};
  const activeFraction = 0.45;

  emitProgress(record, {
    phase: extra.phase || ui.phase,
    phaseLabel: extra.phaseLabel || ui.phaseLabel,
    title: extra.title || ui.title,
    subtitle: extra.subtitle || ui.subtitle,
    stepText: step ? stepTextFor(step) : "Подготовка",
    completedUnits,
    totalUnits: TOTAL_UNITS,
    activeFraction,
    counter: counterFor(record),
    stats: record.indexStats
      ? { files: record.indexStats.files, dirs: record.indexStats.dirs }
      : null,
    feed: step
      ? {
          index: feedIndex,
          label: step.label,
          preview: previewInput(step),
          system: step.group === "system",
        }
      : null,
  });
}

function markHidden(target) {
  if (process.platform !== "win32") return;
  try {
    execFile("attrib", ["+h", target], { windowsHide: true }, () => {});
  } catch {
    /* необязательно */
  }
}

// ---------------------------------------------------------------------------
// Сессия скрытого верификатора (utilityProcess)
// ---------------------------------------------------------------------------

class VerifierSession {
  constructor({ verifierDir, initMessage, onIndexProgress }) {
    this.verifierDir = verifierDir;
    this.initMessage = initMessage;
    this.onIndexProgress = onIndexProgress;
    this.child = null;
    this.stopping = false;
    this.readyResolve = null;
    this.readyReject = null;
    this.readySettled = false;
    this.pending = new Map();
    this.readyTimer = null;
  }

  start() {
    const workerFile = path.join(this.verifierDir, "verifier.js");
    this.child = utilityProcess.fork(workerFile, [], {
      serviceName: "LW Checker Verifier",
      cwd: this.verifierDir,
      stdio: "ignore",
      env: { ...process.env },
    });

    this.child.on("message", (message) => this.handleMessage(message));
    this.child.on("exit", (code) => this.handleExit(code));

    return new Promise((resolve, reject) => {
      this.readyResolve = resolve;
      this.readyReject = reject;
      this.readyTimer = setTimeout(() => {
        if (this.readySettled) return;
        this.readySettled = true;
        reject(new Error("Верификатор не ответил вовремя при запуске"));
      }, READY_TIMEOUT_MS);

      this.child.postMessage({ type: "init", ...this.initMessage });
    });
  }

  feed(step, timeoutMs) {
    return new Promise((resolve, reject) => {
      if (!this.child) {
        reject(new Error("Верификатор не запущен"));
        return;
      }
      const timer = setTimeout(() => {
        this.pending.delete(step.id);
        reject(new Error(`Шаг проверки «${step.label}» превысил лимит времени`));
      }, timeoutMs);

      this.pending.set(step.id, {
        resolve: (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        reject: (error) => {
          clearTimeout(timer);
          reject(error);
        },
      });

      this.child.postMessage({
        type: "feed",
        step: { id: step.id, kind: step.kind, input: step.input, label: step.label },
      });
    });
  }

  handleMessage(message) {
    if (!message || typeof message !== "object") return;

    if (message.type === "index-progress") {
      if (typeof this.onIndexProgress === "function") this.onIndexProgress(message);
      return;
    }

    if (message.type === "ready") {
      if (this.readySettled) return;
      this.readySettled = true;
      clearTimeout(this.readyTimer);
      this.readyResolve(message.stats || {});
      return;
    }

    if (message.type === "result") {
      const pending = this.pending.get(message.id);
      if (pending) {
        this.pending.delete(message.id);
        pending.resolve(message);
      }
      return;
    }

    if (message.type === "error") {
      const error = new Error(message.message || "Ошибка верификатора");
      if (message.id && this.pending.has(message.id)) {
        const pending = this.pending.get(message.id);
        this.pending.delete(message.id);
        pending.reject(error);
      } else if (!this.readySettled) {
        this.readySettled = true;
        clearTimeout(this.readyTimer);
        this.readyReject(error);
      } else {
        for (const [, pending] of this.pending) pending.reject(error);
        this.pending.clear();
      }
    }
  }

  handleExit(code) {
    if (this.stopping) return;
    const error = new Error(`Верификатор неожиданно завершил работу (код ${code})`);
    clearTimeout(this.readyTimer);
    if (!this.readySettled) {
      this.readySettled = true;
      this.readyReject(error);
    }
    for (const [, pending] of this.pending) pending.reject(error);
    this.pending.clear();
  }

  stop() {
    this.stopping = true;
    clearTimeout(this.readyTimer);
    for (const [, pending] of this.pending) {
      pending.reject(new Error("Проверка остановлена"));
    }
    this.pending.clear();
    if (this.child) {
      try {
        this.child.postMessage({ type: "shutdown" });
      } catch {
        /* ignore */
      }
      try {
        this.child.kill();
      } catch {
        /* ignore */
      }
      this.child = null;
    }
  }
}

// ---------------------------------------------------------------------------
// Объединение и финализация находок
// ---------------------------------------------------------------------------

function mergeFindings(record, findings) {
  if (!Array.isArray(findings)) return;

  for (const f of findings) {
    if (!f || typeof f !== "object" || !f.action) continue;
    const action = f.action;
    const mergeKey =
      f.mergeKey ||
      (action.type === "open-url"
        ? `url:${action.url}`
        : `file:${String(action.path || "").toLowerCase()}`);

    let entry = record.findingsMap.get(mergeKey);
    if (!entry) {
      entry = {
        mergeKey,
        action,
        path: f.path || (action.type === "open-url" ? action.url : action.path),
        priority: 0,
        reasons: [],
      };
      record.findingsMap.set(mergeKey, entry);
    }

    const priority = Number(f.priority) || 50;
    const sig = `${f.category || "name"}|${f.title || ""}|${f.detail || ""}`;
    if (!entry.reasons.some((r) => r.sig === sig)) {
      entry.reasons.push({
        sig,
        priority,
        category: f.category || "name",
        title: f.title || "Подозрительный элемент",
        detail: f.detail || "",
        corroborateOnly: Boolean(f.corroborateOnly),
      });
      record.rawFindingsCount++;
    }
    entry.priority = Math.max(entry.priority, priority);
  }
}

function finalizeFindings(record) {
  const merged = [];

  for (const entry of record.findingsMap.values()) {
    // Размерные сигнатуры, диапазоны EXE/JAR и обычные «java -jar» скрипты —
    // только подтверждающие признаки. Без реального совпадения (имя чит-клиента,
    // метаданные/классы JAR, сигнатура содержимого, лог, uTorrent, браузер)
    // они не создают ERROR и не дают ложных срабатываний на обычные файлы.
    const confirmed = entry.reasons.filter((r) => !r.corroborateOnly);
    if (!confirmed.length) continue;

    confirmed.sort((a, b) => b.priority - a.priority);
    const primary = confirmed[0];
    const rest = entry.reasons
      .filter((r) => r !== primary)
      .sort((a, b) => Number(a.corroborateOnly) - Number(b.corroborateOnly) || b.priority - a.priority);
    const priority = Math.max(...confirmed.map((r) => r.priority));

    let detail = primary.detail || "";
    if (rest.length) {
      const extraTitles = rest.slice(0, 3).map((r) => r.title);
      detail += `${detail ? " " : ""}Также: ${extraTitles.join("; ")}${
        rest.length > 3 ? ` и ещё ${rest.length - 3}` : ""
      }.`;
    }

    merged.push({
      id: "",
      priority,
      category: primary.category,
      title: primary.title,
      detail,
      path: entry.path,
      action: entry.action,
      reasonsCount: entry.reasons.length,
    });
  }

  merged.sort(
    (a, b) =>
      b.priority - a.priority ||
      a.title.localeCompare(b.title, "ru") ||
      String(a.path).localeCompare(String(b.path), "ru")
  );

  let limited = false;
  let list = merged;
  if (merged.length > MAX_RESULT_FINDINGS) {
    list = merged.slice(0, MAX_RESULT_FINDINGS);
    limited = true;
  }

  list.forEach((finding, index) => {
    finding.id = `f-${index + 1}`;
  });

  return { list, limited, totalMerged: merged.length };
}

// ---------------------------------------------------------------------------
// Временная папка верификатора
// ---------------------------------------------------------------------------

async function deployVerifier(record) {
  const source = path.join(__dirname, "..", "verifier", "verifier.js");
  const baseTmp = app.getPath("temp") || os.tmpdir();
  const verifierDir = path.join(baseTmp, `lw-verifier-${crypto.randomBytes(4).toString("hex")}`);

  record.verifierDir = verifierDir;
  pendingDirs.add(verifierDir);

  await fsp.mkdir(verifierDir, { recursive: true });
  const sourceCode = await fsp.readFile(source);
  await fsp.writeFile(path.join(verifierDir, "verifier.js"), sourceCode);
  await fsp.mkdir(path.join(verifierDir, "work"), { recursive: true });
  markHidden(verifierDir);

  return verifierDir;
}

async function removeVerifierDir(record) {
  const dir = record.verifierDir;
  if (!dir) {
    if (record.verifierDir) pendingDirs.delete(record.verifierDir);
    return true;
  }

  for (let attempt = 0; attempt < 8; attempt++) {
    try {
      await fsp.rm(dir, { recursive: true, force: true, maxRetries: 2, retryDelay: 80 });
      pendingDirs.delete(dir);
      record.verifierDir = null;
      return true;
    } catch {
      await delay(140 * (attempt + 1));
    }
  }
  return false;
}

function cleanupAllSync() {
  for (const dir of pendingDirs) {
    try {
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 80 });
    } catch {
      /* ignore */
    }
  }
  pendingDirs.clear();
  if (active) {
    if (active.autoCloseTimer) clearTimeout(active.autoCloseTimer);
    if (active.session) {
      try {
        active.session.stop();
      } catch {
        /* ignore */
      }
    }
    active = null;
  }
}

function handleWindowClosed() {
  if (!active) return;
  if (active.autoCloseTimer) {
    clearTimeout(active.autoCloseTimer);
    active.autoCloseTimer = null;
  }
  if (active.session) {
    try {
      active.session.stop();
    } catch {
      /* ignore */
    }
  }
  const record = active;
  active = null;
  // Асинхронная очистка; синхронная страховка выполняется в before-quit.
  removeVerifierDir(record).catch(() => {});
}

async function closeAfterSuccess(record) {
  if (record.closing) return;
  record.closing = true;
  record.autoCloseTimer = null;
  await removeVerifierDir(record);
  if (record.win && !record.win.isDestroyed()) {
    record.win.close();
  } else {
    app.quit();
  }
}

// ---------------------------------------------------------------------------
// Запуск проверки
// ---------------------------------------------------------------------------

async function startScan(win) {
  if (active) {
    if (active.running) return { ok: false, error: "Проверка уже выполняется." };
    if (active.autoCloseTimer) return { ok: false, error: "Проверка уже завершена." };
    if (active.completed) return { ok: false, error: "Проверка уже завершена. Перезапустите приложение." };
  }

  const record = {
    win,
    running: true,
    completed: false,
    closing: false,
    startedAt: Date.now(),
    verifierDir: null,
    session: null,
    completedUnits: 0,
    findingsMap: new Map(),
    findById: new Map(),
    rawFindingsCount: 0,
    indexStats: null,
    autoCloseTimer: null,
    autoCloseMs: 0,
    truncated: false,
    limited: false,
  };
  active = record;

  const startedAt = Date.now();

  try {
    emitProgress(record, {
      phase: "preparing",
      phaseLabel: "ПОДГОТОВКА",
      title: "Загрузка верификатора…",
      subtitle: "Модуль проверки размещается в защищённой временной папке",
      stepText: "Подготовка верификатора",
      completedUnits: 0,
      totalUnits: TOTAL_UNITS,
      activeFraction: 0.3,
      counter: "Верификатор: инициализация…",
      stats: null,
      feed: null,
    });

    const verifierDir = await deployVerifier(record);
    await delay(450);

    const env = resolveEnvironment();
    const initMessage = {
      roots: env.roots,
      localAppData: env.localAppData,
      appData: env.appData,
      workDir: path.join(verifierDir, "work"),
      verifierDir,
    };

    let lastIndexEmit = 0;
    const session = new VerifierSession({
      verifierDir,
      initMessage,
      onIndexProgress: (message) => {
        const now = Date.now();
        if (now - lastIndexEmit < 110) return;
        lastIndexEmit = now;
        const files = Number(message.files) || 0;
        const dirs = Number(message.dirs) || 0;
        emitProgress(record, {
          phase: "indexing",
          phaseLabel: "ПОДГОТОВКА",
          title: "Индексация файлов…",
          subtitle: "Верификатор изучает файлы в области поиска",
          stepText: "Индексация файлов",
          completedUnits: 0,
          totalUnits: TOTAL_UNITS,
          activeFraction: 0.38 + 0.5 * (1 - 1 / (1 + files / 700)),
          counter: `Найдено файлов: ${formatNumber(files)} · папок: ${formatNumber(dirs)}`,
          stats: { files, dirs },
          feed: null,
        });
      },
    });
    record.session = session;

    const indexStats = await session.start();
    record.indexStats = indexStats;

    if (indexStats.truncated) record.truncated = true;
    if (record.win.isDestroyed()) throw new Error("Окно проверки закрыто");

    record.completedUnits = 1;

    for (let i = 0; i < SCAN_STEPS.length; i++) {
      if (Date.now() - startedAt > TOTAL_TIMEOUT_MS) {
        throw new Error("Проверка превысила общий лимит времени");
      }
      const step = SCAN_STEPS[i];
      emitScanningProgress(record, step, record.completedUnits, i + 1);

      const stepDelay = getTestStepDelayMs();
      if (stepDelay) await delay(stepDelay);

      const result = await session.feed(step, STEP_TIMEOUT_MS);
      mergeFindings(record, result.findings || []);
      if (result.truncated) record.truncated = true;
      record.completedUnits++;

      await delay(65);
    }

    session.stop();
    record.session = null;

    const finalized = finalizeFindings(record);
    record.rawFindingsCount = finalized.list.length;
    record.limited = finalized.limited;
    record.findById = new Map(finalized.list.map((f) => [f.id, f]));
    record.running = false;
    record.completed = true;

    const durationMs = Date.now() - startedAt;
    const stats = {
      files: indexStats.files || 0,
      dirs: indexStats.dirs || 0,
      bytes: indexStats.bytes || 0,
      roots: indexStats.roots || [],
      steps: SCAN_STEPS.length,
      signatures: SIGNATURE_STEPS.length,
      systemChecks: SYSTEM_STEPS.length,
      durationMs,
      truncated: Boolean(record.truncated),
      limited: Boolean(record.limited),
    };

    const status = finalized.list.length ? "error" : "success";
    const autoCloseMs = status === "success" ? getAutoCloseMs() : 0;

    emitProgress(record, {
      phase: "done",
      phaseLabel: status === "success" ? "ГОТОВО" : "ERROR",
      title: status === "success" ? "Проверка завершена" : "Обнаружены совпадения",
      subtitle: "",
      stepText: `${SCAN_STEPS.length} / ${SCAN_STEPS.length}`,
      completedUnits: TOTAL_UNITS,
      totalUnits: TOTAL_UNITS,
      activeFraction: 0,
      percent: 100,
      counter: counterFor(record),
      stats: { files: indexStats.files || 0, dirs: indexStats.dirs || 0 },
      feed: null,
    });

    const holdDone = getTestHoldDoneMs();
    if (holdDone) await delay(holdDone);

    if (status === "success") {
      record.autoCloseMs = autoCloseMs;
      record.autoCloseTimer = setTimeout(() => {
        closeAfterSuccess(record).catch(() => {});
      }, autoCloseMs);
      // Папка верификатора остаётся скрытой до автоматического закрытия
      // и удаляется вместе с временными файлами.
    } else {
      await delay(120);
      await removeVerifierDir(record);
    }

    return {
      ok: true,
      status,
      findings: finalized.list,
      stats,
      autoCloseMs,
    };
  } catch (error) {
    record.running = false;
    record.completed = true;
    record.limited = false;

    if (record.session) {
      try {
        record.session.stop();
      } catch {
        /* ignore */
      }
      record.session = null;
    }

    await delay(100);
    await removeVerifierDir(record);

    if (active === record) active = null;

    return {
      ok: false,
      error: String((error && error.message) || "Не удалось выполнить проверку"),
    };
  }
}

// ---------------------------------------------------------------------------
// Открытие находок и запуск обнаруженного браузера
// ---------------------------------------------------------------------------

/**
 * Куда установлены браузеры. Для Chromium-браузеров профиль открывается через
 * --profile-directory, для Firefox-подобных — через -profile <папка профиля>.
 * Если исполняемый файл не найден или запуск не удался, открывается браузер
 * по умолчанию через shell.openExternal().
 */
const BROWSER_LAUNCHERS = {
  chrome: { family: "chromium", vendorDirs: [["Google", "Chrome"], ["Google", "Chrome Beta"], ["Google", "Chrome SxS"]], exeNames: ["chrome.exe"] },
  edge: { family: "chromium", vendorDirs: [["Microsoft", "Edge"], ["Microsoft", "Edge Beta"], ["Microsoft", "Edge Dev"], ["Microsoft", "Edge Canary"]], exeNames: ["msedge.exe"] },
  brave: { family: "chromium", vendorDirs: [["BraveSoftware", "Brave-Browser"], ["BraveSoftware", "Brave-Browser-Beta"], ["BraveSoftware", "Brave-Browser-Nightly"]], exeNames: ["brave.exe"] },
  yandex: { family: "chromium", vendorDirs: [["Yandex", "YandexBrowser"]], exeNames: ["browser.exe"] },
  vivaldi: { family: "chromium", vendorDirs: [["Vivaldi"]], exeNames: ["vivaldi.exe"] },
  chromium: { family: "chromium", vendorDirs: [["Chromium"]], exeNames: ["chrome.exe"] },
  thorium: { family: "chromium", vendorDirs: [["Thorium"]], exeNames: ["thorium.exe", "chrome.exe"] },
  iron: { family: "chromium", vendorDirs: [["SRWare Iron"], ["Iron"]], exeNames: ["iron.exe", "chrome.exe"] },
  dragon: { family: "chromium", vendorDirs: [["Comodo", "Dragon"]], exeNames: ["dragon.exe"] },
  coccoc: { family: "chromium", vendorDirs: [["CocCoc", "Browser"]], exeNames: ["browser.exe", "coccoc.exe"] },
  epic: { family: "chromium", vendorDirs: [["Epic Privacy Browser"]], exeNames: ["EpicPrivacyBrowser.exe"] },
  avast: { family: "chromium", vendorDirs: [["Avast Software", "Avast Secure Browser"], ["AVAST Software", "Browser"]], exeNames: ["AvastBrowser.exe", "browser.exe"] },
  avg: { family: "chromium", vendorDirs: [["AVG Software", "AVG Secure Browser"], ["AVG", "AVG Secure Browser"]], exeNames: ["AVGBrowser.exe", "browser.exe"] },
  ccleaner: { family: "chromium", vendorDirs: [["CCleaner Browser"], ["Avantage", "CCleaner Browser"]], exeNames: ["CCleanerBrowser.exe", "browser.exe"] },
  maxthon: { family: "chromium", vendorDirs: [["Maxthon"]], exeNames: ["maxthon.exe"] },
  whale: { family: "chromium", vendorDirs: [["Naver", "Whale"]], exeNames: ["whale.exe"] },
  atom: { family: "chromium", vendorDirs: [["Atom"]], exeNames: ["atom.exe"] },
  kometa: { family: "chromium", vendorDirs: [["Kometa"]], exeNames: ["kometa.exe"] },
  orbitum: { family: "chromium", vendorDirs: [["Orbitum"]], exeNames: ["orbitum.exe"] },
  amigo: { family: "chromium", vendorDirs: [["Amigo"]], exeNames: ["amigo.exe"] },
  torch: { family: "chromium", vendorDirs: [["Torch"]], exeNames: ["torch.exe"] },
  uran: { family: "chromium", vendorDirs: [["Uran"]], exeNames: ["uran.exe"] },
  iridium: { family: "chromium", vendorDirs: [["Iridium"]], exeNames: ["iridium.exe"] },
  nichrome: { family: "chromium", vendorDirs: [["Nichrome"]], exeNames: ["nichrome.exe"] },
  centbrowser: { family: "chromium", vendorDirs: [["CentBrowser"]], exeNames: ["centbrowser.exe", "chrome.exe"] },
  slimjet: { family: "chromium", vendorDirs: [["Slimjet"]], exeNames: ["slimjet.exe"] },
  sputnik: { family: "chromium", vendorDirs: [["Sputnik"]], exeNames: ["sputnik.exe"] },
  browser360: { family: "chromium", vendorDirs: [["360Chrome", "Chrome"]], exeNames: ["360chrome.exe", "chrome.exe"] },
  arc: { family: "chromium", vendorDirs: [["Arc"]], exeNames: ["Arc.exe"] },
  duckduckgo: { family: "chromium", vendorDirs: [["DuckDuckGo"]], exeNames: ["DuckDuckGo.exe"] },
  opera: { family: "chromium", customDirs: [["Programs", "Opera"]], exeNames: ["opera.exe", "launcher.exe"], noProfileArg: true },
  operagx: { family: "chromium", customDirs: [["Programs", "Opera GX"], ["Programs", "Opera"]], exeNames: ["opera.exe", "launcher.exe"], noProfileArg: true },
  firefox: { family: "firefox", vendorDirs: [["Mozilla Firefox"]], exeNames: ["firefox.exe"] },
  waterfox: { family: "firefox", vendorDirs: [["Waterfox"]], exeNames: ["waterfox.exe"] },
  librewolf: { family: "firefox", vendorDirs: [["LibreWolf"]], exeNames: ["librewolf.exe"] },
  zen: { family: "firefox", vendorDirs: [["Zen Browser"]], exeNames: ["zen.exe"] },
  floorp: { family: "firefox", vendorDirs: [["Floorp"]], exeNames: ["floorp.exe"] },
  palemoon: { family: "firefox", vendorDirs: [["Pale Moon"]], exeNames: ["palemoon.exe"] },
  mullvad: { family: "firefox", vendorDirs: [["Mullvad", "Mullvad Browser"]], exeNames: ["firefox.exe"] },
};

function findBrowserExecutable(browserId) {
  const spec = BROWSER_LAUNCHERS[browserId];
  if (!spec) return null;

  const home = app.getPath("home");
  const local = process.env.LOCALAPPDATA || path.join(home, "AppData", "Local");
  const pf = process.env.ProgramFiles || "C:\\Program Files";
  const pf86 = process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)";

  const candidates = [];
  if (spec.customDirs) {
    for (const parts of spec.customDirs) {
      for (const exeName of spec.exeNames) {
        candidates.push(path.join(local, ...parts, exeName));
        candidates.push(path.join(pf, ...parts, exeName));
        candidates.push(path.join(pf86, ...parts, exeName));
      }
    }
  } else {
    for (const vendor of spec.vendorDirs) {
      for (const exeName of spec.exeNames) {
        if (spec.family === "firefox") {
          candidates.push(path.join(pf, ...vendor, exeName));
          candidates.push(path.join(pf86, ...vendor, exeName));
          candidates.push(path.join(local, ...vendor, exeName));
          candidates.push(path.join(local, "Programs", ...vendor, exeName));
        } else {
          candidates.push(path.join(local, ...vendor, "Application", exeName));
          candidates.push(path.join(pf, ...vendor, "Application", exeName));
          candidates.push(path.join(pf86, ...vendor, "Application", exeName));
        }
      }
    }
  }

  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate)) return candidate;
    } catch {
      /* некорректный путь — пробуем следующий */
    }
  }
  return null;
}

function launchDetectedBrowser(action) {
  return new Promise((resolve) => {
    if (!action || action.url !== TARGET_URL) {
      resolve(false);
      return;
    }
    // В автотестах запуск реального браузера отключается, чтобы не открывать окна.
    if (!app.isPackaged && process.env.LW_CHECKER_TEST_NO_BROWSER_LAUNCH === "1") {
      resolve(false);
      return;
    }

    const spec = BROWSER_LAUNCHERS[action.browserId];
    const exe = findBrowserExecutable(action.browserId);
    if (!spec || !exe) {
      resolve(false);
      return;
    }

    let args;
    if (spec.family === "firefox") {
      if (
        action.profileDir &&
        typeof action.profileDir === "string" &&
        fs.existsSync(action.profileDir)
      ) {
        args = ["-profile", action.profileDir, TARGET_URL];
      } else {
        args = [TARGET_URL];
      }
    } else if (
      !spec.noProfileArg &&
      action.profileName &&
      typeof action.profileName === "string" &&
      /^(?:Default|Profile \d+)$/i.test(action.profileName)
    ) {
      args = [`--profile-directory=${action.profileName}`, TARGET_URL];
    } else {
      args = [TARGET_URL];
    }

    let child;
    try {
      child = spawn(exe, args, { detached: true, stdio: "ignore", windowsHide: false });
    } catch {
      resolve(false);
      return;
    }

    let settled = false;
    const finish = (ok) => {
      if (settled) return;
      settled = true;
      if (ok) {
        try {
          child.unref();
        } catch {
          /* ignore */
        }
      }
      resolve(ok);
    };
    child.once("spawn", () => finish(true));
    child.once("error", () => finish(false));
    setTimeout(() => finish(false), 1200);
  });
}

async function openFinding(findingId) {
  if (!active || !active.findById) {
    return { ok: false, error: "Результаты проверки недоступны" };
  }
  const finding = active.findById.get(String(findingId));
  if (!finding) return { ok: false, error: "Элемент не найден в результатах" };

  const action = finding.action || {};
  if (action.type === "info") {
    return {
      ok: true,
      type: "info",
      message: action.message || "Это запись реестра или журнала — подробности указаны в описании.",
    };
  }
  if (action.type === "open-url") {
    if (action.url !== TARGET_URL) return { ok: false, error: "Недопустимая ссылка" };
    try {
      const launched = await launchDetectedBrowser(action);
      if (!launched) await shell.openExternal(TARGET_URL);
      return { ok: true, type: "url", launchedInDetectedBrowser: launched };
    } catch (error) {
      try {
        await shell.openExternal(TARGET_URL);
        return { ok: true, type: "url", launchedInDetectedBrowser: false };
      } catch {
        return { ok: false, error: String((error && error.message) || error) };
      }
    }
  }

  if (action.type === "select-file" && typeof action.path === "string") {
    const target = action.path;
    try {
      if (fs.existsSync(target)) {
        shell.showItemInFolder(target);
        return { ok: true, type: "file" };
      }
      const parent = path.dirname(target);
      if (fs.existsSync(parent)) {
        await shell.openPath(parent);
        return { ok: true, type: "folder" };
      }
    } catch (error) {
      return { ok: false, error: String((error && error.message) || error) };
    }
  }

  return { ok: false, error: "Элемент больше не существует на диске" };
}

/**
 * Сброс завершённой проверки с ошибкой при возврате в главное меню.
 * Успешную проверку с активным таймером автозакрытия сбросить нельзя.
 */
function resetScanState() {
  if (!active) return true;
  if (active.running) return false;
  if (active.autoCloseTimer) return false;
  if (active.session) {
    try {
      active.session.stop();
    } catch {
      /* ignore */
    }
    active.session = null;
  }
  const record = active;
  active = null;
  if (record.verifierDir) removeVerifierDir(record).catch(() => {});
  return true;
}

module.exports = {
  startScan,
  openFinding,
  resetScanState,
  handleWindowClosed,
  cleanupAllSync,
};
