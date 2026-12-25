"use strict";

/**
 * Дополнительные программы проверяющего (вкладка «Дополнительные программы»):
 *   Everifying      — аудит JAR-модов в лаунчерах (Fabric/Forge/NeoForge metadata + классы)
 *   ShellBack       — автозагрузка, реестр Run/RunOnce, недавние файлы
 *   System Informer — процессы, пути и командные строки
 *   Everyfinding    — корзина, Temp, OneDrive и общие папки
 *   Journal Trace   — история PowerShell, RunMRU (Win+R), Prefetch
 *   Ocean           — hosts, DNS-кэш и системный прокси
 *
 * Все команды выполняются скрытно (windowsHide), без открытия консоли и Win+R.
 */

const { app, shell } = require("electron");
const fs = require("node:fs");
const fsp = fs.promises;
const path = require("node:path");
const os = require("node:os");
const zlib = require("node:zlib");
const { execFile } = require("node:child_process");
const signatures = require("../shared/signatures");

const MB = 1024 * 1024;
const KB = 1024;

const PROGRAMS = [
  {
    id: "everifying",
    name: "Everifying",
    title: "Аудит JAR-клиентов",
    subtitle: "Метаданные Fabric / Forge / NeoForge и классы чит-клиентов в папках mods",
    badge: "EVERIFYING",
    eta: "~4 сек",
    stepsHint: "3 шага",
    accent: "orange",
  },
  {
    id: "shellback",
    name: "ShellBack",
    title: "Автозагрузка и недавние файлы",
    subtitle: "Startup, ключи Run/RunOnce и список недавних документов",
    badge: "SHELLBACK",
    eta: "~3 сек",
    stepsHint: "3 шага",
    accent: "red",
  },
  {
    id: "systeminformer",
    name: "System Informer",
    title: "Процессы и командные строки",
    subtitle: "Запущенные процессы, пути исполняемых файлов и аргументы Java",
    badge: "SYSTEM INFORMER",
    eta: "~2 сек",
    stepsHint: "2 шага",
    accent: "amber",
  },
  {
    id: "everyfinding",
    name: "Everyfinding",
    title: "Корзина, Temp и OneDrive",
    subtitle: "Следы удалённых и временных чит-файлов в корзине и общих папках",
    badge: "EVERYFINDING",
    eta: "~4 сек",
    stepsHint: "3 шага",
    accent: "ember",
  },
  {
    id: "journaltrace",
    name: "Journal Trace",
    title: "Журнал запусков и история команд",
    subtitle: "История PowerShell, кэш Win+R (RunMRU) и следы запуска в Prefetch",
    badge: "JOURNAL TRACE",
    eta: "~3 сек",
    stepsHint: "3 шага",
    accent: "wine",
  },
  {
    id: "ocean",
    name: "Ocean",
    title: "Сеть, hosts и прокси",
    subtitle: "Файл hosts, DNS-кэш и настройки системного прокси",
    badge: "OCEAN",
    eta: "~2 сек",
    stepsHint: "3 шага",
    accent: "coral",
  },
];

const PROGRAM_MAP = new Map(PROGRAMS.map((p) => [p.id, p]));

let activeProgram = null; // { win, id, findingsById, running, cancelled }

// ---------------------------------------------------------------------------
// Матчер чит-имён (та же логика, что у верификатора, без лишних зависимостей)
// ---------------------------------------------------------------------------

const ALLOW = new Set(signatures.ALLOW_TOKENS.map((t) => t.toLowerCase()));
const WEAK = new Set([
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
const EXEC_EXTS = new Set([
  ".jar", ".exe", ".dll", ".zip", ".akr", ".celka", ".wex", ".sraka", ".bat", ".cmd", ".ps1",
  ".vbs", ".vbe", ".wsf", ".scr", ".com", ".msi", ".lnk", ".url",
]);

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

function extOf(name) {
  const lower = String(name).toLowerCase();
  const idx = lower.lastIndexOf(".");
  return idx > 0 ? lower.slice(idx) : "";
}

function stripExt(name) {
  const ext = extOf(name);
  return ext ? name.slice(0, name.length - ext.length) : name;
}

function buildMatcher() {
  const unique = new Map();
  for (const rawToken of [
    ...signatures.NAME_BLOCK_1,
    ...signatures.NAME_BLOCK_2,
    ...signatures.EXTRA_CHEAT_NAMES,
  ]) {
    const raw = String(rawToken).trim();
    const low = raw.toLowerCase();
    if (!raw || low === "1.16.5" || ALLOW.has(low)) continue;
    if (!unique.has(low)) unique.set(low, raw);
  }

  const ctx = { ext: [], dotted: [], strongByWord: new Map(), weakByCompact: new Map(), multi: [], strongList: [] };

  for (const [low, raw] of unique) {
    if (/^\.(akr|celka|sraka|wex)$/.test(low)) {
      ctx.ext.push({ raw, low });
      continue;
    }
    if (low.includes(".")) {
      const info = { raw, low, spaced: splitCamel(raw), compact: splitCamel(raw).replace(/ /g, ""), weak: false };
      ctx.dotted.push(info);
      ctx.strongList.push(info);
      continue;
    }
    const spaced = splitCamel(raw);
    const compact = spaced.replace(/ /g, "");
    if (!spaced) continue;
    const weak = WEAK.has(low);
    const info = { raw, low, spaced, compact, weak, multi: spaced.includes(" ") };
    if (info.multi) {
      if (weak) continue;
      ctx.multi.push(info);
      ctx.strongList.push(info);
    } else if (weak) {
      if (!ctx.weakByCompact.has(compact)) ctx.weakByCompact.set(compact, info);
    } else {
      if (!ctx.strongByWord.has(spaced)) ctx.strongByWord.set(spaced, info);
      ctx.strongList.push(info);
    }
  }
  return ctx;
}

const MATCHER = buildMatcher();
const STRONG_TEXT_INFO = MATCHER.strongList;

function matchName(name, { allowWeak = false } = {}) {
  const rawLower = String(name).toLowerCase();
  const matched = [];
  const seen = new Set();
  const add = (info) => {
    if (!info || seen.has(info.low)) return;
    seen.add(info.low);
    matched.push(info.raw);
  };

  for (const t of MATCHER.ext) {
    if (rawLower.endsWith(t.low) || extOf(rawLower) === t.low) add(t);
  }
  for (const t of MATCHER.dotted) {
    if (rawLower.includes(t.low)) add(t);
  }

  const base = stripExt(name);
  const spaced = splitCamel(base);
  const compact = spaced.replace(/ /g, "");
  if (!spaced) return matched;

  for (const word of spaced.split(" ")) {
    const info = MATCHER.strongByWord.get(word);
    if (info) add(info);
  }

  if (allowWeak && EXEC_EXTS.has(extOf(name))) {
    const weakInfo = MATCHER.weakByCompact.get(compact);
    if (weakInfo) add(weakInfo);
  }

  const padded = ` ${spaced} `;
  for (const info of MATCHER.multi) {
    if (
      padded.includes(` ${info.spaced} `) ||
      compact === info.compact ||
      (info.compact.length >= 8 && compact.includes(info.compact))
    ) {
      add(info);
    }
  }
  for (const info of STRONG_TEXT_INFO) {
    if (!info.multi && compact === info.compact) add(info);
    else if (info.compact.length >= 8 && compact.includes(info.compact)) add(info);
  }

  return matched;
}

const TEXT_REGEX_CACHE = new Map();
function textRegex(info) {
  if (TEXT_REGEX_CACHE.has(info.low)) return TEXT_REGEX_CACHE.get(info.low);
  let source;
  if (info.low.includes(".")) {
    source = info.low.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  } else if (info.multi) {
    source = info.spaced
      .split(" ")
      .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
      .join("[\\s._\\-/\\\\]*");
  } else {
    const escaped = info.low.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    source = info.low.length >= 5 ? `(?:^|[^a-z0-9])${escaped}` : `(?:^|[^a-z0-9])${escaped}(?:[^a-z0-9]|$)`;
  }
  let regex;
  try {
    regex = new RegExp(source, "i");
  } catch {
    regex = null;
  }
  TEXT_REGEX_CACHE.set(info.low, regex);
  return regex;
}

function findStrongInText(text, limit = 6) {
  const value = String(text || "");
  if (!value) return [];
  const hits = [];
  for (const info of STRONG_TEXT_INFO) {
    if (hits.length >= limit) break;
    const re = textRegex(info);
    if (re && re.test(value)) hits.push(info.raw);
  }
  return hits;
}

// ---------------------------------------------------------------------------
// Системные помощники (скрытые процессы)
// ---------------------------------------------------------------------------

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function formatNumber(n) {
  return String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
}

function shorten(text, max = 150) {
  const clean = String(text || "").replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

function execHidden(file, args, timeout = 12000) {
  return new Promise((resolve) => {
    execFile(
      file,
      args,
      { windowsHide: true, timeout, maxBuffer: 16 * MB, encoding: "utf8" },
      (error, stdout, stderr) => {
        resolve({ ok: !error, stdout: stdout || "", stderr: stderr || "" });
      }
    );
  });
}

function psQuote(value) {
  return String(value).replace(/'/g, "''");
}

async function runPowerShell(script, timeout = 15000) {
  const command = `[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; $OutputEncoding=[Console]::OutputEncoding; ${script}`;
  return execHidden(
    "powershell.exe",
    ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-WindowStyle", "Hidden", "-Command", command],
    timeout
  );
}

function systemPaths() {
  const home = app.getPath("home");
  const local = process.env.LOCALAPPDATA || path.join(home, "AppData", "Local");
  const roaming = process.env.APPDATA || path.join(home, "AppData", "Roaming");
  const temp = process.env.TEMP || process.env.TMP || app.getPath("temp") || os.tmpdir();
  const programData = process.env.ProgramData || process.env.PROGRAMDATA || "C:\\ProgramData";
  const windir = process.env.WINDIR || process.env.SystemRoot || "C:\\Windows";
  return { home, local, roaming, temp, programData, windir };
}

function fileExists(p) {
  try {
    return Boolean(p) && fs.existsSync(p);
  } catch {
    return false;
  }
}

function extractExePath(commandLine) {
  const text = String(commandLine || "");
  const quoted = text.match(/"([^"]+\.exe)"/i);
  if (quoted && fileExists(quoted[1])) return quoted[1];
  const plain = text.match(/([A-Za-z]:\\[^"]+?\.exe)\b/i);
  if (plain && fileExists(plain[1])) return plain[1];
  return null;
}

// ---------------------------------------------------------------------------
// Мини-чтение JAR (central directory + извлечение метаданных)
// ---------------------------------------------------------------------------

const META_NAMES = new Set([
  "fabric.mod.json", "mods.toml", "neoforge.mods.toml", "mcmod.info", "plugin.yml",
  "manifest.mf", "litemod.json",
]);

function readJar(filePath) {
  let fd = -1;
  try {
    fd = fs.openSync(filePath, "r");
    const size = fs.fstatSync(fd).size;
    if (size < 22 || size > 80 * MB) return null;
    const tailLen = Math.min(size, 65557 + 20);
    const tailStart = size - tailLen;
    const tail = Buffer.allocUnsafe(tailLen);
    fs.readSync(fd, tail, 0, tailLen, tailStart);

    let eocd = -1;
    for (let i = tailLen - 22; i >= 0; i--) {
      if (
        tail[i] === 0x50 && tail[i + 1] === 0x4b && tail[i + 2] === 0x05 && tail[i + 3] === 0x06 &&
        tail.readUInt32LE(i) === 0x06054b50
      ) {
        eocd = i;
        break;
      }
    }
    if (eocd < 0) return null;
    const total = tail.readUInt16LE(eocd + 10);
    const cdSize = tail.readUInt32LE(eocd + 12);
    const cdOffset = tail.readUInt32LE(eocd + 16);
    if (
      total === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff ||
      cdSize <= 0 || cdSize > 8 * MB || cdOffset + cdSize > size
    ) {
      return null;
    }

    const relative = cdOffset - tailStart;
    let cd;
    if (relative >= 0 && relative + cdSize <= tailLen) cd = tail.subarray(relative, relative + cdSize);
    else {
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
      const base = entryName.slice(entryName.lastIndexOf("/") + 1);
      if (META_NAMES.has(base) && metaEntries.length < 10) {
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
    return { entries, metaEntries };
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

function readJarEntry(filePath, entry) {
  if (!entry || entry.compSize > 2 * MB || entry.uncompSize > MB) return null;
  let fd = -1;
  try {
    fd = fs.openSync(filePath, "r");
    const local = Buffer.allocUnsafe(30);
    fs.readSync(fd, local, 0, 30, entry.localOffset);
    if (local.readUInt32LE(0) !== 0x04034b50) return null;
    const dataStart = entry.localOffset + 30 + local.readUInt16LE(26) + local.readUInt16LE(28);
    const packed = Buffer.allocUnsafe(entry.compSize);
    fs.readSync(fd, packed, 0, entry.compSize, dataStart);
    if (entry.method === 0) return packed.toString("utf8");
    if (entry.method === 8) return zlib.inflateRawSync(packed, { maxOutputLength: MB }).toString("utf8");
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
  const push = (value) => {
    if (typeof value === "string" && value.trim()) values.push({ source: base, value: value.trim() });
  };
  try {
    if (base === "fabric.mod.json") {
      const parsed = JSON.parse(text.replace(/^\uFEFF/, ""));
      push(parsed.id);
      push(parsed.name);
    } else if (base === "mods.toml" || base === "neoforge.mods.toml") {
      for (const m of text.matchAll(/modId\s*=\s*"([^"]+)"/g)) push(m[1]);
      for (const m of text.matchAll(/displayName\s*=\s*"([^"]+)"/g)) push(m[1]);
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
            push(mod.modid || mod.modId);
            push(mod.name);
          }
        }
      }
    } else if (base === "plugin.yml") {
      for (const m of text.matchAll(/^(?:name|main)\s*:\s*['"]?([^'"\r\n#]+)/gm)) push(m[1]);
    } else if (base === "manifest.mf") {
      for (const m of text.matchAll(/^(?:Implementation-Title|Specification-Title|Main-Class)\s*:\s*(.+)$/gm)) {
        push(m[1]);
      }
    } else if (base === "litemod.json") {
      const parsed = JSON.parse(text.replace(/^\uFEFF/, ""));
      push(parsed.name);
    }
  } catch {
    /* ignore */
  }
  return values;
}

function inspectJarIdentity(filePath) {
  const jar = readJar(filePath);
  if (!jar) return { packages: [], meta: [] };
  const result = { packages: [], meta: [] };

  for (const pkg of signatures.KNOWN_CHEAT_PACKAGES) {
    if (jar.entries.some((e) => e.startsWith(pkg))) result.packages.push(pkg);
  }
  const ids = new Set(signatures.KNOWN_CHEAT_MOD_IDS.map((x) => x.toLowerCase()));
  const seen = new Set();
  for (const meta of jar.metaEntries) {
    const text = readJarEntry(filePath, meta);
    if (!text) continue;
    for (const item of metadataValues(meta.name, text)) {
      const value = item.value.trim();
      if (!value || value.length > 90 || value.includes("${") || value.includes("$(") || value.includes("@")) continue;
      const idHit = ids.has(value.toLowerCase().replace(/_/g, " "));
      const nameHit = matchName(value).length > 0;
      if (!idHit && !nameHit) continue;
      const key = `${item.source}|${value}`;
      if (seen.has(key)) continue;
      seen.add(key);
      result.meta.push({ source: item.source, value });
    }
  }
  return result;
}

// ---------------------------------------------------------------------------
// Объединение находок программ
// ---------------------------------------------------------------------------

function combineFindings(rawFindings) {
  const map = new Map();
  for (const f of rawFindings) {
    if (!f) continue;
    const action = f.action || { type: "info", message: "Подробности указаны в описании." };
    const key = action.type === "info" ? `info:${f.path}` : `file:${String(action.path || f.path).toLowerCase()}`;
    let entry = map.get(key);
    if (!entry) {
      entry = { path: f.path || action.path || "—", action, priority: 0, reasons: [] };
      map.set(key, entry);
    }
    const sig = `${f.category}|${f.title}|${f.detail}`;
    if (!entry.reasons.some((r) => r.sig === sig)) {
      entry.reasons.push({
        sig,
        priority: Number(f.priority) || 50,
        category: f.category || "name",
        title: f.title || "Подозрительный элемент",
        detail: f.detail || "",
      });
    }
    entry.priority = Math.max(entry.priority, Number(f.priority) || 50);
  }

  const list = [...map.values()].map((entry) => {
    entry.reasons.sort((a, b) => b.priority - a.priority);
    const primary = entry.reasons[0];
    const rest = entry.reasons.slice(1);
    let detail = primary.detail || "";
    if (rest.length) {
      detail += `${detail ? " " : ""}Также: ${rest.slice(0, 3).map((r) => r.title).join("; ")}${
        rest.length > 3 ? ` и ещё ${rest.length - 3}` : ""
      }.`;
    }
    return {
      id: "",
      priority: entry.priority,
      category: primary.category,
      title: primary.title,
      detail,
      path: entry.path,
      action: entry.action,
    };
  });

  list.sort((a, b) => b.priority - a.priority || a.title.localeCompare(b.title, "ru"));
  list.forEach((f, i) => {
    f.id = `p-${i + 1}`;
  });
  return list;
}

function fileFinding(filePath, overrides) {
  return {
    priority: 70,
    category: "name",
    title: "",
    detail: "",
    path: filePath,
    action: { type: "select-file", path: filePath },
    ...overrides,
  };
}

function infoFinding(label, title, detail, category = "trace", priority = 66) {
  return {
    priority,
    category,
    title,
    detail,
    path: label,
    action: { type: "info", message: label },
  };
}

// ---------------------------------------------------------------------------
// 1. Everifying — аудит JAR-клиентов в лаунчерах
// ---------------------------------------------------------------------------

async function discoverModsDirs(paths) {
  const roots = [
    path.join(paths.roaming, ".minecraft", "mods"),
    path.join(paths.roaming, "PrismLauncher", "instances"),
    path.join(paths.roaming, "MultiMC", "instances"),
    path.join(paths.roaming, "com.modrinth.theseus", "profiles"),
    path.join(paths.local, "ModrinthApp", "profiles"),
    path.join(paths.roaming, "CurseForge", "minecraft", "Instances"),
    path.join(paths.roaming, ".gdlauncher", "instances"),
    path.join(paths.roaming, "gdlauncher_next", "instances"),
  ];

  const found = new Set();
  const skipNames = new Set([
    "libraries", "versions", "assets", "cache", "logs", "screenshots", "saves", "resourcepacks",
    "shaderpacks", "natives", "runtime", "jre", "node_modules", ".git", "crash-reports",
  ]);

  async function walk(dir, depth) {
    if (found.size >= 20 || depth > 5) return;
    let entries;
    try {
      entries = await fsp.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.isSymbolicLink()) continue;
      const full = path.join(dir, entry.name);
      const lower = entry.name.toLowerCase();
      if (lower === "mods") {
        found.add(full);
        continue;
      }
      if (skipNames.has(lower)) continue;
      await walk(full, depth + 1);
    }
  }

  for (const root of roots) {
    let st;
    try {
      st = await fsp.stat(root);
    } catch {
      continue;
    }
    if (!st.isDirectory()) continue;
    if (path.basename(root).toLowerCase() === "mods") {
      found.add(root);
      continue;
    }
    await walk(root, 0);
  }

  const jars = [];
  const seen = new Set();
  for (const modsDir of found) {
    const queue = [{ dir: modsDir, depth: 0 }];
    while (queue.length && jars.length < 1500) {
      const cur = queue.shift();
      let entries;
      try {
        entries = await fsp.readdir(cur.dir, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const entry of entries) {
        if (entry.isSymbolicLink()) continue;
        const full = path.join(cur.dir, entry.name);
        if (entry.isDirectory()) {
          if (cur.depth < 1) queue.push({ dir: full, depth: cur.depth + 1 });
          continue;
        }
        if (!entry.isFile() || !entry.name.toLowerCase().endsWith(".jar")) continue;
        if (jars.length >= 1500) break;
        const key = full.toLowerCase();
        if (seen.has(key)) continue;
        let st;
        try {
          st = await fsp.stat(full);
        } catch {
          continue;
        }
        if (st.size < 1024 || st.size > 80 * MB) continue;
        seen.add(key);
        jars.push({ path: full, name: entry.name, size: st.size });
      }
    }
  }

  return { modsDirs: [...found], jars };
}

async function scanEverifying(paths, state) {
  let jars = [];
  let modsDirs = [];
  const findings = [];

  const steps = [
    {
      label: "Поиск папок mods в лаунчерах",
      preview: "%APPDATA%\\.minecraft\\mods · Prism · CurseForge · Modrinth · GDLauncher",
      title: "Everifying · поиск лаунчеров",
      subtitle: "Обнаружение папок mods в популярных лаунчерах Minecraft",
      run: async () => {
        const discovered = await discoverModsDirs(paths);
        modsDirs = discovered.modsDirs;
        jars = discovered.jars;
        return {
          findings: [],
          summary: `Найдено папок mods: ${modsDirs.length}, JAR-файлов: ${jars.length}`,
        };
      },
    },
    {
      label: "Разбор метаданных и классов JAR",
      preview: "fabric.mod.json · mods.toml · mcmod.info · путь классов",
      title: "Everifying · анализ JAR-клиентов",
      subtitle: "Проверка метаданных Fabric/Forge/NeoForge и классов известных чит-клиентов",
      run: async () => {
        const startedAt = Date.now();
        let checked = 0;
        for (const jar of jars) {
          if (checked >= 900 || Date.now() - startedAt > 5500) break;
          checked++;
          const nameMatches = matchName(jar.name, { allowWeak: true });
          if (nameMatches.length) {
            findings.push(
              fileFinding(jar.path, {
                priority: 90,
                category: "name",
                title: `Имя JAR совпадает с сигнатурой: ${nameMatches.slice(0, 3).join(", ")}`,
                detail: `В папке mods найден архив «${jar.name}» с именем чит-клиента/модуля из проверенного списка.`,
              })
            );
          }
          const identity = inspectJarIdentity(jar.path);
          if (identity.packages.length) {
            findings.push(
              fileFinding(jar.path, {
                priority: 99,
                category: "jar",
                title: `JAR содержит классы чит-клиента: ${identity.packages[0]}`,
                detail: `Внутри «${jar.name}» найдены классы по пути «${identity.packages[0]}» — высокоточная сигнатура реального чит-клиента.`,
              })
            );
          }
          for (const hit of identity.meta.slice(0, 2)) {
            findings.push(
              fileFinding(jar.path, {
                priority: 98,
                category: "jar",
                title: `Метаданные JAR указывают на чит-клиент: ${hit.value}`,
                detail: `В ${hit.source} архива «${jar.name}» указано «${hit.value}» — идентификатор чит-клиента из проверенного списка.`,
              })
            );
          }
        }
        return { findings, summary: `Проверено JAR: ${checked}, найдено чит-клиентов: ${combineFindings(findings).length}` };
      },
    },
  ];

  return {
    steps,
    stats: () => ({ files: jars.length, dirs: modsDirs.length, scannedJars: jars.length }),
    doneSummary: () =>
      `Папок mods: ${modsDirs.length} · JAR: ${jars.length} · подтверждённых совпадений: ${combineFindings(findings).length}`,
  };
}

// ---------------------------------------------------------------------------
// 2. ShellBack — автозагрузка, Run/RunOnce, недавние файлы
// ---------------------------------------------------------------------------

async function scanStartupFolder(dir, findings, label) {
  let entries;
  try {
    entries = await fsp.readdir(dir, { withFileTypes: true });
  } catch {
    return 0;
  }
  let count = 0;
  for (const entry of entries) {
    if (!entry.isFile() || entry.name.toLowerCase() === "desktop.ini") continue;
    count++;
    const full = path.join(dir, entry.name);
    const matches = matchName(entry.name, { allowWeak: true });
    const strong = matches.filter(Boolean);
    if (!strong.length) continue;
    findings.push(
      fileFinding(full, {
        priority: 92,
        category: "startup",
        title: `Автозагрузка: ${shorten(entry.name, 60)}`,
        detail: `В папке автозагрузки (${label}) найден объект с сигнатурой «${strong.slice(0, 3).join(", ")}».`,
      })
    );
  }
  return count;
}

function parseRegValues(output) {
  const values = [];
  for (const line of String(output || "").split(/\r?\n/)) {
    const match = line.match(/^\s{4}(.+?)\s{4}(REG_[A-Z0-9_]+)\s{4}(.*)$/);
    if (match) values.push({ name: match[1].trim(), type: match[2], value: match[3].trim() });
  }
  return values;
}

async function checkRunKeys(findings) {
  const keys = [
    ["HKCU", "Software\\Microsoft\\Windows\\CurrentVersion\\Run"],
    ["HKCU", "Software\\Microsoft\\Windows\\CurrentVersion\\RunOnce"],
    ["HKLM", "Software\\Microsoft\\Windows\\CurrentVersion\\Run"],
    ["HKLM", "Software\\Microsoft\\Windows\\CurrentVersion\\RunOnce"],
    ["HKLM", "Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Run"],
  ];
  let total = 0;
  for (const [hive, subkey] of keys) {
    const res = await execHidden("reg.exe", ["query", `${hive}\\${subkey}`], 7000);
    if (!res.ok) continue;
    const values = parseRegValues(res.stdout);
    total += values.length;
    for (const value of values) {
      const text = `${value.name} ${value.value}`;
      const hits = findStrongInText(text);
      if (!hits.length) continue;
      const exe = extractExePath(value.value);
      const title = `Автозагрузка (реестр): ${shorten(value.name, 50)}`;
      const detail = `Ключ ${hive}\\${subkey}: команда «${shorten(value.value, 140)}» содержит сигнатуру «${hits.slice(0, 3).join(", ")}».`;
      if (exe) findings.push(fileFinding(exe, { priority: 95, category: "startup", title, detail }));
      else findings.push(infoFinding(`Реестр: ${hive}\\${subkey}\\${value.name}`, title, detail, "startup", 90));
    }
  }
  return total;
}

async function checkRecent(findings, paths) {
  const recent = path.join(paths.roaming, "Microsoft", "Windows", "Recent");
  let entries;
  try {
    entries = await fsp.readdir(recent, { withFileTypes: true });
  } catch {
    return 0;
  }
  let count = 0;
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.toLowerCase().endsWith(".lnk")) continue;
    count++;
    const matches = matchName(entry.name, { allowWeak: false });
    if (!matches.length) continue;
    const full = path.join(recent, entry.name);
    findings.push(
      fileFinding(full, {
        priority: 64,
        category: "trace",
        title: `Недавний файл: ${shorten(entry.name.replace(/\.lnk$/i, ""), 60)}`,
        detail: `В списке недавних документов найдено имя с сигнатурой «${matches.slice(0, 3).join(", ")}».`,
      })
    );
  }
  return count;
}

async function scanShellBack(paths) {
  const findings = [];
  const stats = { startup: 0, registry: 0, recent: 0 };
  const steps = [
    {
      label: "Папки автозагрузки",
      preview: "Start Menu\\Programs\\Startup · пользователь и система",
      title: "ShellBack · автозагрузка",
      subtitle: "Проверка файлов в папках Startup пользователя и системы",
      run: async () => {
        stats.startup += await scanStartupFolder(
          path.join(paths.roaming, "Microsoft", "Windows", "Start Menu", "Programs", "Startup"),
          findings,
          "пользователь"
        );
        stats.startup += await scanStartupFolder(
          path.join(paths.programData, "Microsoft", "Windows", "Start Menu", "Programs", "Startup"),
          findings,
          "система"
        );
        return { findings, summary: `Проверено объектов автозагрузки: ${stats.startup}` };
      },
    },
    {
      label: "Реестр Run / RunOnce",
      preview: "HKCU\\…\\Run · HKLM\\…\\RunOnce · WOW6432Node",
      title: "ShellBack · реестр автозагрузки",
      subtitle: "Чтение ключей Run и RunOnce без открытия редактора реестра",
      run: async () => {
        stats.registry = await checkRunKeys(findings);
        return { findings, summary: `Записей в ключах Run/RunOnce: ${stats.registry}, совпадений: ${combineFindings(findings).length}` };
      },
    },
    {
      label: "Недавние документы",
      preview: "%APPDATA%\\Microsoft\\Windows\\Recent\\*.lnk",
      title: "ShellBack · недавние файлы",
      subtitle: "Поиск сигнатур в списке недавних документов Windows",
      run: async () => {
        stats.recent = await checkRecent(findings, paths);
        return { findings, summary: `Проверено ярлыков Recent: ${stats.recent}` };
      },
    },
  ];
  return {
    steps,
    stats: () => ({ files: stats.startup + stats.recent, ...stats }),
    doneSummary: () =>
      `Автозагрузка: ${stats.startup + stats.registry} · недавних: ${stats.recent} · совпадений: ${combineFindings(findings).length}`,
  };
}

// ---------------------------------------------------------------------------
// 3. System Informer — процессы и командные строки
// ---------------------------------------------------------------------------

async function getProcesses() {
  const script =
    "Get-CimInstance Win32_Process | Select-Object ProcessId,Name,ExecutablePath,CommandLine | ConvertTo-Json -Compress -Depth 2";
  const res = await runPowerShell(script, 14000);
  if (res.ok && res.stdout.trim()) {
    try {
      const parsed = JSON.parse(res.stdout.trim());
      const list = Array.isArray(parsed) ? parsed : [parsed];
      return { processes: list.filter(Boolean), source: "Get-CimInstance" };
    } catch {
      /* fall through */
    }
  }
  const fallback = await execHidden("tasklist.exe", ["/FO", "CSV", "/NH"], 8000);
  const processes = [];
  if (fallback.ok) {
    for (const line of fallback.stdout.split(/\r?\n/)) {
      const m = line.match(/^"([^"]+)","(\d+)"/);
      if (m) processes.push({ Name: m[1], ProcessId: Number(m[2]), ExecutablePath: null, CommandLine: null });
    }
  }
  return { processes, source: "tasklist" };
}

async function scanSystemInformer() {
  let processes = [];
  let source = "";
  const findings = [];
  const steps = [
    {
      label: "Список процессов",
      preview: "Win32_Process · ProcessId · ExecutablePath · CommandLine",
      title: "System Informer · процессы",
      subtitle: "Получение списка запущенных процессов скрытым запросом",
      run: async () => {
        const result = await getProcesses();
        processes = result.processes;
        source = result.source;
        return { findings: [], summary: `Получено процессов: ${processes.length} (${source})` };
      },
    },
    {
      label: "Проверка имён и командных строк",
      preview: "имена процессов · пути · аргументы java -jar",
      title: "System Informer · анализ",
      subtitle: "Сопоставление процессов, путей и командных строк с сигнатурами",
      run: async () => {
        for (const proc of processes) {
          const name = String(proc.Name || "");
          const cmd = String(proc.CommandLine || "");
          const exe = proc.ExecutablePath ? String(proc.ExecutablePath) : "";
          const nameHits = matchName(name, { allowWeak: true });
          const textHits = findStrongInText(cmd).filter((t) => !nameHits.includes(t));
          const exeHits = exe ? matchName(path.basename(exe), { allowWeak: true }).filter((t) => !nameHits.includes(t)) : [];
          const hits = [...new Set([...nameHits, ...textHits, ...exeHits])];
          if (!hits.length) continue;
          const pid = proc.ProcessId || "?";
          const title = `Подозрительный процесс: ${shorten(name || "без имени", 46)} (PID ${pid})`;
          const detail = `Сигнатуры: ${hits.slice(0, 4).join(", ")}.${cmd ? ` Командная строка: ${shorten(cmd, 150)}` : ""}`;
          if (exe && fileExists(exe)) findings.push(fileFinding(exe, { priority: 94, category: "process", title, detail }));
          else findings.push(infoFinding(`Процесс ${name || "?"} (PID ${pid})`, title, detail, "process", 90));
        }
        return { findings, summary: `Найдено подозрительных процессов: ${combineFindings(findings).length}` };
      },
    },
  ];
  return {
    steps,
    stats: () => ({ files: processes.length, processes: processes.length, source }),
    doneSummary: () =>
      `Процессов проверено: ${processes.length} · подозрительных: ${combineFindings(findings).length}`,
  };
}

// ---------------------------------------------------------------------------
// 4. Everyfinding — корзина, Temp, OneDrive и общие папки
// ---------------------------------------------------------------------------

async function scanRecycleBin(findings, paths) {
  let count = 0;
  const roots = [`${path.parse(paths.home).root}$Recycle.Bin`];
  for (const root of roots) {
    let sids;
    try {
      sids = await fsp.readdir(root, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const sid of sids) {
      if (!sid.isDirectory()) continue;
      const dir = path.join(root, sid.name);
      let entries;
      try {
        entries = await fsp.readdir(dir, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const entry of entries) {
        if (!entry.isFile() || !/^\$i/i.test(entry.name)) continue;
        count++;
        const infoPath = path.join(dir, entry.name);
        let original = "";
        try {
          const stat = await fsp.stat(infoPath);
          if (stat.size > 16 && stat.size < 8192) {
            const buf = await fsp.readFile(infoPath);
            original = buf.subarray(24).toString("utf16le").split("\u0000")[0];
          }
        } catch {
          /* ignore */
        }
        const baseName = original ? path.basename(original.replace(/\\/g, "/")) : "";
        if (!baseName) continue;
        const matches = matchName(baseName, { allowWeak: true });
        if (!matches.length) continue;
        const contentName = entry.name.replace(/^\$i/i, "$R");
        let target = path.join(dir, contentName);
        if (!fileExists(target)) target = infoPath;
        findings.push(
          fileFinding(target, {
            priority: 92,
            category: "recycle",
            title: `В корзине найдено: ${shorten(baseName, 56)}`,
            detail: `Удалённый файл «${shorten(original, 160)}» совпадает с сигнатурой «${matches.slice(0, 3).join(", ")}».`,
          })
        );
      }
    }
  }
  return count;
}

async function scanNamedFiles(roots, findings, { maxFiles = 2500, budgetMs = 2200, priority = 68, category = "trace" } = {}) {
  const startedAt = Date.now();
  let visited = 0;
  const queue = roots.map((dir) => ({ dir, depth: 0 }));
  const skip = new Set(["node_modules", ".git", "cache", "caches", "code cache", "gpucache", "libraries", "logs"]);

  while (queue.length && visited < maxFiles && Date.now() - startedAt < budgetMs) {
    const cur = queue.shift();
    let entries;
    try {
      entries = await fsp.readdir(cur.dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (visited >= maxFiles || Date.now() - startedAt > budgetMs) break;
      if (entry.isSymbolicLink()) continue;
      const full = path.join(cur.dir, entry.name);
      const lower = entry.name.toLowerCase();
      if (entry.isDirectory()) {
        if (cur.depth < 4 && !skip.has(lower) && !lower.startsWith("lw-verifier-")) {
          queue.push({ dir: full, depth: cur.depth + 1 });
        }
        continue;
      }
      if (!entry.isFile()) continue;
      visited++;
      const matches = matchName(entry.name, { allowWeak: true });
      if (!matches.length) continue;
      findings.push(
        fileFinding(full, {
          priority,
          category,
          title: `Найден файл с сигнатурой: ${shorten(entry.name, 56)}`,
          detail: `Имя файла совпадает с сигнатурой «${matches.slice(0, 3).join(", ")}».`,
        })
      );
    }
  }
  return visited;
}

async function scanEveryfinding(paths) {
  const findings = [];
  const stats = { recycleInfo: 0, tempFiles: 0, sharedFiles: 0 };
  const steps = [
    {
      label: "Корзина ($Recycle.Bin)",
      preview: "$I* → оригинальные имена удалённых файлов",
      title: "Everyfinding · корзина",
      subtitle: "Чтение служебных файлов $I и поиск сигнатур удалённых файлов",
      run: async () => {
        stats.recycleInfo = await scanRecycleBin(findings, paths);
        return { findings, summary: `Проверено записей корзины: ${stats.recycleInfo}` };
      },
    },
    {
      label: "Временная папка Temp",
      preview: "%TEMP% · без lw-verifier-* и системных кэшей",
      title: "Everyfinding · Temp",
      subtitle: "Поиск файлов с именами чит-клиентов во временной папке",
      run: async () => {
        stats.tempFiles = await scanNamedFiles([paths.temp], findings, { maxFiles: 2200, budgetMs: 1800 });
        return { findings, summary: `Просмотрено файлов Temp: ${stats.tempFiles}` };
      },
    },
    {
      label: "OneDrive и общие папки",
      preview: "OneDrive · Public Desktop · Public Documents",
      title: "Everyfinding · общие папки",
      subtitle: "Быстрый поиск сигнатур в OneDrive и общих папках пользователей",
      run: async () => {
        const roots = [
          path.join(paths.home, "OneDrive"),
          path.join(process.env.PUBLIC || "C:\\Users\\Public", "Desktop"),
          path.join(process.env.PUBLIC || "C:\\Users\\Public", "Documents"),
        ];
        stats.sharedFiles = await scanNamedFiles(roots, findings, { maxFiles: 1800, budgetMs: 1600 });
        return { findings, summary: `Просмотрено файлов общих папок: ${stats.sharedFiles}` };
      },
    },
  ];
  return {
    steps,
    stats: () => ({ files: stats.recycleInfo + stats.tempFiles + stats.sharedFiles, ...stats }),
    doneSummary: () =>
      `Корзина: ${stats.recycleInfo} · Temp: ${formatNumber(stats.tempFiles)} · общие: ${formatNumber(stats.sharedFiles)} · совпадений: ${combineFindings(findings).length}`,
  };
}

// ---------------------------------------------------------------------------
// 5. Journal Trace — PowerShell history, RunMRU, Prefetch
// ---------------------------------------------------------------------------

async function scanJournalTrace(paths) {
  const findings = [];
  const stats = { historyLines: 0, runMru: 0, prefetch: 0 };
  const steps = [
    {
      label: "История PowerShell",
      preview: "%APPDATA%\\Microsoft\\Windows\\PowerShell\\PSReadLine\\ConsoleHost_history.txt",
      title: "Journal Trace · история PowerShell",
      subtitle: "Поиск сигнатур чит-клиентов в сохранённых командах PowerShell",
      run: async () => {
        const historyPath = path.join(
          paths.roaming,
          "Microsoft",
          "Windows",
          "PowerShell",
          "PSReadLine",
          "ConsoleHost_history.txt"
        );
        let text;
        try {
          text = await fsp.readFile(historyPath, "utf8");
        } catch {
          return { findings: [], summary: "История PowerShell не найдена — пропущено" };
        }
        const lines = text.split(/\r?\n/);
        stats.historyLines = lines.length;
        const byToken = new Map();
        for (let i = 0; i < lines.length; i++) {
          const hits = findStrongInText(lines[i]);
          for (const hit of hits) {
            if (!byToken.has(hit)) byToken.set(hit, { line: i + 1, text: lines[i] });
          }
          if (byToken.size >= 8) break;
        }
        for (const [token, sample] of byToken) {
          findings.push(
            fileFinding(historyPath, {
              priority: 84,
              category: "trace",
              title: `История PowerShell: команда со сигнатурой «${token}»`,
              detail: `Строка ${sample.line}: ${shorten(sample.text, 150)}`,
            })
          );
        }
        return { findings, summary: `Строк истории: ${lines.length}, совпадений: ${byToken.size}` };
      },
    },
    {
      label: "Кэш Win+R (RunMRU)",
      preview: "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\RunMRU",
      title: "Journal Trace · RunMRU",
      subtitle: "Проверка команд, которые вводились в окне «Выполнить» (Win+R)",
      run: async () => {
        const res = await execHidden(
          "reg.exe",
          ["query", "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\RunMRU"],
          7000
        );
        if (!res.ok) return { findings: [], summary: "Ключ RunMRU не найден — пропущено" };
        const values = parseRegValues(res.stdout).filter((v) => /^[a-z]$/i.test(v.name));
        stats.runMru = values.length;
        for (const value of values) {
          const hits = findStrongInText(value.value);
          if (!hits.length) continue;
          findings.push(
            infoFinding(
              `Реестр: HKCU\\…\\Explorer\\RunMRU\\${value.name}`,
              `Win+R: команда со сигнатурой «${hits.slice(0, 3).join(", ")}»`,
              `В истории «Выполнить» сохранена команда: ${shorten(value.value, 150)}`,
              "trace",
              88
            )
          );
        }
        return { findings, summary: `Записей RunMRU: ${values.length}, совпадений: ${combineFindings(findings).length}` };
      },
    },
    {
      label: "Следы запуска Prefetch",
      preview: "%WINDIR%\\Prefetch\\*.pf",
      title: "Journal Trace · Prefetch",
      subtitle: "Поиск недавно запускавшихся исполняемых файлов с именами чит-клиентов",
      run: async () => {
        const prefetchDir = path.join(paths.windir, "Prefetch");
        let entries;
        try {
          entries = await fsp.readdir(prefetchDir, { withFileTypes: true });
        } catch {
          return { findings: [], summary: "Prefetch недоступен (нет прав) — пропущено" };
        }
        for (const entry of entries) {
          if (!entry.isFile() || !entry.name.toLowerCase().endsWith(".pf")) continue;
          stats.prefetch++;
          const exeName = entry.name.replace(/-[0-9A-F]{8}\.pf$/i, ".exe").replace(/\.pf$/i, ".exe");
          const matches = matchName(exeName, { allowWeak: true });
          if (!matches.length) continue;
          const full = path.join(prefetchDir, entry.name);
          findings.push(
            fileFinding(full, {
              priority: 80,
              category: "trace",
              title: `Prefetch: запускался «${exeName}»`,
              detail: `Файл Prefetch «${entry.name}» указывает на запуск исполняемого файла с сигнатурой «${matches.slice(0, 3).join(", ")}».`,
            })
          );
        }
        return { findings, summary: `Проверено Prefetch-файлов: ${stats.prefetch}, совпадений: ${combineFindings(findings).length}` };
      },
    },
  ];
  return {
    steps,
    stats: () => ({ ...stats }),
    doneSummary: () =>
      `История: ${stats.historyLines} строк · RunMRU: ${stats.runMru} · Prefetch: ${stats.prefetch} · совпадений: ${combineFindings(findings).length}`,
  };
}

// ---------------------------------------------------------------------------
// 6. Ocean — hosts, DNS-кэш, прокси
// ---------------------------------------------------------------------------

async function scanOcean(paths) {
  const findings = [];
  const stats = { hostsMatches: 0, dnsMatches: 0, proxyEnabled: false, proxyValue: "" };
  const domains = signatures.SUSPICIOUS_DOMAINS.map((d) => d.toLowerCase());
  // Технический домен авторизации не показываем в интерфейсе — только как «сайт авторизации».
  const domainLabel = (domain) => (domain === "systemdlc.com" ? "сайт авторизации" : domain);
  const maskAuthDomain = (text) => String(text).replace(/systemdlc\.com/gi, "сайт авторизации");

  const steps = [
    {
      label: "Файл hosts",
      preview: "%WINDIR%\\System32\\drivers\\etc\\hosts",
      title: "Ocean · файл hosts",
      subtitle: "Поиск перенаправлений для доменов чит-клиентов и сайта авторизации",
      run: async () => {
        const hostsPath = path.join(paths.windir, "System32", "drivers", "etc", "hosts");
        let text;
        try {
          text = await fsp.readFile(hostsPath, "utf8");
        } catch {
          return { findings: [], summary: "Файл hosts недоступен — пропущено" };
        }
        const matchedDomains = new Set();
        const lines = text.split(/\r?\n/);
        lines.forEach((line, index) => {
          const clean = line.replace(/#.*$/, "").trim();
          if (!clean) return;
          const lower = clean.toLowerCase();
          for (const domain of domains) {
            if (lower.includes(domain) && !matchedDomains.has(domain)) {
              matchedDomains.add(domain);
              findings.push(
                fileFinding(hostsPath, {
                  priority: 90,
                  category: "network",
                  title: `hosts: перенаправление для ${domainLabel(domain)}`,
                  detail: `Строка ${index + 1}: ${shorten(maskAuthDomain(clean), 150)}`,
                })
              );
            }
          }
        });
        stats.hostsMatches = matchedDomains.size;
        return { findings, summary: `Проверено строк hosts: ${lines.length}, совпадений: ${matchedDomains.size}` };
      },
    },
    {
      label: "DNS-кэш",
      preview: "ipconfig /displaydns · домены чит-клиентов и сайта авторизации",
      title: "Ocean · DNS-кэш",
      subtitle: "Поиск недавно запрашивавшихся доменов чит-клиентов в DNS-кэше",
      run: async () => {
        const res = await execHidden("ipconfig.exe", ["/displaydns"], 8000);
        if (!res.ok) return { findings: [], summary: "DNS-кэш недоступен — пропущено" };
        const lower = res.stdout.toLowerCase();
        const found = domains.filter((d) => lower.includes(d));
        stats.dnsMatches = found.length;
        for (const domain of found.slice(0, 12)) {
          findings.push(
            infoFinding(
              `DNS-кэш: ${domainLabel(domain)}`,
              `В DNS-кэше найден домен ${domainLabel(domain)}`,
              `Компьютер недавно обращался к домену «${domainLabel(domain)}», связанному с чит-клиентами или сайтом авторизации.`,
              "network",
              76
            )
          );
        }
        return { findings, summary: `Доменов из списка в DNS-кэше: ${found.length}` };
      },
    },
    {
      label: "Системный прокси",
      preview: "HKCU\\…\\Internet Settings · ProxyEnable · ProxyServer · AutoConfigURL",
      title: "Ocean · системный прокси",
      subtitle: "Анализ настроек прокси и сценария автонастройки",
      run: async () => {
        const res = await execHidden("reg.exe", ["query", "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings"], 7000);
        if (!res.ok) return { findings: [], summary: "Настройки прокси недоступны — пропущено" };
        const values = parseRegValues(res.stdout);
        const get = (name) => values.find((v) => v.name.toLowerCase() === name.toLowerCase());
        const enable = get("ProxyEnable");
        const server = get("ProxyServer");
        const auto = get("AutoConfigURL");
        stats.proxyEnabled = Boolean(enable && /0x1\b/i.test(enable.value));
        stats.proxyValue = (stats.proxyEnabled && server ? server.value : "") || (auto ? auto.value : "");
        const proxyText = `${stats.proxyEnabled && server ? server.value : ""} ${auto ? auto.value : ""}`.trim();
        const hits = findStrongInText(proxyText);
        const domainHits = domains.filter((d) => proxyText.toLowerCase().includes(d));
        for (const domain of domainHits) {
          findings.push(
            infoFinding(
              `Прокси: ${shorten(proxyText, 80)}`,
              `Прокси указывает на ${domainLabel(domain)}`,
              `В настройках системного прокси обнаружен домен «${domainLabel(domain)}».`,
              "network",
              78
            )
          );
        }
        if (!domainHits.length && hits.length) {
          findings.push(
            infoFinding(
              `Прокси: ${shorten(proxyText, 80)}`,
              `Прокси содержит сигнатуру «${hits[0]}»`,
              `Настройки прокси: ${shorten(proxyText, 150)}`,
              "network",
              72
            )
          );
        }
        const summary = stats.proxyEnabled
          ? `Прокси включён: ${shorten(stats.proxyValue || "да", 60)}`
          : stats.proxyValue
            ? `Автонастройка прокси: ${shorten(stats.proxyValue, 60)}`
            : "Системный прокси не включён";
        return { findings, summary };
      },
    },
  ];
  return {
    steps,
    stats: () => ({ ...stats }),
    doneSummary: () =>
      `hosts: ${stats.hostsMatches} · DNS: ${stats.dnsMatches} · прокси: ${stats.proxyEnabled ? "включён" : "выключен"} · совпадений: ${combineFindings(findings).length}`,
  };
}

const SCANNERS = {
  everifying: scanEverifying,
  shellback: scanShellBack,
  systeminformer: scanSystemInformer,
  everyfinding: scanEveryfinding,
  journaltrace: scanJournalTrace,
  ocean: scanOcean,
};

// ---------------------------------------------------------------------------
// Запуск программы и прогресс
// ---------------------------------------------------------------------------

function emitProgress(win, payload) {
  if (!win || win.isDestroyed()) return;
  try {
    win.webContents.send("scan:progress", payload);
  } catch {
    /* ignore */
  }
}

function isDevTestMode() {
  return !app.isPackaged && process.env.LW_CHECKER_TEST_TOOLS_MODE;
}

async function runProgram(programId, win) {
  const meta = PROGRAM_MAP.get(String(programId || ""));
  if (!meta) return { ok: false, error: "Дополнительная программа не найдена." };
  if (activeProgram && activeProgram.running) {
    return { ok: false, error: "Другая программа уже выполняется." };
  }

  const record = { win, id: meta.id, running: true, findingsById: new Map(), findings: [] };
  activeProgram = record;

  const testMode = isDevTestMode() ? String(process.env.LW_CHECKER_TEST_TOOLS_MODE) : "";
  const startedAt = Date.now();

  try {
    emitProgress(win, {
      phase: meta.id,
      phaseLabel: meta.badge,
      title: meta.title,
      subtitle: "Подготовка модуля…",
      stepText: `${meta.name} · запуск`,
      completedUnits: 0,
      totalUnits: 1,
      activeFraction: 0.25,
      counter: `${meta.name}: инициализация…`,
      feed: null,
    });
    await delay(160);

    const tool = await SCANNERS[meta.id](systemPaths());
    const steps = tool.steps || [];
    const totalUnits = Math.max(1, steps.length);
    const rawFindings = [];
    let stepSummary = "";

    for (let i = 0; i < steps.length; i++) {
      const step = steps[i];
      emitProgress(win, {
        phase: meta.id,
        phaseLabel: meta.badge,
        title: step.title || meta.title,
        subtitle: step.subtitle || meta.subtitle,
        stepText: `${meta.name} · ${i + 1} / ${totalUnits}`,
        completedUnits: i,
        totalUnits,
        activeFraction: 0.45,
        counter: `${meta.name}: ${step.label}`,
        feed: {
          index: i + 1,
          label: step.label,
          preview: step.preview || step.label,
          system: true,
        },
      });
      await delay(90);

      if (testMode === "clean") {
        // Тестовый режим разработки: без обращения к реальной системе.
        continue;
      }
      if (testMode === "error") {
        if (i === 0) {
          rawFindings.push(
            infoFinding(
              `Тестовая программа: ${meta.name}`,
              `Тестовая находка · ${meta.name}`,
              `Симуляция совпадения для проверки сценария ERROR → «Подробнее» → возврат в меню (${meta.title}).`,
              "trace",
              90
            )
          );
        }
        continue;
      }

      const result = await step.run();
      if (record.cancelled) break;
      if (result && Array.isArray(result.findings)) rawFindings.push(...result.findings);
      if (result && result.summary) stepSummary = result.summary;
    }

    if (record.cancelled) return { ok: false, error: "Проверка остановлена." };

    const findings = testMode
      ? testMode === "error"
        ? combineFindings(rawFindings)
        : []
      : combineFindings(rawFindings);

    const stats = {
      ...(typeof tool.stats === "function" ? tool.stats() : {}),
      durationMs: Date.now() - startedAt,
    };
    const summary = testMode
      ? testMode === "error"
        ? "Тестовый режим: 1 совпадение"
        : "Тестовый режим: совпадений нет"
      : tool.doneSummary();

    record.findings = findings;
    record.findById = new Map(findings.map((f) => [f.id, f]));
    record.running = false;

    emitProgress(win, {
      phase: "done",
      phaseLabel: findings.length ? "ERROR" : "ГОТОВО",
      title: findings.length ? "Обнаружены совпадения" : `${meta.name} завершён`,
      subtitle: "",
      stepText: `${steps.length} / ${totalUnits}`,
      completedUnits: totalUnits,
      totalUnits,
      activeFraction: 0,
      percent: 100,
      counter: summary || meta.name,
      stats: { files: stats.files || 0, dirs: 0 },
      feed: null,
    });

    return {
      ok: true,
      programId: meta.id,
      programName: meta.name,
      title: meta.title,
      status: findings.length ? "error" : "success",
      findings,
      summary,
      stats,
    };
  } catch (error) {
    record.running = false;
    return { ok: false, error: String((error && error.message) || "Не удалось выполнить программу") };
  } finally {
    if (activeProgram !== record) {
      /* ничего */
    }
  }
}

async function openFinding(findingId) {
  if (!activeProgram || !activeProgram.findById) {
    return { ok: false, error: "Результаты программы недоступны" };
  }
  const finding = activeProgram.findById.get(String(findingId));
  if (!finding) return { ok: false, error: "Элемент не найден в результатах" };
  const action = finding.action || {};

  if (action.type === "info") {
    return { ok: true, type: "info", message: action.message || finding.path || "Подробности указаны в описании." };
  }
  if (action.type === "select-file" && typeof action.path === "string") {
    try {
      if (fileExists(action.path)) {
        shell.showItemInFolder(action.path);
        return { ok: true, type: "file" };
      }
      const parent = path.dirname(action.path);
      if (fileExists(parent)) {
        await shell.openPath(parent);
        return { ok: true, type: "folder" };
      }
    } catch (error) {
      return { ok: false, error: String((error && error.message) || error) };
    }
  }
  return { ok: false, error: "Элемент больше не существует на диске" };
}

function resetPrograms() {
  if (activeProgram) {
    activeProgram.cancelled = true;
    activeProgram = null;
  }
}

function listPrograms() {
  return PROGRAMS.map((p) => ({ ...p }));
}

module.exports = {
  listPrograms,
  runProgram,
  openFinding,
  resetPrograms,
};
