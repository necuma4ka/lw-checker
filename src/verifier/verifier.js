"use strict";

/**
 * LW Checker Verifier — скрытый рабочий процесс проверки.
 *
 * Запускается через utilityProcess.fork() из main-процесса. Не создаёт окон и
 * не показывает ничего пользователю. Получает команды через parentPort:
 *   { type: "init", roots, localAppData, appData, workDir, verifierDir }
 *   { type: "feed", step: { id, kind, input, label } }
 * Отвечает сообщениями index-progress / ready / result / error.
 */

const fs = require("node:fs");
const fsp = fs.promises;
const path = require("node:path");
const zlib = require("node:zlib");

let DatabaseSync = null;
try {
  ({ DatabaseSync } = require("node:sqlite"));
} catch {
  DatabaseSync = null;
}

const TARGET_URL = "https://systemdlc.com/";
const MB = 1024 * 1024;
const KB = 1024;

const MAX_FILES = 80000;
const MAX_DIRS = 25000;
const MAX_TOTAL = 105000;
const MAX_DEPTH = 14;
const INDEX_BUDGET_MS = 32000;
const MAX_ZIP_CACHE = 2500;
const MAX_FINDINGS_PER_STEP = 350;

const WEAK_TOKENS = new Set([
  "airplane", "antileak", "ares", "astolfo", "aura", "blackberry", "blackout", "bleach", "blade",
  "brainfreeze", "breaker", "bypass", "cheat", "chest", "coffee", "delta", "destroy",
  "disintegrated", "duper", "elysium", "eternity", "excellent", "expa", "extra", "external", "ezz",
  "flare", "flux", "free", "future", "ghost", "grim", "haiku", "hack", "hitbox", "hotbar", "impact",
  "jessica", "jigsaw", "kilo", "kronos", "kryptonite", "legion", "mars", "melon", "meteor", "miner",
  "moving", "neat", "nicotine", "nightmare", "nova", "null", "oxygen", "phobos", "pivo", "postman",
  "prestige", "progreso", "protocol", "pyro", "recode", "resilience", "ricardo", "rich", "rockstar",
  "shoreline", "shit", "sight", "sigma", "sonar", "stardust", "stealer", "tomato", "tools", "velocity",
  "venus", "vertex", "walk", "wild", "wise", "wolfram", "xenon", "zenith", "zeta",
]);

/** Имена из исходных списков, которые являются легальными модами/плагинами/лаунчерами. */
const ALLOW_TOKENS = new Set([
  "viaversion", "viabackwards", "viarewind", "viafabric", "viaforge", "viaproxy", "vialoader",
  "viamcp", "viafriend", "worldedit", "replaymod", "schematica", "tweakeroo", "voxelmap",
  "invmove", "itemscroller", "inventoryprofilesnext", "inventorytotem", "librarian_trade_finder",
  "feather", "easyanticheat", "mobhealthbar", "playerhealthindicators", "legacylauncher",
  "clientcommands", "savesearcher", "elytra",
]);

/**
 * Дополнительные высокоточные имена чит-клиентов из открытых источников:
 * Wurst7, Meteor Client, LiquidBounce, ThunderHack, Aoba, BleachHack, 3arthh4ck,
 * каталоги mc-cheats.com, minecrafthackedclients.com, ZygoteCode/Minecraft-Lists,
 * AGENTISNUM1/1.16-1.21-client-archive и др.
 */
const EXTRA_CHEAT_TOKENS = [
  "meteor-client", "meteorclient", "wurst7", "catlean", "aoba", "schizoid", "korppu",
  "waifuhax", "bthack", "ttcclient", "geoware", "3arthh4ck", "earthhack", "earthhack-fabric",
  "lavabounce", "pojavbounce", "numbyhack", "cheatutils", "dupeutils", "soarclient", "grassware",
  "kenzo101", "boze", "ravenbpp", "ravenxd", "mioclient", "prestigeclient", "grimclient",
  "bloodyclient", "jexclient", "luminaclient", "coffeeclient", "melonclient", "nullpoint",
  "oyvey", "silkcc", "infiniteclient", "namiclient", "anantaclient", "travelclient", "kiwiclient",
  "kanaclient", "anarchymod", "escapeclient", "sigmutils", "weepcraft", "hybridhacker", "moudoux",
  "evilhack", "fusionploit", "fusionx", "kronik", "omikron", "parallaxa", "alphaanticlient",
  "nohacksallowed", "zecrus", "kr0w", "futureclient", "rusherhack", "vapev4",
];

/** Mod ID из fabric.mod.json / mods.toml / mcmod.info, однозначно указывающие на чит-клиент. */
const KNOWN_CHEAT_MOD_IDS = new Set([
  "meteor-client", "wurst", "liquidbounce", "thunderhack", "aoba", "bleachhack",
  "earthhack-fabric", "baritone", "impact", "aristois", "sigma", "wolfram",
]);

/** Пути классов внутри JAR, встречающиеся у реальных чит-клиентов. */
const KNOWN_CHEAT_PACKAGES = [
  "net/wurstclient/",
  "meteordevelopment/meteorclient/",
  "net/ccbluex/liquidbounce/",
  "thunder/hack/",
  "net/aoba/",
  "org/bleachhack/",
  "me/earth/earthhack/",
];

const JAR_META_BASENAMES = new Set([
  "fabric.mod.json", "mods.toml", "neoforge.mods.toml", "mcmod.info", "plugin.yml",
  "manifest.mf", "litemod.json",
]);

/** Общие (weak) имена ищутся только как точное имя исполняемого файла/архива. */
const WEAK_ALLOWED_EXTS = new Set([
  ".jar", ".exe", ".dll", ".zip", ".akr", ".celka", ".wex", ".sraka", ".bat", ".cmd", ".ps1",
  ".vbs", ".vbe", ".wsf", ".scr", ".com", ".msi", ".lnk", ".url",
]);

/** Блок 3 (точные размеры без *.jar) применяется к файлам, которые могут быть читом/конфигом. */
const SIZE_ANY_ALLOWED_EXTS = new Set([
  ".jar", ".exe", ".dll", ".zip", ".rar", ".7z", ".class", ".bat", ".cmd", ".ps1", ".vbs", ".vbe",
  ".wsf", ".scr", ".com", ".msi", ".lnk", ".url", ".akr", ".celka", ".wex", ".sraka", ".json",
  ".toml", ".cfg", ".txt", ".dat", ".properties", ".ini", ".conf", ".yml", ".yaml", ".xml", ".log",
  ".bin", ".tmp", ".cache", ".py", ".js", ".lua", ".sh", ".sys", ".ocx", ".cpl", ".drv", ".reg",
  ".inf", ".manifest", ".old", ".bak",
]);

const JAR_INSPECT_BUDGET_MS = 3000;
const JAR_META_BUDGET_MS = 6500;

const KNOWN_EXTS = new Set([
  ".jar", ".exe", ".dll", ".zip", ".json", ".toml", ".txt", ".cfg", ".properties", ".yml",
  ".yaml", ".dat", ".log", ".bat", ".cmd", ".ps1", ".class", ".java", ".png", ".jpg", ".jpeg",
  ".webp", ".gif", ".svg", ".ico", ".ini", ".conf", ".md", ".html", ".htm", ".js", ".ts", ".tsx",
  ".jsx", ".css", ".xml", ".mcmeta", ".mcpack", ".mcaddon", ".litematic", ".schem", ".schematic",
  ".nbt", ".optifine", ".shader", ".bak", ".old", ".tmp", ".db", ".sqlite", ".dylib", ".so",
  ".py", ".rb", ".sh", ".vbs", ".scr", ".msi", ".lnk", ".url", ".lock", ".crdownload", ".part",
  ".download", ".torrent",
]);

const VERSION_RE =
  /^((?:1\.21\.(?:1[1-9]|[2-9]\d)|1\.2[2-9](?:\.\d+)*|(?:2[6-9]|3[0-9])\.\d+(?:\.\d+)*))(?!\d|\.\d)$/i;

const PRUNE_ALWAYS = new Set([
  "node_modules", ".git", ".svn", ".hg", "__pycache__", ".venv", "venv", ".tox", ".gradle",
  ".next", ".nuxt", ".cache", "cache", "caches", "code cache", "gpucache", "dawncache",
  "dawngraphitecache", "dawnwebgpucache", "grshadercache", "shadercache", "service worker",
  "crashpad", "crashdumps", "minidumps", "blob_storage", "packages", "windowsapps",
  "$recycle.bin", "system volume information", "google", "microsoft", "mozilla", "bravesoftware",
  "yandex", "opera software", "vivaldi", "chromium", "tor browser", "waterfox", "librewolf",
  "moonchild productions", "indexeddb", "local storage", "session storage", "databases",
  "shared dictionary", "build", "target", "coverage", ".idea", ".vs", "tdata", "shadercache",
  "gpucache", "dawncache", ".parcel-cache", ".turbo", ".svelte-kit", ".angular", "bower_components",
  "libraries", ".paper-remapped", ".m2", "region", "entities", "poi", "playerdata",
  "advancements", "stats", "datapacks", "crash-reports", "timings",
]);

const MINECRAFT_EXTRA_PRUNE = new Set([
  "versions", "libraries", "assets", "saves", "screenshots", "logs", "crash-reports",
  "resourcepacks", "shaderpacks", "replay_recordings", "webcache", "webcache2", "local",
  "runtime", "jre", "natives", "backups", "logs", "downloads", "installer",
]);

const TEMP_PRUNE_RE =
  /^(npm-|pip-|opencode|electron-|playwright|vscode|claude|codex|cursor|windsurf|zed|uv-|go-build|chocolatey|wix|squirrel|is-|pkg|jpackage|msi|nvidia|node-gyp|cypress|puppeteer|sharp|v8-compile-cache|ruby|composer|php|nuget|dotnet|jetbrains|pycharm|idea|webstorm|discord|slack|teams|zoom|skype|google|microsoft|mozilla|firefox|opera|yandex|brave|chromium|tmp|temp|lw-verifier-)/i;

const SUSPICIOUS_TORRENT_EXTS = new Set([
  ".exe", ".dll", ".jar", ".bat", ".cmd", ".ps1", ".vbs", ".vbe", ".js", ".jse", ".wsf", ".wsh",
  ".scr", ".com", ".pif", ".msi", ".lnk", ".reg",
]);

const COOKIE_SAFE_RE =
  /^(?:_ga.*|_gid|_gat.*|_gcl.*|_ym.*|_fbp|_fbc|__cf.*|cf_clearance|_dd_s|_tt.*|ttclid|_scid|_sctr|_uetsid|_uetvid|ajs_.*|amp_.*|intercom.*|__stripe.*|mp_.*|_hj.*|_clck|_clsk|_pin_unauth|_shopify.*|geo_country|cookie_consent|.*consent.*|theme|lang|locale|currency|timezone|csrf.*|xsrf.*|x-xsrf-token)$/i;
const COOKIE_AUTH_RE =
  /(remember|auth|token|jwt|access|refresh|logged|login|user|account|uid|member|identity|profile|pass|systemdlc)/i;
const COOKIE_SESSION_RE = /(session|sess|sid|phpsessid|laravel_session)/i;
const LOCAL_AUTH_KEY_RE =
  /(access_token|refresh_token|auth_token|session_token|sessionid|jwt|bearer|systemdlc_token|user_token|authdata|auth_data|logged_in|is_logged)/i;

const state = {
  initialized: false,
  roots: [],
  localAppData: "",
  appData: "",
  workDir: "",
  verifierDir: "",
  files: [],
  dirs: [],
  indexStats: null,
  zipCache: new Map(),
  nameTokens: [],
  nameCtx: null,
  jarMetaCache: new Map(),
  resultCache: new Map(),
  dbSeq: 0,
};

// ---------------------------------------------------------------------------
// Связь с main-процессом
// ---------------------------------------------------------------------------

function post(message) {
  if (process.parentPort) process.parentPort.postMessage(message);
  else if (typeof process.send === "function") process.send(message);
}

function delaySync(ms) {
  const sab = new SharedArrayBuffer(4);
  Atomics.wait(new Int32Array(sab), 0, 0, ms);
}

async function onMessage(eventOrMessage) {
  const message = eventOrMessage && eventOrMessage.data !== undefined ? eventOrMessage.data : eventOrMessage;
  if (!message || typeof message !== "object") return;

  try {
    if (message.type === "init") {
      await handleInit(message);
    } else if (message.type === "feed") {
      const step = message.step || {};
      const cacheKey = `${step.kind}|${step.input}`;
      let cached = state.resultCache.get(cacheKey);
      if (!cached) {
        const result = await handleStep(step);
        cached = {
          type: "result",
          id: step.id,
          findings: result.findings || [],
          summary: result.summary || "",
          meta: result.meta || {},
          truncated: Boolean(result.truncated),
        };
        state.resultCache.set(cacheKey, cached);
      }
      post({ ...cached, id: step.id });
    } else if (message.type === "shutdown") {
      process.exit(0);
    }
  } catch (error) {
    post({
      type: "error",
      id: message.step ? message.step.id : null,
      message: String((error && error.message) || error),
    });
  }
}

if (process.parentPort) process.parentPort.on("message", onMessage);
else process.on("message", onMessage);

// ---------------------------------------------------------------------------
// Индексация файловой области
// ---------------------------------------------------------------------------

function extOf(name) {
  const lower = name.toLowerCase();
  const idx = lower.lastIndexOf(".");
  return idx > 0 ? lower.slice(idx) : "";
}

function stripKnownExt(name) {
  const lower = name.toLowerCase();
  const idx = lower.lastIndexOf(".");
  if (idx > 0 && KNOWN_EXTS.has(lower.slice(idx))) return name.slice(0, idx);
  return name;
}

function splitCamel(value) {
  return String(value)
    .replace(/([a-zа-яё])([A-ZА-ЯЁ])/g, "$1 $2")
    .replace(/([A-ZА-ЯЁ])([A-ZА-ЯЁ][a-zа-яё])/g, "$1 $2")
    .replace(/([A-Za-zА-Яа-яЁё])(\d)/g, "$1 $2")
    .replace(/(\d)([A-Za-zА-Яа-яЁё])/g, "$1 $2")
    .replace(/[^A-Za-zА-Яа-яЁё0-9]+/g, " ")
    .trim()
    .toLowerCase();
}

function cleanNumber(n) {
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
}

function formatBytes(bytes) {
  if (bytes >= MB) return `${(bytes / MB).toFixed(2).replace(".", ",")} МБ`;
  if (bytes >= KB) return `${(bytes / KB).toFixed(1).replace(".", ",")} КБ`;
  return `${bytes} Б`;
}

function shortenSnippet(text, max = 180) {
  const clean = String(text).replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max - 1)}…`;
}

/** Скрывает технический домен в тексте находок: в интерфейсе он называется сайтом авторизации. */
function maskAuthDomain(text) {
  return String(text).replace(/systemdlc\.com/gi, "сайт авторизации");
}

function shouldPruneDir(full, name, root, parentDir) {
  const lowerName = name.toLowerCase();
  const fullLower = full.toLowerCase();

  if (PRUNE_ALWAYS.has(lowerName)) return true;
  if (lowerName.startsWith("lw-verifier-")) return true;

  const verifierDirLower = (state.verifierDir || "").toLowerCase();
  if (verifierDirLower && (fullLower === verifierDirLower || fullLower.startsWith(verifierDirLower + path.sep))) {
    return true;
  }

  const segments = fullLower.split(/[\\/]+/);
  const launcherTree = segments.some((s) =>
    [".minecraft", "minecraft", ".tlauncher", ".tlegacy", ".lunarclient", ".feather", ".badlion",
      ".prismlauncher", ".gdlauncher"].includes(s)
  );
  if (launcherTree && MINECRAFT_EXTRA_PRUNE.has(lowerName)) return true;

  if (root && root.role === "local" && parentDir) {
    // Temp не обходим целиком (там много кэшей); JavaLauncher.log проверяется отдельно.
    if (
      lowerName === "temp" &&
      path.resolve(parentDir).toLowerCase() === path.resolve(root.path).toLowerCase()
    ) {
      return true;
    }

    const tempPrefix = (path.join(root.path, "Temp") + path.sep).toLowerCase();
    if (fullLower.startsWith(tempPrefix)) {
      if (TEMP_PRUNE_RE.test(lowerName)) return true;
      if (lowerName.includes("cache")) return true;
      if (lowerName.startsWith("playwright")) return true;
      if (lowerName.startsWith("chromium")) return true;
      if (lowerName.includes("electron")) return true;
    }
  }

  return false;
}

function buildIndex(roots) {
  const files = [];
  const dirs = [];
  let truncated = false;
  let depthLimited = false;
  const startedAt = Date.now();
  let lastProgressAt = 0;

  const uniqueRoots = [];
  const seenRootLower = [];
  for (const rawRoot of roots) {
    if (!rawRoot || !rawRoot.path) continue;
    const resolved = path.resolve(rawRoot.path);
    const lower = resolved.toLowerCase();
    if (seenRootLower.some((r) => lower === r || lower.startsWith(r + path.sep))) continue;
    let stat;
    try {
      stat = fs.statSync(resolved);
    } catch {
      continue;
    }
    if (!stat.isDirectory()) continue;
    seenRootLower.push(lower);
    const fileBudget =
      Number(rawRoot.fileBudget) > 0 ? Math.min(MAX_FILES, Number(rawRoot.fileBudget)) : MAX_FILES;
    const dirBudget =
      Number(rawRoot.dirBudget) > 0 ? Math.min(MAX_DIRS, Number(rawRoot.dirBudget)) : MAX_DIRS;
    uniqueRoots.push({
      ...rawRoot,
      path: resolved,
      fileBudget,
      dirBudget,
      fileCount: 0,
      dirCount: 0,
      stopped: false,
      limited: false,
    });
  }

  const stack = [];
  for (let i = uniqueRoots.length - 1; i >= 0; i--) {
    stack.push({ dir: uniqueRoots[i].path, depth: 0, root: uniqueRoots[i] });
  }

  while (stack.length) {
    if (
      files.length + dirs.length >= MAX_TOTAL ||
      files.length >= MAX_FILES ||
      dirs.length >= MAX_DIRS ||
      Date.now() - startedAt > INDEX_BUDGET_MS
    ) {
      truncated = true;
      break;
    }

    const current = stack.pop();
    const root = current.root;
    if (root.stopped) continue;
    let entries;
    try {
      entries = fs.readdirSync(current.dir, { withFileTypes: true });
    } catch {
      continue;
    }

    const childDirs = [];
    for (const entry of entries) {
      if (Date.now() - startedAt > INDEX_BUDGET_MS) {
        truncated = true;
        break;
      }
      if (root.fileCount >= root.fileBudget || root.dirCount >= root.dirBudget) {
        root.stopped = true;
        root.limited = true;
        break;
      }
      if (
        files.length + dirs.length >= MAX_TOTAL ||
        files.length >= MAX_FILES ||
        dirs.length >= MAX_DIRS
      ) {
        truncated = true;
        break;
      }
      if (entry.isSymbolicLink()) continue;

      const name = entry.name;
      const full = path.join(current.dir, name);

      if (entry.isDirectory()) {
        if (shouldPruneDir(full, name, current.root, current.dir)) continue;
        dirs.push({ p: full, n: name, l: name.toLowerCase() });
        root.dirCount++;
        if (current.depth >= MAX_DEPTH) {
          depthLimited = true;
          continue;
        }
        childDirs.push({ dir: full, depth: current.depth + 1, root });
      } else if (entry.isFile()) {
        let stat;
        try {
          stat = fs.statSync(full);
        } catch {
          continue;
        }
        if (!stat.isFile()) continue;
        files.push({
          p: full,
          n: name,
          l: name.toLowerCase(),
          ext: extOf(name),
          size: stat.size,
        });
        root.fileCount++;
      }

      if (Date.now() - lastProgressAt > 140) {
        lastProgressAt = Date.now();
        post({ type: "index-progress", files: files.length, dirs: dirs.length });
      }
    }

    for (let i = childDirs.length - 1; i >= 0; i--) stack.push(childDirs[i]);
  }

  let totalBytes = 0;
  for (const f of files) totalBytes += f.size;
  if (uniqueRoots.some((r) => r.limited)) truncated = true;

  post({ type: "index-progress", files: files.length, dirs: dirs.length });

  return {
    files,
    dirs,
    stats: {
      files: files.length,
      dirs: dirs.length,
      bytes: totalBytes,
      roots: uniqueRoots.map((r) => r.label || r.path),
      truncated,
      depthLimited,
      elapsedMs: Date.now() - startedAt,
    },
  };
}

async function handleInit(message) {
  state.roots = Array.isArray(message.roots) ? message.roots : [];
  state.localAppData = message.localAppData || "";
  state.appData = message.appData || "";
  state.verifierDir = message.verifierDir || "";
  state.workDir = message.workDir || path.join(state.verifierDir || "", "work");
  await fsp.mkdir(state.workDir, { recursive: true });

  state.zipCache = new Map();
  state.jarMetaCache = new Map();
  state.nameTokens = [...EXTRA_CHEAT_TOKENS];
  state.nameCtx = null;
  state.resultCache = new Map();
  state.dbSeq = 0;

  const index = buildIndex(state.roots);
  state.files = index.files;
  state.dirs = index.dirs;
  state.indexStats = index.stats;
  state.initialized = true;

  post({ type: "ready", stats: index.stats });
}

// ---------------------------------------------------------------------------
// Умный поиск сигнатур в именах
// ---------------------------------------------------------------------------

function parseNameTokens(raw) {
  return String(raw || "")
    .split("|")
    .map((t) => t.trim())
    .filter(Boolean);
}

function getNameCtx() {
  if (state.nameCtx) return state.nameCtx;

  const unique = new Map();
  for (const raw of state.nameTokens) {
    const clean = String(raw).trim();
    if (!clean) continue;
    const low = clean.toLowerCase();
    if (low === "1.16.5") continue;
    if (ALLOW_TOKENS.has(low)) continue;
    if (!unique.has(low)) unique.set(low, clean);
  }

  const ctx = {
    ext: [],
    dotted: [],
    strongByWord: new Map(),
    weakByCompact: new Map(),
    multi: [],
    compactStrong: [],
    allStrong: [],
  };

  for (const [low, raw] of unique) {
    if (/^\.(akr|celka|sraka|wex)$/.test(low)) {
      ctx.ext.push({ raw, low, weak: false });
      continue;
    }

    if (low.includes(".")) {
      const info = { raw, low, spaced: splitCamel(raw), compact: splitCamel(raw).replace(/ /g, ""), weak: false };
      ctx.dotted.push(info);
      ctx.allStrong.push(info);
      continue;
    }

    const spaced = splitCamel(raw);
    const compact = spaced.replace(/ /g, "");
    const weak = WEAK_TOKENS.has(low);
    const info = { raw, low, spaced, compact, weak, multi: spaced.includes(" ") };
    if (!spaced) continue;

    if (info.multi) {
      ctx.multi.push(info);
      if (!weak) {
        ctx.allStrong.push(info);
        if (compact.length >= 4) ctx.compactStrong.push(info);
      }
    } else if (weak) {
      if (!ctx.weakByCompact.has(compact)) ctx.weakByCompact.set(compact, info);
    } else {
      if (!ctx.strongByWord.has(spaced)) ctx.strongByWord.set(spaced, info);
      ctx.allStrong.push(info);
      if (spaced.length >= 5) ctx.compactStrong.push(info);
    }
  }

  state.nameCtx = ctx;
  return ctx;
}

function matchName(name, isDir, ctx) {
  const rawLower = name.toLowerCase();
  const matched = [];
  const seen = new Set();
  const add = (info, how) => {
    if (!info || seen.has(info.low)) return;
    seen.add(info.low);
    matched.push({ raw: info.raw, lower: info.low, how, weak: Boolean(info.weak) });
  };

  for (const t of ctx.ext) {
    if (rawLower.endsWith(t.low) || (!isDir && extOf(rawLower) === t.low)) add(t, "ext");
  }
  for (const t of ctx.dotted) {
    if (rawLower.includes(t.low)) add(t, "dotted");
  }

  const base = isDir ? name : stripKnownExt(name);
  const spaced = splitCamel(base);
  const compact = spaced.replace(/ /g, "");

  if (spaced) {
    for (const word of spaced.split(" ")) {
      const info = ctx.strongByWord.get(word);
      if (info) add(info, "word");
    }

    if (!isDir && WEAK_ALLOWED_EXTS.has(extOf(name))) {
      const weakInfo = ctx.weakByCompact.get(compact);
      if (weakInfo) add(weakInfo, "exact");
    }

    const padded = ` ${spaced} `;
    for (const info of ctx.multi) {
      if (info.weak) continue;
      if (
        padded.includes(` ${info.spaced} `) ||
        compact === info.compact ||
        (info.compact.length >= 8 && compact.includes(info.compact))
      ) {
        add(info, "phrase");
      }
    }

    for (const info of ctx.compactStrong) {
      if (compact === info.compact || (info.compact.length >= 8 && compact.includes(info.compact))) {
        add(info, "compact");
      }
    }
  }

  let version = null;
  const m = base.match(VERSION_RE);
  if (m) version = m[1] || m[0];

  return { matched, version };
}

function findingBase(overrides) {
  return {
    mergeKey: "",
    priority: 60,
    category: "name",
    title: "",
    detail: "",
    path: "",
    action: { type: "select-file", path: "" },
    corroborateOnly: false,
    ...overrides,
  };
}

function fileFinding(f, overrides) {
  return findingBase({
    mergeKey: `file:${f.p.toLowerCase()}`,
    path: f.p,
    action: { type: "select-file", path: f.p },
    ...overrides,
  });
}

function scanNames(step) {
  for (const token of parseNameTokens(step.input)) state.nameTokens.push(token);
  state.nameCtx = null;
  const ctx = getNameCtx();

  const findings = [];
  let truncated = false;

  const pushMatch = (item, isDir, match) => {
    if (!match.matched.length && !match.version) return;
    if (findings.length >= MAX_FINDINGS_PER_STEP) {
      truncated = true;
      return;
    }

    const strong = match.matched.filter((m) => !m.weak);
    const weak = match.matched.filter((m) => m.weak);
    const matchedRaw = [...strong, ...weak].map((m) => m.raw);
    const action = { type: "select-file", path: item.p };
    const mergeKey = `file:${item.p.toLowerCase()}`;
    const kindLabel = isDir ? "папки" : "файла";

    if (matchedRaw.length) {
      const shown = matchedRaw.slice(0, 4).join(", ");
      const extra = matchedRaw.length > 4 ? ` и ещё ${matchedRaw.length - 4}` : "";
      findings.push(
        findingBase({
          mergeKey,
          priority: strong.length ? 90 : 62,
          category: "name",
          title: strong.length
            ? `Совпадение сигнатуры: ${shown}${extra}`
            : `Точное совпадение имени: ${shown}${extra}`,
          detail: `Имя ${kindLabel} «${item.n}» совпадает с сигнатурой из списка проверки (${shown}${extra}).`,
          path: item.p,
          action,
        })
      );
    }

    if (match.version) {
      findings.push(
        findingBase({
          mergeKey,
          priority: matchedRaw.length ? 80 : 72,
          category: "version",
          title: `Версия 1.21.11+ в имени: ${match.version}`,
          detail: `В имени ${kindLabel} «${item.n}» найдена версия ${match.version} — умный поиск версий начиная с 1.21.11 (замена сигнатуры 1.16.5).`,
          path: item.p,
          action,
        })
      );
    }
  };

  for (const dir of state.dirs) {
    if (findings.length >= MAX_FINDINGS_PER_STEP) {
      truncated = true;
      break;
    }
    pushMatch(dir, true, matchName(dir.n, true, ctx));
  }

  if (!truncated) {
    for (const f of state.files) {
      if (findings.length >= MAX_FINDINGS_PER_STEP) {
        truncated = true;
        break;
      }
      pushMatch(f, false, matchName(f.n, false, ctx));
    }
  }

  return {
    findings,
    truncated,
    summary: `Проверено имён: ${cleanNumber(state.files.length + state.dirs.length)}, совпадений: ${findings.length}`,
    meta: { tokensAdded: parseNameTokens(step.input).length },
  };
}

// ---------------------------------------------------------------------------
// Размерные сигнатуры
// ---------------------------------------------------------------------------

function scanSizes(step) {
  const sizes = new Set();
  for (const m of step.input.matchAll(/size:(\d+)/gi)) sizes.add(Number(m[1]));
  const onlyJar = /\*\.jar\b/i.test(step.input);

  const findings = [];
  let truncated = false;

  for (const f of state.files) {
    if (!sizes.has(f.size)) continue;
    if (onlyJar && f.ext !== ".jar") continue;
    if (!onlyJar && !SIZE_ANY_ALLOWED_EXTS.has(f.ext)) continue;
    if (findings.length >= MAX_FINDINGS_PER_STEP) {
      truncated = true;
      break;
    }
    findings.push(
      fileFinding(f, {
        priority: onlyJar ? 78 : 75,
        category: "size",
        corroborateOnly: true,
        title: `Точный размер файла: ${formatBytes(f.size)}`,
        detail: `Размер файла — ${f.size} байт (${formatBytes(f.size)}) — совпадает 1:1 с сигнатурой из списка${onlyJar ? " для *.jar" : ""}.`,
      })
    );
  }

  return {
    findings,
    truncated,
    summary: `Размерных сигнатур: ${sizes.size}, совпадений: ${findings.length}`,
    meta: { signatures: sizes.size, onlyJar },
  };
}

// ---------------------------------------------------------------------------
// Содержимое файлов и JAR-архивов
// ---------------------------------------------------------------------------

async function scanContent30720(step) {
  const sizeMatch = step.input.match(/size:(\d+)/i);
  const size = sizeMatch ? Number(sizeMatch[1]) : 30720;

  const needles = [];
  for (const m of step.input.matchAll(/utf8content:([^|\n]+)/gi)) {
    const value = m[1].trim().replace(/[.,;]+$/, "").toLowerCase();
    if (value) needles.push(value);
  }

  const findings = [];
  let truncated = false;

  for (const f of state.files) {
    if (f.size !== size) continue;
    if (findings.length >= MAX_FINDINGS_PER_STEP) {
      truncated = true;
      break;
    }

    let buffer;
    try {
      buffer = await fs.promises.readFile(f.p);
    } catch {
      continue;
    }
    if (buffer.length !== size) continue;
    const text = buffer.toString("latin1").toLowerCase();
    const hits = needles.filter((n) => text.includes(n));
    if (!hits.length) continue;

    findings.push(
      fileFinding(f, {
        priority: 86,
        category: "content",
        title: `Содержимое файла ${formatBytes(size)} совпало с сигнатурой`,
        detail: `Файл размером ровно ${size} байт содержит: ${hits.join(", ")}.`,
      })
    );
  }

  return {
    findings,
    truncated,
    summary: `Проверено файлов размера ${size} байт, совпадений: ${findings.length}`,
    meta: { size, needles },
  };
}

function readJarInfo(filePath, ctx) {
  if (ctx.zipCache.has(filePath)) return ctx.zipCache.get(filePath);

  let info = null;
  let fd = -1;
  try {
    fd = fs.openSync(filePath, "r");
    const size = fs.fstatSync(fd).size;
    const tailLen = Math.min(size, 65557 + 20);
    const tailStart = size - tailLen;
    const tail = Buffer.allocUnsafe(tailLen);
    fs.readSync(fd, tail, 0, tailLen, tailStart);

    let eocd = -1;
    for (let i = tailLen - 22; i >= 0; i--) {
      if (
        tail[i] === 0x50 &&
        tail[i + 1] === 0x4b &&
        tail[i + 2] === 0x05 &&
        tail[i + 3] === 0x06 &&
        tail.readUInt32LE(i) === 0x06054b50
      ) {
        eocd = i;
        break;
      }
    }

    if (eocd >= 0) {
      const total = tail.readUInt16LE(eocd + 10);
      const cdSize = tail.readUInt32LE(eocd + 12);
      const cdOffset = tail.readUInt32LE(eocd + 16);
      if (
        total !== 0xffff &&
        cdSize !== 0xffffffff &&
        cdOffset !== 0xffffffff &&
        cdSize > 0 &&
        cdSize <= 8 * MB &&
        cdOffset + cdSize <= size
      ) {
        let cd;
        const relative = cdOffset - tailStart;
        if (relative >= 0 && relative + cdSize <= tailLen) {
          cd = tail.subarray(relative, relative + cdSize);
        } else {
          cd = Buffer.allocUnsafe(cdSize);
          fs.readSync(fd, cd, 0, cdSize, cdOffset);
        }
        const entries = [];
        const metaEntries = [];
        let pos = 0;
        for (let n = 0; n < total && pos + 46 <= cd.length; n++) {
          if (cd[pos] !== 0x50 || cd[pos + 1] !== 0x4b || cd[pos + 2] !== 0x01 || cd[pos + 3] !== 0x02) break;
          const nameLen = cd.readUInt16LE(pos + 28);
          const extraLen = cd.readUInt16LE(pos + 30);
          const commentLen = cd.readUInt16LE(pos + 32);
          if (pos + 46 + nameLen > cd.length) break;
          const entryName = cd
            .subarray(pos + 46, pos + 46 + nameLen)
            .toString("utf8")
            .replace(/\\/g, "/")
            .toLowerCase();
          entries.push(entryName);
          const baseName = entryName.slice(entryName.lastIndexOf("/") + 1);
          if (JAR_META_BASENAMES.has(baseName) && metaEntries.length < 12) {
            metaEntries.push({
              name: entryName,
              method: cd.readUInt16LE(pos + 10),
              compSize: cd.readUInt32LE(pos + 20),
              uncompSize: cd.readUInt32LE(pos + 24),
              localOffset: cd.readUInt32LE(pos + 42),
            });
          }
          pos += 46 + nameLen + extraLen + commentLen;
        }
        info = { entries, metaEntries };
      }
    }

    if (!info) {
      if (size <= 20 * MB) {
        const buf = Buffer.allocUnsafe(size);
        fs.readSync(fd, buf, 0, size, 0);
        info = { raw: buf.toString("latin1").toLowerCase() };
      } else {
        info = { raw: "" };
      }
    }
  } catch {
    info = { raw: "" };
  } finally {
    if (fd >= 0) {
      try {
        fs.closeSync(fd);
      } catch {
        /* ignore */
      }
    }
  }

  if (info.entries && ctx.zipCache.size < MAX_ZIP_CACHE) ctx.zipCache.set(filePath, info);
  return info;
}

function jarHas(info, entryLower) {
  if (info.entries) {
    for (const entry of info.entries) {
      if (entry === entryLower || entry.endsWith("/" + entryLower)) return true;
    }
    return false;
  }
  if (info.raw) return info.raw.includes(entryLower);
  return false;
}

function readZipEntry(filePath, entry) {
  if (!entry || entry.compSize > 2 * MB || entry.uncompSize > MB) return null;
  let fd = -1;
  try {
    fd = fs.openSync(filePath, "r");
    const local = Buffer.allocUnsafe(30);
    fs.readSync(fd, local, 0, 30, entry.localOffset);
    if (local.readUInt32LE(0) !== 0x04034b50) return null;
    const nameLen = local.readUInt16LE(26);
    const extraLen = local.readUInt16LE(28);
    const dataStart = entry.localOffset + 30 + nameLen + extraLen;
    const packed = Buffer.allocUnsafe(entry.compSize);
    fs.readSync(fd, packed, 0, entry.compSize, dataStart);
    if (entry.method === 0) return packed.toString("utf8");
    if (entry.method === 8) {
      return zlib.inflateRawSync(packed, { maxOutputLength: MB }).toString("utf8");
    }
    return null;
  } catch {
    return null;
  } finally {
    if (fd >= 0) {
      try {
        fs.closeSync(fd);
      } catch {
        /* ignore */
      }
    }
  }
}

function metadataValues(entryName, text) {
  const base = entryName.slice(entryName.lastIndexOf("/") + 1);
  const values = [];
  const push = (key, value) => {
    if (typeof value === "string" && value.trim()) values.push({ source: base, key, value: value.trim() });
  };

  try {
    if (base === "fabric.mod.json") {
      const parsed = JSON.parse(text.replace(/^\uFEFF/, ""));
      push("id", parsed.id);
      push("name", parsed.name);
    } else if (base === "mods.toml" || base === "neoforge.mods.toml") {
      for (const m of text.matchAll(/modId\s*=\s*"([^"]+)"/g)) push("modId", m[1]);
      for (const m of text.matchAll(/displayName\s*=\s*"([^"]+)"/g)) push("displayName", m[1]);
    } else if (base === "mcmod.info") {
      let parsed = null;
      try {
        parsed = JSON.parse(text.replace(/^\uFEFF/, ""));
      } catch {
        parsed = null;
      }
      const list = Array.isArray(parsed) ? parsed : parsed && (parsed.modList || parsed.mods);
      if (Array.isArray(list)) {
        for (const mod of list.slice(0, 20)) {
          if (mod && typeof mod === "object") {
            push("modid", mod.modid || mod.modId);
            push("name", mod.name);
          }
        }
      } else {
        for (const m of text.matchAll(/"(?:modid|name)"\s*:\s*"([^"]+)"/g)) push("mcmod.info", m[1]);
      }
    } else if (base === "plugin.yml") {
      for (const m of text.matchAll(/^(?:name|main)\s*:\s*['"]?([^'"\r\n#]+)/gm)) push("plugin.yml", m[1]);
    } else if (base === "manifest.mf") {
      for (const m of text.matchAll(/^(?:Implementation-Title|Specification-Title|Main-Class)\s*:\s*(.+)$/gm)) {
        push("MANIFEST.MF", m[1]);
      }
    } else if (base === "litemod.json") {
      const parsed = JSON.parse(text.replace(/^\uFEFF/, ""));
      push("name", parsed.name);
    }
  } catch {
    /* повреждённые или нестандартные метаданные пропускаем */
  }
  return values;
}

function inspectJarIdentity(filePath) {
  const ctx = state;
  if (ctx.jarMetaCache && ctx.jarMetaCache.has(filePath)) return ctx.jarMetaCache.get(filePath);
  const info = readJarInfo(filePath, ctx);
  const nameCtx = getNameCtx();
  const result = { packages: [], meta: [] };

  if (info.entries) {
    for (const pkg of KNOWN_CHEAT_PACKAGES) {
      if (info.entries.some((entry) => entry.startsWith(pkg))) result.packages.push(pkg);
    }

    const seen = new Set();
    for (const meta of info.metaEntries || []) {
      const text = readZipEntry(filePath, meta);
      if (!text) continue;
      for (const item of metadataValues(meta.name, text)) {
        const value = item.value.trim();
        if (!value || value.length > 90) continue;
        if (value.includes("${") || value.includes("$(") || value.includes("@")) continue;
        const lower = value.toLowerCase().replace(/_/g, " ");
        const idHit = KNOWN_CHEAT_MOD_IDS.has(lower);
        const nameHit = matchName(value, false, nameCtx).matched.some((m) => !m.weak);
        if (!idHit && !nameHit) continue;
        const key = `${item.source}|${item.key}|${value}`;
        if (seen.has(key)) continue;
        seen.add(key);
        result.meta.push({ source: item.source, key: item.key, value });
      }
    }
  }

  if (ctx.jarMetaCache && ctx.jarMetaCache.size < 4000) ctx.jarMetaCache.set(filePath, result);
  return result;
}

async function scanJarIntel() {
  const findings = [];
  let truncated = false;
  const startedAt = Date.now();
  let checked = 0;

  for (const f of state.files) {
    if (f.ext !== ".jar" || f.size < 4096 || f.size > 80 * MB) continue;
    if (checked >= 2400 || Date.now() - startedAt > JAR_META_BUDGET_MS) {
      truncated = true;
      break;
    }
    if (findings.length >= MAX_FINDINGS_PER_STEP) {
      truncated = true;
      break;
    }
    checked++;

    const identity = inspectJarIdentity(f.p);
    if (identity.packages.length) {
      const pkg = identity.packages[0];
      findings.push(
        fileFinding(f, {
          priority: 99,
          category: "jar",
          title: `JAR содержит классы чит-клиента: ${pkg}`,
          detail: `Внутри архива найдены классы по пути «${pkg}» — высокоточная сигнатура реального чит-клиента.`,
        })
      );
    }
    for (const hit of identity.meta.slice(0, 2)) {
      findings.push(
        fileFinding(f, {
          priority: 98,
          category: "jar",
          title: `Метаданные JAR указывают на чит-клиент: ${hit.value}`,
          detail: `В файле ${hit.source} (${hit.key}) указано «${hit.value}» — идентификатор чит-клиента из проверенного списка.`,
        })
      );
    }
  }

  return {
    findings,
    truncated,
    summary: `Аудит JAR: проверено ${checked}, найдено чит-клиентов: ${findings.length}`,
    meta: { jarsChecked: checked },
  };
}

function parseJarRange(step) {
  const range = step.input.match(/size:(\d+)kb-(\d+)mb/i);
  if (!range) return null;
  return { minBytes: Number(range[1]) * KB, maxBytes: Number(range[2]) * MB };
}

function scanJarLpngMcmod(step) {
  const range = parseJarRange(step);
  if (!range) {
    return { findings: [], truncated: false, summary: "Некорректная сигнатура JAR", meta: {} };
  }
  const contents = [];
  for (const m of step.input.matchAll(/content:"([^"]+)"/gi)) contents.push(m[1].toLowerCase());
  const [first, second] = contents;
  if (!first || !second) {
    return { findings: [], truncated: false, summary: "Некорректная сигнатура JAR", meta: {} };
  }

  const findings = [];
  let truncated = false;
  const startedAt = Date.now();

  for (const f of state.files) {
    if (f.ext !== ".jar") continue;
    if (f.size < range.minBytes || f.size > range.maxBytes) continue;
    if (Date.now() - startedAt > JAR_INSPECT_BUDGET_MS) {
      truncated = true;
      break;
    }
    if (findings.length >= MAX_FINDINGS_PER_STEP) {
      truncated = true;
      break;
    }

    const info = readJarInfo(f.p, state);
    if (!jarHas(info, first) || !jarHas(info, second)) continue;

    findings.push(
      fileFinding(f, {
        priority: 92,
        category: "jar",
        title: `JAR содержит ${first} и ${second}`,
        detail: `Архив размером ${formatBytes(f.size)} (21 КБ–10 МБ) содержит внутри «${first}» и «${second}» — совпадение с сигнатурой.`,
      })
    );
  }

  return {
    findings,
    truncated,
    summary: `Проверено JAR, совпадений: ${findings.length}`,
    meta: { contents },
  };
}

function scanJarLpngClasses(step) {
  const range = parseJarRange(step);
  if (!range) {
    return { findings: [], truncated: false, summary: "Некорректная сигнатура JAR", meta: {} };
  }

  const contentMatch = step.input.match(/content:"([^"]+)"/i);
  const lpng = contentMatch ? contentMatch[1].toLowerCase() : "l.png";
  const classEntries = [];
  for (const m of step.input.matchAll(/utf8content:([^|\n]+)/gi)) {
    const value = m[1].trim().replace(/[.,;]+$/, "").toLowerCase();
    if (value) classEntries.push(value);
  }

  const findings = [];
  let truncated = false;
  const startedAt = Date.now();

  for (const f of state.files) {
    if (f.ext !== ".jar") continue;
    if (f.size < range.minBytes || f.size > range.maxBytes) continue;
    if (Date.now() - startedAt > JAR_INSPECT_BUDGET_MS) {
      truncated = true;
      break;
    }
    if (findings.length >= MAX_FINDINGS_PER_STEP) {
      truncated = true;
      break;
    }

    const info = readJarInfo(f.p, state);
    if (!jarHas(info, lpng)) continue;
    const hits = classEntries.filter((entry) => jarHas(info, entry));
    if (!hits.length) continue;

    findings.push(
      fileFinding(f, {
        priority: 94,
        category: "jar",
        title: `JAR содержит ${lpng} и ${hits.join(" / ")}`,
        detail: `Архив размером ${formatBytes(f.size)} (21 КБ–10 МБ) содержит «${lpng}» и служебные классы ${hits.join(", ")} — совпадение с сигнатурой.`,
      })
    );
  }

  return {
    findings,
    truncated,
    summary: `Проверено JAR, совпадений: ${findings.length}`,
    meta: { lpng, classEntries },
  };
}

function scanExeRange(step) {
  const range = step.input.match(/size:(\d+)mb-(\d+)mb/i);
  if (!range) return { findings: [], truncated: false, summary: "Некорректная сигнатура EXE", meta: {} };
  const minBytes = Number(range[1]) * MB;
  const maxBytes = Number(range[2]) * MB;

  const findings = [];
  let truncated = false;
  for (const f of state.files) {
    if (f.ext !== ".exe") continue;
    if (f.size < minBytes || f.size > maxBytes) continue;
    if (findings.length >= MAX_FINDINGS_PER_STEP) {
      truncated = true;
      break;
    }
    findings.push(
      fileFinding(f, {
        priority: 58,
        category: "exe",
        corroborateOnly: true,
        title: `EXE-файл размера ${formatBytes(f.size)}`,
        detail: `Размер исполняемого файла попадает в диапазон сигнатуры ${range[1]}–${range[2]} МБ.`,
      })
    );
  }

  return {
    findings,
    truncated,
    summary: `Проверено EXE, совпадений: ${findings.length}`,
    meta: { minBytes, maxBytes },
  };
}

async function scanScriptJavaJar(step) {
  const exts = new Set();
  const extMatch = step.input.match(/ext:([a-z0-9;]+)/i);
  if (extMatch) {
    for (const e of extMatch[1].split(";")) if (e.trim()) exts.add("." + e.trim().toLowerCase());
  }
  if (!exts.size) [".txt", ".cmd", ".bat"].forEach((e) => exts.add(e));

  let needle = "java -jar";
  const contentMatch = step.input.match(/content:"([^"]+)"/i);
  if (contentMatch) needle = contentMatch[1].toLowerCase();
  const needleRe = new RegExp(needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+"), "i");
  const ctx = getNameCtx();

  const findings = [];
  let truncated = false;
  const startedAt = Date.now();
  let filesRead = 0;

  for (const f of state.files) {
    if (!exts.has(f.ext)) continue;
    if (f.size > 512 * KB) continue;
    if (filesRead >= 2500 || Date.now() - startedAt > 3500) {
      truncated = true;
      break;
    }
    if (findings.length >= MAX_FINDINGS_PER_STEP) {
      truncated = true;
      break;
    }

    let text;
    try {
      text = fs.readFileSync(f.p, "utf8");
      filesRead++;
    } catch {
      continue;
    }
    const lines = text.split(/\r?\n/);
    let confirmed = null;
    let weakLine = -1;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (!needleRe.test(line)) continue;
      let hit = null;
      for (const m of line.matchAll(/[^\s"'<>|,;()\[\]{}]+\.jar\b/gi)) {
        const baseName = m[0].split(/[\\/]/).pop();
        if (!baseName) continue;
        const match = matchName(baseName, false, ctx);
        const strong = match.matched.filter((x) => !x.weak);
        if (strong.length) {
          hit = { token: strong[0].raw, jar: baseName };
          break;
        }
      }
      if (hit) {
        confirmed = { line: i, hit };
        break;
      }
      if (weakLine < 0) weakLine = i;
    }

    if (confirmed) {
      findings.push(
        fileFinding(f, {
          priority: 82,
          category: "script",
          title: `Скрипт запускает подозрительный JAR: ${confirmed.hit.jar}`,
          detail: `Строка ${confirmed.line + 1}: ${shortenSnippet(lines[confirmed.line], 150)}. Имя JAR совпадает с сигнатурой «${confirmed.hit.token}».`,
        })
      );
    } else if (weakLine >= 0) {
      // Сама по себе команда «java -jar server.jar» — обычный запуск сервера.
      // Учитываем её только как дополнение к уже найденному совпадению по имени файла.
      findings.push(
        fileFinding(f, {
          priority: 40,
          category: "script",
          corroborateOnly: true,
          title: `Скрипт содержит «${needle}»`,
          detail: `Строка ${weakLine + 1}: ${shortenSnippet(lines[weakLine], 150)}`,
        })
      );
    }
  }

  return {
    findings,
    truncated,
    summary: `Проверено скриптов: ${filesRead}, подтверждённых совпадений: ${findings.filter((x) => !x.corroborateOnly).length}`,
    meta: { exts: [...exts], needle },
  };
}

function scanJarRange(step) {
  const range = step.input.match(/size:(\d+)mb(?:\.\.|-)(\d+)mb/i);
  if (!range) return { findings: [], truncated: false, summary: "Некорректная сигнатура JAR", meta: {} };
  const minBytes = Number(range[1]) * MB;
  const maxBytes = Number(range[2]) * MB;

  const findings = [];
  let truncated = false;
  for (const f of state.files) {
    if (f.ext !== ".jar") continue;
    if (f.size < minBytes || f.size > maxBytes) continue;
    if (findings.length >= MAX_FINDINGS_PER_STEP) {
      truncated = true;
      break;
    }
    findings.push(
      fileFinding(f, {
        priority: 55,
        category: "size",
        corroborateOnly: true,
        title: `JAR-файл размера ${formatBytes(f.size)}`,
        detail: `Размер архива попадает в диапазон сигнатуры ${range[1]}–${range[2]} МБ.`,
      })
    );
  }

  return {
    findings,
    truncated,
    summary: `Проверено JAR, совпадений: ${findings.length}`,
    meta: { minBytes, maxBytes },
  };
}

// ---------------------------------------------------------------------------
// JavaLauncher.log
// ---------------------------------------------------------------------------

function sanitizeBinaryText(buffer) {
  const latin = buffer
    .toString("latin1")
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]+/g, " ")
    .replace(/[^\x20-\x7e\u0400-\u04ff]+/g, " ");
  const utf16 = buffer
    .toString("utf16le")
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\ufffd]+/g, " ")
    .replace(/[^\x20-\x7e\u0400-\u04ff]+/g, " ");
  return `${latin} ${utf16}`.toLowerCase();
}

function findStrongTokensInText(text, ctx) {
  const hits = [];
  const seen = new Set();
  for (const info of ctx.allStrong) {
    if (hits.length >= 12) break;
    if (seen.has(info.low)) continue;

    let found = false;
    if (info.low.includes(".")) {
      found = text.includes(info.low);
    } else if (info.multi) {
      const phrase = info.spaced.split(" ").map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("[\\s._\\-/\\\\]*");
      try {
        found = new RegExp(phrase, "i").test(text);
      } catch {
        found = false;
      }
    } else if (info.low.startsWith(".")) {
      found = text.includes(info.low);
    } else {
      const escaped = info.low.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const re = new RegExp(info.low.length >= 4 ? `(^|[^a-z0-9])${escaped}` : `(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, "i");
      found = re.test(text);
    }

    if (found) {
      seen.add(info.low);
      hits.push(info.raw);
    }
  }
  return hits;
}

async function scanJavaLauncherLog() {
  const logPath = path.join(state.localAppData, "Temp", "JavaLauncher.log");
  const findings = [];
  const meta = { exists: false, path: logPath, lines: 0 };

  let stat;
  try {
    stat = fs.statSync(logPath);
  } catch {
    return { findings, summary: "JavaLauncher.log не найден — пропущено", meta };
  }
  if (!stat.isFile()) return { findings, summary: "JavaLauncher.log не найден — пропущено", meta };

  meta.exists = true;

  let buffer;
  try {
    const fd = fs.openSync(logPath, "r");
    try {
      const length = Math.min(stat.size, 8 * MB);
      const start = Math.max(0, stat.size - length);
      buffer = Buffer.allocUnsafe(length);
      fs.readSync(fd, buffer, 0, length, start);
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return { findings, summary: "Не удалось прочитать JavaLauncher.log", meta };
  }

  const text = buffer.toString("utf8");
  const lines = text.split(/\r?\n/);
  meta.lines = lines.length;

  const ctx = getNameCtx();
  const fileRefRe = /[^\s"'<>|,;()\[\]{}]+\.(?:jar|exe|dll|akr|celka|wex|sraka|bat|cmd|ps1|zip)\b/gi;
  const flagPatterns = [
    { key: "javaagent", re: /(?:^|\s)-javaagent(?::|\s|=|$)/i, label: "-javaagent" },
    { key: "agentlib", re: /(?:^|\s)-agentlib(?::|\s|=|$)/i, label: "-agentlib" },
    { key: "agentpath", re: /(?:^|\s)-agentpath(?::|\s|=|$)/i, label: "-agentpath" },
    { key: "bootclasspath", re: /(?:^|\s)-xbootclasspath(?::|\s|=|$)/i, label: "-Xbootclasspath" },
    { key: "noverify", re: /(?:^|\s)-noverify(?:\s|$)/i, label: "-noverify" },
    { key: "systemdlc", re: /systemdlc\.com/i, label: "домен сайта авторизации" },
    { key: "inject", re: /\b(inject(?:ion|ed|or)?|dll[-_ ]?injection|manual[-_ ]?map)\b/i, label: "инъекция DLL" },
  ];

  const seen = new Set();
  const addLogFinding = (mergeSuffix, title, detail, priority) => {
    if (findings.length >= 24) return;
    const dedupe = `${mergeSuffix}`;
    if (seen.has(dedupe)) return;
    seen.add(dedupe);
    findings.push(
      findingBase({
        mergeKey: `log:${mergeSuffix}`,
        priority,
        category: "log",
        title,
        detail,
        path: logPath,
        action: { type: "select-file", path: logPath },
      })
    );
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;

    let lineHasStrong = false;
    fileRefRe.lastIndex = 0;
    let ref;
    while ((ref = fileRefRe.exec(line))) {
      const rawRef = ref[0];
      const baseName = rawRef.split(/[\\/]/).pop();
      if (!baseName) continue;
      const match = matchName(baseName, false, ctx);
      const strong = match.matched.filter((m) => !m.weak);
      if (!strong.length) continue;
      lineHasStrong = true;

      const label = strong.map((m) => m.raw).slice(0, 3).join(", ");
      addLogFinding(
        `ref:${strong.map((m) => m.lower).join("+")}`,
        `JavaLauncher.log: подозрительная ссылка «${label}»`,
        `Строка ${i + 1}: ${shortenSnippet(maskAuthDomain(line), 190)}`,
        90
      );
    }

    for (const flag of flagPatterns) {
      if (!flag.re.test(line)) continue;
      // Сам по себе -javaagent встречается у легальных лаунчеров (authlib-injector),
      // поэтому учитываем флаг только вместе с подозрительным файлом/доменом в строке.
      if (flag.key !== "systemdlc" && !lineHasStrong) continue;
      addLogFinding(
        `flag:${flag.key}`,
        `JavaLauncher.log: обнаружен признак «${flag.label}»`,
        `Строка ${i + 1}: ${shortenSnippet(maskAuthDomain(line), 190)}`,
        88
      );
    }
  }

  if (!findings.length) {
    return { findings, summary: `JavaLauncher.log проверен (${lines.length} строк) — подозрительного не найдено`, meta };
  }

  return {
    findings,
    summary: `JavaLauncher.log: найдено подозрительных записей: ${findings.length}`,
    meta,
  };
}

// ---------------------------------------------------------------------------
// uTorrent configs
// ---------------------------------------------------------------------------

async function scanUTorrentConfigs() {
  const baseDir = path.join(state.localAppData, "uTorrent", "configs");
  const findings = [];
  const meta = { exists: false, path: baseDir, files: 0 };
  const ctx = getNameCtx();

  let stat;
  try {
    stat = fs.statSync(baseDir);
  } catch {
    return { findings, summary: "Папка uTorrent\\configs не найдена — пропущено", meta };
  }
  if (!stat.isDirectory()) return { findings, summary: "Папка uTorrent\\configs не найдена — пропущено", meta };
  meta.exists = true;

  const queue = [{ dir: baseDir, depth: 0 }];
  const files = [];
  while (queue.length && files.length < 1500) {
    const current = queue.shift();
    let entries;
    try {
      entries = await fsp.readdir(current.dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      const full = path.join(current.dir, entry.name);
      if (entry.isDirectory()) {
        if (current.depth < 8) queue.push({ dir: full, depth: current.depth + 1 });
      } else if (entry.isFile()) {
        files.push({ p: full, n: entry.name, l: entry.name.toLowerCase(), ext: extOf(entry.name) });
        if (files.length >= 1500) break;
      }
    }
  }
  meta.files = files.length;

  for (const f of files) {
    let fileSize = 0;
    try {
      fileSize = fs.statSync(f.p).size;
    } catch {
      continue;
    }

    const mergeFile = (reasonKey, title, detail, priority) => {
      if (findings.length >= MAX_FINDINGS_PER_STEP) return;
      const dedupeKey = `${f.l}|${reasonKey}`;
      if (findings.some((x) => x.mergeKey === `torrent:${f.l}` && x._dedupe === dedupeKey)) return;
      const finding = fileFinding(f, {
        mergeKey: `torrent:${f.p.toLowerCase()}`,
        priority,
        category: "utorrent",
        title,
        detail,
      });
      Object.defineProperty(finding, "_dedupe", { value: dedupeKey, enumerable: false, configurable: true });
      if (findings.some((x) => x._dedupe === dedupeKey)) return;
      findings.push(finding);
    };

    if (SUSPICIOUS_TORRENT_EXTS.has(f.ext)) {
      mergeFile(
        "ext",
        `uTorrent: подозрительный файл ${f.ext}`,
        `В конфигурации uTorrent обнаружен файл «${f.n}» (${formatBytes(fileSize)}), который может быть исполняемым или архивом с читом.`,
        80
      );
    }

    const nameMatch = matchName(f.n, false, ctx);
    const matchedNames = nameMatch.matched.filter((m) => !m.weak);
    if (matchedNames.length || nameMatch.version) {
      const label = matchedNames.map((m) => m.raw).slice(0, 3).join(", ");
      mergeFile(
        "name",
        `uTorrent: имя файла совпадает с сигнатурой${label ? ` «${label}»` : ""}`,
        `Файл «${f.n}» в папке конфигурации uTorrent содержит подозрительное имя${nameMatch.version ? ` (версия ${nameMatch.version})` : ""}.`,
        86
      );
    }

    if (fileSize <= 4 * MB && fileSize > 0) {
      let buffer;
      try {
        buffer = await fs.promises.readFile(f.p);
      } catch {
        continue;
      }
      const text = sanitizeBinaryText(buffer);
      const hits = findStrongTokensInText(text, ctx);
      if (hits.length) {
        const first = hits[0];
        const idx = text.indexOf(first.toLowerCase());
        const snippet = idx >= 0 ? maskAuthDomain(text.slice(Math.max(0, idx - 50), idx + 120)) : "";
        mergeFile(
          "content",
          `uTorrent: в конфигурации найдено упоминание «${hits.slice(0, 3).join(", ")}»`,
          `Файл «${f.n}» содержит строки, совпадающие с сигнатурами читов${snippet ? `: …${shortenSnippet(snippet, 140)}…` : "."}`,
          84
        );
      }
      if (text.includes("systemdlc.com")) {
        mergeFile(
          "systemdlc",
          "uTorrent: обнаружена ссылка на сайт авторизации",
          `В файле конфигурации «${f.n}» найдено упоминание сайта авторизации.`,
          88
        );
      }
    }
  }

  return {
    findings,
    summary: meta.exists
      ? `uTorrent\\configs: проверено файлов ${files.length}, найдено совпадений: ${findings.length}`
      : "Папка uTorrent\\configs не найдена — пропущено",
    meta,
  };
}

// ---------------------------------------------------------------------------
// Браузеры и авторизация systemdlc.com
// ---------------------------------------------------------------------------

function sleepSync(ms) {
  delaySync(ms);
}

function classifyCookieName(name) {
  const value = String(name || "").trim();
  if (!value) return null;
  if (COOKIE_SAFE_RE.test(value)) return null;
  if (COOKIE_AUTH_RE.test(value)) return "auth";
  if (COOKIE_SESSION_RE.test(value)) return "session";
  return null;
}

function isSystemDlcHost(host) {
  const h = String(host || "").toLowerCase().replace(/^\./, "");
  return h === "systemdlc.com" || h.endsWith(".systemdlc.com");
}

function inspectSqlite(dbPath, queries) {
  if (!DatabaseSync) return { ok: false, reason: "node:sqlite недоступен", results: [] };
  if (!fs.existsSync(dbPath)) return { ok: false, reason: "missing", results: [] };

  const tmpBase = path.join(state.workDir, `db-${process.pid}-${++state.dbSeq}.sqlite`);
  let copied = false;

  for (let attempt = 0; attempt < 2 && !copied; attempt++) {
    try {
      const st = fs.statSync(dbPath);
      if (st.size > 150 * MB) return { ok: false, reason: "too-large", results: [] };
      fs.copyFileSync(dbPath, tmpBase);
      for (const suffix of ["-wal", "-shm", "-journal"]) {
        if (fs.existsSync(dbPath + suffix)) {
          try {
            fs.copyFileSync(dbPath + suffix, tmpBase + suffix);
          } catch {
            /* необязательный файл */
          }
        }
      }
      copied = true;
    } catch {
      sleepSync(60);
    }
  }
  if (!copied) return { ok: false, reason: "copy-failed", results: [] };

  let db = null;
  try {
    db = new DatabaseSync(tmpBase);
    const results = [];
    for (const q of queries) {
      try {
        results.push(db.prepare(q.sql).all(...(q.params || [])));
      } catch {
        results.push(null);
      }
    }
    return { ok: true, results };
  } catch (error) {
    return { ok: false, reason: String((error && error.message) || error), results: [] };
  } finally {
    try {
      if (db) db.close();
    } catch {
      /* ignore */
    }
    for (const suffix of ["", "-wal", "-shm", "-journal"]) {
      try {
        fs.rmSync(tmpBase + suffix, { force: true });
      } catch {
        /* ignore */
      }
    }
  }
}

function readLocalStorageAuth(profileDir) {
  const levelDir = path.join(profileDir, "Local Storage", "leveldb");
  let entries;
  try {
    entries = fs.readdirSync(levelDir, { withFileTypes: true });
  } catch {
    return false;
  }

  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const lower = entry.name.toLowerCase();
    if (!lower.endsWith(".log") && !lower.endsWith(".ldb")) continue;
    const full = path.join(levelDir, entry.name);
    let stat;
    try {
      stat = fs.statSync(full);
    } catch {
      continue;
    }
    if (stat.size > 8 * MB || stat.size === 0) continue;

    let buffer;
    try {
      buffer = fs.readFileSync(full);
    } catch {
      continue;
    }
    const text = `${buffer.toString("latin1")} ${buffer.toString("utf16le")}`.replace(/[\x00-\x1f\x7f\ufffd]+/g, " ").toLowerCase();
    if (text.includes("systemdlc.com") && LOCAL_AUTH_KEY_RE.test(text)) return true;
  }
  return false;
}

function hasChromiumProfileFiles(dir) {
  return (
    fs.existsSync(path.join(dir, "Network", "Cookies")) ||
    fs.existsSync(path.join(dir, "Cookies")) ||
    fs.existsSync(path.join(dir, "Login Data")) ||
    fs.existsSync(path.join(dir, "Network", "Login Data"))
  );
}

function buildChromiumBrowsers() {
  const local = state.localAppData;
  const roaming = state.appData;
  const make = (id, name, paths) => ({ id, name, dirs: paths });

  return [
    make("chrome", "Google Chrome", [
      path.join(local, "Google", "Chrome", "User Data"),
      path.join(local, "Google", "Chrome Beta", "User Data"),
      path.join(local, "Google", "Chrome SxS", "User Data"),
    ]),
    make("edge", "Microsoft Edge", [
      path.join(local, "Microsoft", "Edge", "User Data"),
      path.join(local, "Microsoft", "Edge Beta", "User Data"),
      path.join(local, "Microsoft", "Edge Dev", "User Data"),
      path.join(local, "Microsoft", "Edge Canary", "User Data"),
    ]),
    make("brave", "Brave", [
      path.join(local, "BraveSoftware", "Brave-Browser", "User Data"),
      path.join(local, "BraveSoftware", "Brave-Browser-Beta", "User Data"),
      path.join(local, "BraveSoftware", "Brave-Browser-Nightly", "User Data"),
    ]),
    make("yandex", "Яндекс Браузер", [path.join(local, "Yandex", "YandexBrowser", "User Data")]),
    make("opera", "Opera", [
      path.join(roaming, "Opera Software", "Opera Stable"),
      path.join(roaming, "Opera Software", "Opera Next"),
      path.join(roaming, "Opera Software", "Opera Beta"),
    ]),
    make("operagx", "Opera GX", [path.join(roaming, "Opera Software", "Opera GX Stable")]),
    make("vivaldi", "Vivaldi", [path.join(local, "Vivaldi", "User Data")]),
    make("chromium", "Chromium", [path.join(local, "Chromium", "User Data")]),
    make("thorium", "Thorium", [path.join(local, "Thorium", "User Data")]),
    make("iron", "SRWare Iron", [path.join(local, "SRWare Iron", "User Data"), path.join(local, "Iron", "User Data")]),
    make("dragon", "Comodo Dragon", [path.join(local, "Comodo", "Dragon", "User Data")]),
    make("coccoc", "Cốc Cốc", [path.join(local, "CocCoc", "Browser", "User Data")]),
    make("epic", "Epic Privacy Browser", [path.join(local, "Epic Privacy Browser", "User Data")]),
    make("avast", "Avast Secure Browser", [
      path.join(local, "Avast Software", "Avast Secure Browser", "User Data"),
      path.join(local, "AVAST Software", "Browser", "User Data"),
    ]),
    make("avg", "AVG Secure Browser", [
      path.join(local, "AVG Software", "AVG Secure Browser", "User Data"),
      path.join(local, "AVG", "AVG Secure Browser", "User Data"),
    ]),
    make("ccleaner", "CCleaner Browser", [
      path.join(local, "CCleaner Browser", "User Data"),
      path.join(local, "Avantage", "CCleaner Browser", "User Data"),
    ]),
    make("maxthon", "Maxthon", [path.join(local, "Maxthon", "User Data")]),
    make("whale", "Naver Whale", [path.join(local, "Naver", "Whale", "User Data")]),
    make("atom", "Atom", [path.join(local, "Atom", "User Data")]),
    make("kometa", "Kometa", [path.join(local, "Kometa", "User Data")]),
    make("orbitum", "Orbitum", [path.join(local, "Orbitum", "User Data")]),
    make("amigo", "Amigo", [path.join(local, "Amigo", "User Data")]),
    make("torch", "Torch", [path.join(local, "Torch", "User Data")]),
    make("uran", "Uran", [path.join(local, "Uran", "User Data")]),
    make("iridium", "Iridium", [path.join(local, "Iridium", "User Data")]),
    make("nichrome", "Nichrome", [path.join(local, "Nichrome", "User Data")]),
    make("centbrowser", "Cent Browser", [path.join(local, "CentBrowser", "User Data")]),
    make("slimjet", "Slimjet", [path.join(local, "Slimjet", "User Data")]),
    make("sputnik", "Sputnik", [path.join(local, "Sputnik", "User Data")]),
    make("browser360", "360 Extreme Explorer", [path.join(local, "360Chrome", "Chrome", "User Data")]),
    make("arc", "Arc", [path.join(local, "Arc", "User Data")]),
    make("duckduckgo", "DuckDuckGo Browser", [path.join(local, "DuckDuckGo", "User Data")]),
  ];
}

function buildFirefoxBrowsers() {
  const local = state.localAppData;
  const roaming = state.appData;
  const make = (id, name, paths) => ({ id, name, dirs: paths });

  return [
    make("firefox", "Mozilla Firefox", [
      path.join(roaming, "Mozilla", "Firefox", "Profiles"),
      path.join(local, "Mozilla", "Firefox", "Profiles"),
    ]),
    make("waterfox", "Waterfox", [path.join(roaming, "Waterfox", "Profiles"), path.join(local, "Waterfox", "Profiles")]),
    make("librewolf", "LibreWolf", [path.join(roaming, "librewolf", "Profiles"), path.join(local, "librewolf", "Profiles")]),
    make("zen", "Zen Browser", [path.join(roaming, "zen", "Profiles"), path.join(local, "zen", "Profiles")]),
    make("floorp", "Floorp", [path.join(roaming, "Floorp", "Profiles"), path.join(local, "Floorp", "Profiles")]),
    make("palemoon", "Pale Moon", [
      path.join(roaming, "Moonchild Productions", "Pale Moon", "Profiles"),
      path.join(local, "Moonchild Productions", "Pale Moon", "Profiles"),
    ]),
    make("mullvad", "Mullvad Browser", [
      path.join(local, "Mullvad", "Mullvad Browser", "Profiles"),
      path.join(roaming, "Mullvad", "Mullvad Browser", "Profiles"),
    ]),
  ];
}

function collectCookieReasons(rows) {
  const authNames = [];
  const sessionNames = [];
  const seen = new Set();

  for (const row of rows || []) {
    const host = row.host_key !== undefined ? row.host_key : row.host;
    const name = row.name;
    if (!isSystemDlcHost(host) || !name || seen.has(name)) continue;
    seen.add(name);
    const kind = classifyCookieName(name);
    if (kind === "auth") authNames.push(name);
    else if (kind === "session") sessionNames.push(name);
  }

  return { authNames, sessionNames };
}

function chromiumProfileDescriptor(baseDir) {
  const profiles = [];
  if (hasChromiumProfileFiles(baseDir)) {
    profiles.push({ dir: baseDir, label: "основной профиль", profileName: null });
    return profiles;
  }

  let entries;
  try {
    entries = fs.readdirSync(baseDir, { withFileTypes: true });
  } catch {
    return profiles;
  }

  for (const entry of entries) {
    if (!entry.isDirectory() || entry.isSymbolicLink()) continue;
    const name = entry.name;
    const lower = name.toLowerCase();
    if (
      lower.startsWith("guest profile") ||
      lower.startsWith("system profile") ||
      lower === "shadercache" ||
      lower === "grshadercache" ||
      lower === "graphitedawncache" ||
      lower === "component_crx_cache" ||
      lower === "extensions_crx_cache" ||
      lower === "crashpad"
    ) {
      continue;
    }
    const dir = path.join(baseDir, name);
    if (!hasChromiumProfileFiles(dir)) continue;
    let label = name;
    if (name === "Default") label = "основной профиль";
    else if (/^Profile \d+$/i.test(name)) label = `профиль ${name.split(" ")[1]}`;
    profiles.push({ dir, label, profileName: name });
  }
  return profiles;
}

function makeBrowserFinding({
  browserId,
  browserFamily,
  browserName,
  profileLabel,
  profileDir,
  profileName,
  savedLogins,
  authNames,
  sessionNames,
  localAuth,
}) {
  const reasons = [];
  let priority = 0;
  let title = "";

  if (savedLogins.length) {
    priority = 100;
    title = "Подозрительная регистрация в браузере";
    const logins = savedLogins.slice(0, 3).filter(Boolean);
    reasons.push(
      `${browserName} · ${profileLabel}: в менеджере паролей найден сохранённый аккаунт сайта авторизации${logins.length ? ` (${logins.join(", ")})` : ""}.`
    );
  }

  if (authNames.length) {
    priority = Math.max(priority, 96);
    if (!title) title = "Подозрительная авторизация в браузере";
    const cookieLabels = authNames
      .slice(0, 5)
      .map((name) => String(name).replace(/systemdlc/gi, "auth"));
    reasons.push(
      `${browserName} · ${profileLabel}: обнаружены cookie активной авторизации — ${cookieLabels.join(", ")}${authNames.length > 5 ? "…" : ""}.`
    );
  }

  if (localAuth) {
    priority = Math.max(priority, 92);
    if (!title) title = "Подозрительная авторизация в браузере";
    reasons.push(`${browserName} · ${profileLabel}: в локальном хранилище найдены данные авторизации сайта.`);
  }

  if (!reasons.length) return null;

  return findingBase({
    mergeKey: `browser:${browserId}:${profileDir.toLowerCase()}`,
    priority,
    category: "browser",
    title,
    detail: reasons.join(" "),
    path: profileDir || TARGET_URL,
    action: {
      type: "open-url",
      url: TARGET_URL,
      browserId,
      browserFamily,
      profileName: profileName || null,
      profileDir: profileDir || null,
    },
  });
}

async function scanBrowsers() {
  const findings = [];
  const meta = { profiles: 0, databases: 0, skipped: 0, browsersFound: 0, sqlite: Boolean(DatabaseSync) };

  // --- Chromium-подобные браузеры ---
  for (const browser of buildChromiumBrowsers()) {
    let browserFound = false;
    for (const baseDir of browser.dirs) {
      let st;
      try {
        st = fs.statSync(baseDir);
      } catch {
        continue;
      }
      if (!st.isDirectory()) continue;
      browserFound = true;

      for (const profile of chromiumProfileDescriptor(baseDir)) {
        meta.profiles++;
        const savedLogins = [];
        const authNames = [];
        const sessionNames = [];

        const cookiesPath = [
          path.join(profile.dir, "Network", "Cookies"),
          path.join(profile.dir, "Cookies"),
        ].find((p) => fs.existsSync(p));
        if (cookiesPath) {
          meta.databases++;
          const res = inspectSqlite(cookiesPath, [
            { sql: "SELECT host_key, name FROM cookies WHERE host_key LIKE ?", params: ["%systemdlc.com%"] },
          ]);
          if (!res.ok) {
            meta.skipped++;
          } else {
            const rows = res.results[0] || [];
            const classified = collectCookieReasons(rows);
            authNames.push(...classified.authNames);
            sessionNames.push(...classified.sessionNames);
          }
        }

        const loginPath = [
          path.join(profile.dir, "Login Data"),
          path.join(profile.dir, "Network", "Login Data"),
        ].find((p) => fs.existsSync(p));
        if (loginPath) {
          meta.databases++;
          const res = inspectSqlite(loginPath, [
            {
              sql: "SELECT origin_url, username_value FROM logins WHERE origin_url LIKE ? AND blacklisted_by_user = 0",
              params: ["%systemdlc.com%"],
            },
          ]);
          if (!res.ok) {
            meta.skipped++;
          } else {
            for (const row of res.results[0] || []) {
              if (String(row.origin_url || "").toLowerCase().includes("systemdlc.com")) {
                savedLogins.push(String(row.username_value || "").trim());
              }
            }
          }
        }

        const localAuth = readLocalStorageAuth(profile.dir);
        const finding = makeBrowserFinding({
          browserId: browser.id,
          browserFamily: "chromium",
          browserName: browser.name,
          profileLabel: profile.label,
          profileDir: profile.dir,
          profileName: profile.profileName,
          savedLogins,
          authNames: [...new Set(authNames)],
          sessionNames: [...new Set(sessionNames)],
          localAuth,
        });
        if (finding) findings.push(finding);
      }
    }
    if (browserFound) meta.browsersFound++;
  }

  // --- Firefox-подобные браузеры ---
  for (const browser of buildFirefoxBrowsers()) {
    let browserFound = false;
    for (const profilesDir of browser.dirs) {
      let entries;
      try {
        entries = fs.readdirSync(profilesDir, { withFileTypes: true });
      } catch {
        continue;
      }
      browserFound = true;

      for (const entry of entries) {
        if (!entry.isDirectory() || entry.isSymbolicLink()) continue;
        const profileDir = path.join(profilesDir, entry.name);
        const hasCookies = fs.existsSync(path.join(profileDir, "cookies.sqlite"));
        const hasLogins = fs.existsSync(path.join(profileDir, "logins.json"));
        if (!hasCookies && !hasLogins) continue;

        meta.profiles++;
        const savedLogins = [];
        const authNames = [];
        const sessionNames = [];

        if (hasCookies) {
          meta.databases++;
          const res = inspectSqlite(path.join(profileDir, "cookies.sqlite"), [
            { sql: "SELECT host, name FROM moz_cookies WHERE host LIKE ?", params: ["%systemdlc.com%"] },
          ]);
          if (!res.ok) {
            meta.skipped++;
          } else {
            const classified = collectCookieReasons(res.results[0] || []);
            authNames.push(...classified.authNames);
            sessionNames.push(...classified.sessionNames);
          }
        }

        if (hasLogins) {
          try {
            const raw = fs.readFileSync(path.join(profileDir, "logins.json"), "utf8");
            if (raw.toLowerCase().includes("systemdlc.com")) {
              try {
                const parsed = JSON.parse(raw);
                const logins = Array.isArray(parsed.logins) ? parsed.logins : [];
                for (const login of logins) {
                  const host = `${login.hostname || ""} ${login.formSubmitURL || ""} ${login.httpRealm || ""}`.toLowerCase();
                  if (host.includes("systemdlc.com")) savedLogins.push("");
                }
                if (!logins.some((l) => `${l.hostname || ""} ${l.formSubmitURL || ""}`.toLowerCase().includes("systemdlc.com"))) {
                  // файл содержит домен, но структура нестандартная — фиксируем сам факт
                  if (raw.toLowerCase().includes("systemdlc.com")) savedLogins.push("");
                }
              } catch {
                savedLogins.push("");
              }
            }
          } catch {
            /* ignore */
          }
        }

        const finding = makeBrowserFinding({
          browserId: browser.id,
          browserFamily: "firefox",
          browserName: browser.name,
          profileLabel: entry.name,
          profileDir,
          profileName: entry.name,
          savedLogins,
          authNames: [...new Set(authNames)],
          sessionNames: [...new Set(sessionNames)],
          localAuth: false,
        });
        if (finding) findings.push(finding);
      }
    }
    if (browserFound) meta.browsersFound++;
  }

  const summary = !DatabaseSync
    ? "Проверка браузеров недоступна: node:sqlite не поддерживается"
    : meta.profiles
      ? `Проверено профилей браузеров: ${meta.profiles}, найдено подозрительных: ${findings.length}`
      : "Профили браузеров не найдены или не содержат данных";

  return { findings, summary, meta };
}

// ---------------------------------------------------------------------------
// Диспетчер шагов
// ---------------------------------------------------------------------------

async function handleStep(step) {
  if (!state.initialized) throw new Error("Верификатор не инициализирован");

  switch (step.kind) {
    case "names":
      return scanNames(step);
    case "sizes":
      return scanSizes(step);
    case "content-30720":
      return scanContent30720(step);
    case "jar-lpng-mcmod":
      return scanJarLpngMcmod(step);
    case "jar-lpng-classes":
      return scanJarLpngClasses(step);
    case "jar-intel":
      return scanJarIntel();
    case "exe-range":
      return scanExeRange(step);
    case "script-java-jar":
      return scanScriptJavaJar(step);
    case "jar-range":
      return scanJarRange(step);
    case "java-log":
      return scanJavaLauncherLog();
    case "utorrent":
      return scanUTorrentConfigs();
    case "browsers":
      return scanBrowsers();
    default:
      return { findings: [], summary: `Неизвестный тип проверки: ${step.kind}`, meta: {} };
  }
}
