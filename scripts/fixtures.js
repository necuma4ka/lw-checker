/**
 * Генератор тестовых фикстур для проверки верификатора и сценариев интерфейса.
 * Все «подозрительные» файлы — пустышки с именами/размерами из сигнатур;
 * никаких реальных читов или исполняемого кода не создаётся.
 */
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
const zlib = require("node:zlib");
const { DatabaseSync } = require("node:sqlite");

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i++) crc = CRC_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function makeZip(filePath, entries, deflateNames = []) {
  const deflateSet = new Set(deflateNames.map((n) => String(n).toLowerCase()));
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const [name, dataRaw] of entries) {
    const nameBuf = Buffer.from(name, "utf8");
    const data = Buffer.isBuffer(dataRaw) ? dataRaw : Buffer.from(String(dataRaw), "utf8");
    const crc = crc32(data);
    const deflate = deflateSet.has(name.toLowerCase());
    const packed = deflate ? zlib.deflateRawSync(data) : data;
    const method = deflate ? 8 : 0;

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    localParts.push(local, nameBuf, packed);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(packed.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    centralParts.push(central, nameBuf);

    offset += 30 + nameBuf.length + packed.length;
  }

  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, Buffer.concat([...localParts, centralBuf, eocd]));
}

function writeFile(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content);
}

function makeSparse(filePath, size) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const fd = fs.openSync(filePath, "w");
  fs.ftruncateSync(fd, size);
  fs.closeSync(fd);
}

function makeSqlite(filePath, statements) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.rmSync(filePath, { force: true });
  const db = new DatabaseSync(filePath);
  for (const sql of statements) db.exec(sql);
  db.close();
}

function chromeCookiesDb(filePath, cookies) {
  const stmts = [
    "CREATE TABLE cookies (creation_utc INTEGER, host_key TEXT, top_frame_site_key TEXT, name TEXT, value TEXT, encrypted_value BLOB, path TEXT, expires_utc INTEGER, is_secure INTEGER, is_httponly INTEGER, last_access_utc INTEGER, has_expires INTEGER, is_persistent INTEGER, priority INTEGER, samesite INTEGER, source_scheme INTEGER, source_port INTEGER, last_update_utc INTEGER, source_type INTEGER, has_cross_site_ancestor INTEGER)",
  ];
  for (const [host, name] of cookies) {
    const safe = (v) => String(v).replace(/'/g, "''");
    stmts.push(
      `INSERT INTO cookies (creation_utc, host_key, name, value, encrypted_value, path, expires_utc, is_secure, is_httponly, last_access_utc, has_expires, is_persistent, priority, samesite, source_scheme, source_port, last_update_utc, source_type, has_cross_site_ancestor) VALUES (0, '${safe(host)}', '${safe(name)}', '', X'00', '/', 0, 0, 0, 0, 0, 0, 1, 0, 2, 443, 0, 0, 0)`
    );
  }
  makeSqlite(filePath, stmts);
}

function chromeLoginDb(filePath, logins) {
  const stmts = [
    "CREATE TABLE logins (origin_url TEXT, action_url TEXT, username_element TEXT, username_value TEXT, password_element TEXT, password_value BLOB, submit_element TEXT, signon_realm TEXT, date_created INTEGER, blacklisted_by_user INTEGER, scheme INTEGER, password_type INTEGER, times_used INTEGER, date_synced INTEGER, display_name TEXT, icon_url TEXT, federation_url TEXT, username_encrypted_value BLOB, password_encrypted_value BLOB)",
  ];
  for (const [origin, username] of logins) {
    const safe = (v) => String(v).replace(/'/g, "''");
    stmts.push(
      `INSERT INTO logins (origin_url, action_url, username_element, username_value, password_element, password_value, submit_element, signon_realm, date_created, blacklisted_by_user, scheme, password_type, times_used, date_synced, display_name, icon_url, federation_url, username_encrypted_value, password_encrypted_value) VALUES ('${safe(origin)}', '', 'username', '${safe(username)}', 'password', X'00', 'submit', '${safe(origin)}', 0, 0, 0, 0, 0, 0, '', '', '', X'00', X'00')`
    );
  }
  makeSqlite(filePath, stmts);
}

function firefoxCookiesDb(filePath, cookies) {
  const stmts = [
    "CREATE TABLE moz_cookies (id INTEGER PRIMARY KEY, originAttributes TEXT, name TEXT, value TEXT, host TEXT, path TEXT, expiry INTEGER, lastAccessed INTEGER, creationTime INTEGER, isSecure INTEGER, isHttpOnly INTEGER, inBrowserElement INTEGER, sameSite INTEGER, rawSameSite INTEGER, schemeMap INTEGER, isPartitionedAttributeSet INTEGER)",
  ];
  for (const [host, name] of cookies) {
    const safe = (v) => String(v).replace(/'/g, "''");
    stmts.push(
      `INSERT INTO moz_cookies (originAttributes, name, value, host, path, expiry, lastAccessed, creationTime, isSecure, isHttpOnly, inBrowserElement, sameSite, rawSameSite, schemeMap, isPartitionedAttributeSet) VALUES ('', '${safe(name)}', 'x', '${safe(host)}', '/', 0, 0, 0, 0, 0, 0, 0, 0, 0, 0)`
    );
  }
  makeSqlite(filePath, stmts);
}

function createFixture(mode = "findings") {
  const base = path.join(os.tmpdir(), `lw-fixture-${mode}-${crypto.randomBytes(4).toString("hex")}`);
  const root = path.join(base, "root");
  const local = path.join(base, "local");
  const roaming = path.join(base, "roaming");
  fs.mkdirSync(root, { recursive: true });
  fs.mkdirSync(local, { recursive: true });
  fs.mkdirSync(roaming, { recursive: true });

  if (mode === "clean") {
    writeFile(path.join(root, "Documents", "notes.txt"), "Обычные заметки пользователя. Ничего подозрительного.");
    writeFile(path.join(root, "Pictures", "screenshot.png"), Buffer.from("89504e470d0a1a0a", "hex"));
    writeFile(path.join(root, "Downloads", "minecraft-launcher-1.21.11.zip"), "legit archive placeholder");
    writeFile(path.join(root, "Projects", "hello", "README.md"), "# My project\nJava -jar example");
    writeFile(path.join(root, "jars", "harmless.jar"), "not a cheat");
    // Ассет-бандл с размером из блока 3 не должен считаться читом (не исполняемый/не конфиг).
    makeSparse(path.join(root, "Game", "Data", "blob.bundle"), 3711166);
    // Ловушки ложных срабатываний: обычные файлы серверных плагинов и конфигов.
    writeFile(path.join(root, "Server", "config", "airplane.yml"), "vehicles: true");
    writeFile(path.join(root, "Server", "plugins", "AuxAntiLeak", "config.yml"), "protection: true");
    writeFile(path.join(root, "Server", "plugins", "AresNear", "plugin.yml"), "name: AresNear");
    writeFile(path.join(root, "Server", "plugins", "AresNear-lm.jar"), "legit plugin placeholder");
    writeFile(path.join(root, "Server", "plugins", "ExecutableItems", "items", "eternity.yml"), "item: sword");
    writeFile(path.join(root, "Server", "logs", "Veter_YoU_Ezz.txt"), "log line");
    writeFile(path.join(root, "Server", "plugins", "ViaVersion", "config.yml"), "via: true");
    writeFile(path.join(root, "Server", "plugins", "ViaVersion-5.7.2.jar"), "legit plugin placeholder");
    writeFile(path.join(root, "Server", "plugins", "worldedit-bukkit-7.4.0.jar"), "legit plugin placeholder");
    writeFile(path.join(root, "Server", "plugins", "WorldEdit", "config.yml"), "worldedit: true");
    writeFile(path.join(root, "Server", "plugins", "Holograms", "nightmare.yml"), "hologram");
    writeFile(path.join(root, "scripts", "server-start.bat"), "@echo off\r\njava -jar server.jar\r\n");
    makeZip(
      path.join(root, "mods", "sodium.jar"),
      [
        ["fabric.mod.json", JSON.stringify({ schemaVersion: 1, id: "sodium", name: "Sodium" })],
        ["net/caffeinemc/mods/sodium/SodiumClientMod.class", "class"],
        ["pad.bin", crypto.randomBytes(5000)],
      ],
      ["fabric.mod.json"]
    );
    makeZip(
      path.join(root, "mods", "viaversion.jar"),
      [
        ["fabric.mod.json", JSON.stringify({ schemaVersion: 1, id: "viaversion", name: "ViaVersion" })],
        ["com/viaversion/viaversion/ViaVersion.class", "class"],
        ["pad.bin", crypto.randomBytes(5000)],
      ],
      ["fabric.mod.json"]
    );
    writeFile(path.join(local, "Temp", "JavaLauncher.log"), "[12:00:00] [main/INFO]: Launched Minecraft 1.21.11\n[12:00:01] [main/INFO]: Args: -javaagent:C:\\Users\\Player\\.minecraft\\authlib-injector.jar\n[12:00:02] [main/INFO]: Everything is fine\n");
    fs.mkdirSync(path.join(local, "uTorrent", "configs"), { recursive: true });
    writeFile(path.join(local, "uTorrent", "configs", "settings.dat"), "ordinary settings file");
    // Посещение systemdlc.com без авторизации: только аналитические cookie и гео-данные.
    chromeCookiesDb(path.join(local, "Google", "Chrome", "User Data", "Default", "Network", "Cookies"), [
      [".systemdlc.com", "_ga"],
      [".systemdlc.com", "_gid"],
      ["systemdlc.com", "geo_country"],
    ]);
    return { mode, base, root, local, roaming };
  }

  // --- Файловая область ---
  writeFile(path.join(root, "cheats", "Celestial.jar"), "dummy");
  writeFile(path.join(root, "cheats", "aimbot.txt"), "dummy");
  writeFile(path.join(root, "cheats", "free.jar"), "dummy");
  writeFile(path.join(root, "cheats", "freeclient.jar"), "harmless");
  writeFile(path.join(root, "cheats", "MyCelestialClient.jar"), "dummy");
  writeFile(path.join(root, "cheats", "tools", "note.txt"), "nothing");
  writeFile(path.join(root, "cheats", "1.21.11", "config.json"), "{}");
  writeFile(path.join(root, "cheats", "1.21.5", "config.json"), "{}");
  writeFile(path.join(root, "cheats", "26.4", "notes.txt"), "dummy");

  writeFile(path.join(root, "launcher", ".minecraft", "versions", "26.1", "26.1.jar"), "version jar");
  writeFile(path.join(root, "launcher", ".minecraft", "mods", "Wurst.jar"), "dummy");
  writeFile(path.join(root, "launcher", ".minecraft", "mods", "OptiFine_1.21.11.jar"), "legit-looking mod");

  makeSparse(path.join(root, "sizes", "exact-any.bin"), 9951744);
  makeSparse(path.join(root, "sizes", "exact2.bin"), 147329);
  makeSparse(path.join(root, "sizes", "not-exact.bin"), 147328);

  makeSparse(path.join(root, "jars", "block4-2263.jar"), 2263);
  makeSparse(path.join(root, "jars", "block4-skip-2263.txt"), 2263);

  const content30720 =
    "prefix net/minecraft/client/entity/player/clientplayerentity / net/minecraft/util/math/axisalignedbb suffix";
  const buf30720 = Buffer.alloc(30720, 0x20);
  buf30720.write(content30720, 0, "utf8");
  writeFile(path.join(root, "content", "exact30720.dat"), buf30720);
  writeFile(path.join(root, "content", "other30720.dat"), Buffer.alloc(30720, 0x78));

  makeZip(path.join(root, "jars", "modinfo.jar"), [
    ["l.png", "png"],
    ["mcmod.info", "info"],
    ["padding.bin", Buffer.alloc(24000, 0x41)],
  ]);
  makeZip(path.join(root, "jars", "classes-cheat.jar"), [
    ["l.png", "png"],
    ["net/java/s.class", "class"],
    ["padding.bin", Buffer.alloc(24000, 0x42)],
  ]);
  makeZip(path.join(root, "jars", "only-lpng.jar"), [
    ["l.png", "png"],
    ["padding.bin", Buffer.alloc(24000, 0x43)],
  ]);

  makeSparse(path.join(root, "bin", "dummy-tool.exe"), 15 * 1024 * 1024);
  writeFile(path.join(root, "bin", "small.exe"), Buffer.alloc(2048, 1));

  writeFile(path.join(root, "scripts", "run.bat"), "@echo off\r\njava -jar server.jar\r\n");
  writeFile(path.join(root, "scripts", "readme.txt"), "Use java -jar to start");
  writeFile(path.join(root, "scripts", "clean.txt"), "nothing here");
  writeFile(path.join(root, "scripts", "ignore.md"), "java -jar");
  writeFile(path.join(root, "scripts", "cheat-start.bat"), "@echo off\r\njava -jar celestial.jar\r\n");

  makeSparse(path.join(root, "jars", "big-16mb.jar"), 16 * 1024 * 1024);

  // Подтверждённые читы с дополнительными размерными сигнатурами (1:1).
  makeSparse(path.join(root, "cheats", "Celestial-2263.jar"), 2263);
  makeSparse(path.join(root, "cheats", "CelestialTool.exe"), 15 * 1024 * 1024);
  makeSparse(path.join(root, "cheats", "CelestialBig.jar"), 16 * 1024 * 1024);

  // Реальные чит-клиенты, определяемые по метаданным Fabric и путям классов.
  const fabricMod = (id, name) =>
    JSON.stringify({
      schemaVersion: 1,
      id,
      version: "1.0.0",
      name,
      entrypoints: { main: [`${id.replace(/-/g, "")}.Main`] },
    });
  const randomPad = () => crypto.randomBytes(5000);

  makeZip(
    path.join(root, "mods", "meteor-pack.jar"),
    [
      ["fabric.mod.json", fabricMod("meteor-client", "Meteor Client")],
      ["meteordevelopment/meteorclient/MeteorClient.class", "class"],
      ["assets/meteor/pad.bin", randomPad()],
    ],
    ["fabric.mod.json"]
  );
  makeZip(
    path.join(root, "mods", "renamed-mod.jar"),
    [
      ["fabric.mod.json", fabricMod("wurst", "Wurst Client")],
      ["com/example/RenamedMod.class", "class"],
      ["pad.bin", randomPad()],
    ],
    ["fabric.mod.json"]
  );
  makeZip(path.join(root, "mods", "earth.jar"), [
    ["me/earth/earthhack/impl/Earthhack.class", "class"],
    ["pad.bin", randomPad()],
  ]);
  // Легальные моды не должны давать ложных срабатываний.
  makeZip(
    path.join(root, "mods", "sodium.jar"),
    [
      ["fabric.mod.json", fabricMod("sodium", "Sodium")],
      ["net/caffeinemc/mods/sodium/SodiumClientMod.class", "class"],
      ["pad.bin", randomPad()],
    ],
    ["fabric.mod.json"]
  );
  makeZip(
    path.join(root, "mods", "viaversion.jar"),
    [
      ["fabric.mod.json", fabricMod("viaversion", "ViaVersion")],
      ["com/viaversion/viaversion/ViaVersion.class", "class"],
      ["pad.bin", randomPad()],
    ],
    ["fabric.mod.json"]
  );

  // --- JavaLauncher.log ---
  writeFile(
    path.join(local, "Temp", "JavaLauncher.log"),
    [
      "[12:00:00] [main/INFO]: Launching Minecraft 1.21.11",
      "[12:00:01] [main/INFO]: Classpath: C:\\Users\\Player\\AppData\\Roaming\\.minecraft\\versions\\1.21.11\\1.21.11.jar",
      "[12:00:02] [main/WARN]: Found agent: C:\\Users\\Player\\Downloads\\celestial-agent.jar",
      "[12:00:03] [main/INFO]: Args: -javaagent:C:\\Users\\Player\\Downloads\\celestial-agent.jar",
      "[12:00:04] [main/INFO]: Args: -javaagent:C:\\Users\\Player\\.minecraft\\authlib-injector.jar",
      "[12:00:05] [main/INFO]: Done (2.145s)!",
    ].join("\n")
  );

  // --- uTorrent configs ---
  writeFile(
    path.join(local, "uTorrent", "configs", "settings.dat"),
    "bencoded\x00\x01 C:\\Users\\Player\\Downloads\\LiquidBounce.jar\x00 https://systemdlc.com/login"
  );
  writeFile(path.join(local, "uTorrent", "configs", "evil.exe"), Buffer.alloc(128, 0x4d));
  writeFile(path.join(local, "uTorrent", "configs", "normal.txt"), "nothing suspicious");

  // --- Браузеры ---
  const chromeProfile = path.join(local, "Google", "Chrome", "User Data", "Default");
  chromeCookiesDb(path.join(chromeProfile, "Network", "Cookies"), [
    [".systemdlc.com", "systemdlc_session"],
    [".systemdlc.com", "_ga"],
    ["systemdlc.com", "geo_country"],
  ]);
  chromeLoginDb(path.join(chromeProfile, "Login Data"), [["https://systemdlc.com/login", "Player123"]]);
  writeFile(
    path.join(chromeProfile, "Local Storage", "leveldb", "000003.log"),
    Buffer.concat([
      Buffer.from("_https://systemdlc.com\u0000\u0001", "latin1"),
      Buffer.from("access_token", "utf8"),
      Buffer.from("dummy-token-value", "utf8"),
    ])
  );

  // Edge: только аналитика и гео-данные — авторизации нет.
  chromeCookiesDb(path.join(local, "Microsoft", "Edge", "User Data", "Default", "Network", "Cookies"), [
    [".systemdlc.com", "_ga"],
    ["systemdlc.com", "geo_country"],
  ]);

  // Opera GX (Roaming): только сессионная cookie.
  chromeCookiesDb(path.join(roaming, "Opera Software", "Opera GX Stable", "Network", "Cookies"), [
    ["systemdlc.com", "PHPSESSID"],
  ]);

  // Firefox (Roaming): cookie авторизации + сохранённый логин.
  const ffProfile = path.join(roaming, "Mozilla", "Firefox", "Profiles", "test.default");
  firefoxCookiesDb(path.join(ffProfile, "cookies.sqlite"), [[".systemdlc.com", "auth_token"]]);
  writeFile(
    path.join(ffProfile, "logins.json"),
    JSON.stringify({
      nextId: 1,
      logins: [
        {
          id: 1,
          hostname: "https://systemdlc.com",
          formSubmitURL: "https://systemdlc.com/login",
          usernameField: "email",
          passwordField: "password",
          encryptedUsername: "ENCRYPTED",
          encryptedPassword: "ENCRYPTED",
        },
      ],
    })
  );

  return { mode, base, root, local, roaming };
}

function removeFixture(fixture) {
  if (!fixture || !fixture.base) return;
  try {
    fs.rmSync(fixture.base, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
  } catch {
    /* ignore */
  }
}

module.exports = { createFixture, removeFixture };
