"use strict";

/**
 * Сигнатуры проверки LW Checker.
 *
 * Тексты блоков 1–11 передаются верификатору последовательно, как и задумано
 * в сценарии проверки. Вместо устаревшей версии 1.16.5 в блоке имён используется
 * умный поиск версий начиная с 1.21.11 (1.21.11+, 1.22+, 26.1, 26.2, 26.3, 26.4 и т. д.).
 */

const NAME_BLOCK_1 = [
  ".akr", ".celka", ".sraka", ".wex", "1.16.5", "aboba", "aimbot", "airplace", "airplane",
  "akr", "akrien", "antileak", "anvi", "arbuz", "ArchWare", "aristois", "armor_hotswap",
  "armorhotswap", "aura", "autobuy", "autofish", "autotool", "avalone", "Baritone",
  "basefinder", "BebraWare", "bedrock_breaker_mode", "blackberry", "bleach", "BleachHack",
  "blazehack", "bloodymyst", "BoberWare", "breaker", "bushroot", "bypass", "cabaletta",
  "caballeta", "calestial", "Celestial", "celestialrecode", "celka", "cetramoon", "cheat",
  "cheatengine", "chest", "ChestStealer", "CleanCut", "clientcommands", "clowdy",
  "Control-Tweaks", "Cortex", "CortexClient", "CutThrough", "dauntiblyat.dll", "DeadCode",
  "delta", "deltaloader", "Destroy", "develor", "DiamondGen", "DiamondSim", "Doomsday",
  "double_hotbar", "dreampool", "duper", "easyanticheat", "easyfrags", "EdItMe.dll", "editme",
  "elytra", "elytra_swap", "elytrahack", "elysium", "entity_outliner", "eternity", "Excellent",
  "exloader", "expa", "Expensive", "extazyy", "extra", "external", "ezz", "fabritone", "Feather",
  "FLauncher", "flauncher", "Fluger", "Flux", "ForgeHax", "free", "FreeCam", "FreeLook", "future",
  "fuzeclient", "GishCode", "GoProne", "gothaj", "GUMBALLOFFMODE", "GumbaloffClient", "hack",
  "hitbox", "Horizen", "hotbar", "huzuni", "Impact", "Inertia", "inventory_walk",
  "InventoryProfilesNext", "InventoryTotem", "invmove", "itemscroller", "jessica", "Jigsaw",
  "kamiblue", "kazah", "keaz", "killaura", "kion", "Konas", "LegacyLauncher", "legion",
  "librarian_trade_finder", "LiquidBounce", "LiquidLauncher", "locater", "locatРѕr", "Matix",
  "mc100.dll", "Meteor", "MHUB", "Minced", "miner", "MobHealthBar", "mob_hitbox", "moonhack",
  "moving", "neat", "neoware", "NeverHook", "newlauncher", "nextgen", "NightMare", "nightware",
  "niobiom", "nodus", "Norules", "norule", "noslow", "nova", "nullhack", "nur", "Nurik",
  "Nursultan", "oxygen", "pivo", "player_highlighter", "PlayerHealthIndicators", "plusinv",
  "ponos", "Pyro", "R3D", "rasty", "recode", "rename_me_please", "rename_me_please.dll",
  "ReplayMod", "Ricardo", "Rich", "richclient", "RichPremium", "rockstar", "RusherHack",
  "salhack", "sapwhire", "savesearcher", "Schematica", "scritps", "sevenmyst", "shit", "Sight",
  "Sigma", "silentclient", "skillclient", "skytime", "smart_moving", "sonar", "stardust",
  "stealer", "SwingThroughGrass", "takker", "thunderhack", "Toffi", "topka", "topkaautobuy",
  "topkamods", "topkautobuy", "tools", "troxill", "Tweakeroo", "USBOblivion.exe", "Vape",
  "vec.dll", "velocity", "ventos", "venus", "viaforge", "viafriend", "viamcp", "ViaVersion",
  "violetta", "VoxelMap", "Walk", "wao", "wex", "WEXSIDE", "wild", "wildclient", "winstore",
  "WintWare", "wise", "wisefolder", "wisend", "WorldEdit", "Wurst", "X-Ray", "Zamorozka",
  "Zenith", "ZenWare", "zeta",
];

const NAME_BLOCK_2 = [
  "impact", "wurst", "bleachhack", "aristois", "huzuni", "skillclient", "inertia", "ares",
  "sigma", "meteor", "liquidbounce", "nurik", "nursultan", "celestial", "calestial", "celka",
  "expensive", "neverhook", "excellent", "wexside", "wildclient", "minced", "deadcode", "akrien",
  "jigsaw", "future", "jessica", "dreampool", "norules", "konas", "richclient", "rusherhack",
  "thunderhack", "moonhack", "doomsday", "nightware", "ricardo", "extazyy", "troxill", "antileak",
  "arbuz", ".akr", ".wex", "dauntiblyat", "rename_me_please", "editme", "takker", "fuzeclient",
  "wisefolder", "flauncher", "vec.dll", "usboblivion.exe", "feather", "delta", "venus", "baritone",
  "spambot", "cleancut", "spam_bot", "inventory_walk", "player_highlighter", "aimbot", "freecam",
  "bedrock_breaker_mode", "viaversion", "double_hotbar", "elytra_swap", "armor_hotswap",
  "smart_moving", "chest", "savesearcher", "topkautobuy", "topkaautobuy", "tweakeroo", "mob_hitbox",
  "librarian_trade_finder", "sacurachorusfind", "autoattack", "entity_outliner", "invmove",
  "viabackwards", "viarewind", "viafabric", "viaforge", "viaproxy", "vialoader", "viamcp", "hitbox",
  "elytrahack", "diamondsim", "forgehax", "clientcommands", "control-tweaks", "swingthroughgrass",
  "cutthrough", "haruka", "newlauncher", "blade", "hachclient", "inertia", "fluger", "exloader",
  "catlean",
];

/** Блок 3: точные размеры файлов в байтах. */
const SIZE_EXACT_ALL = [
  9951744, 24536064, 15438336, 6229504, 6573056, 7187456, 7969792, 1562249, 1672329, 1677449,
  1680521, 147329, 138351, 202720, 7788032, 22885, 23810, 138351, 147329, 7988736, 3711166,
  3697285, 3712014, 5641728, 4413440, 114974, 111866, 274865, 1820884, 5007380, 6944256, 5934592,
  2545664, 2108662, 1961742, 3684385, 5143837, 4413440, 116689, 1968128, 8011776, 1883602, 5918208,
  1897269, 31445308, 24390144, 25158656, 2023236, 16836288, 88065933, 197933122, 2258533, 2305645,
  2372788, 18764384, 9400174, 2363704, 15445581, 2373676, 138351, 7788032, 22885, 23810, 7988736,
  3711166, 3697285, 3712014, 5641728, 4413440, 111866, 1820884, 5007380, 6944256, 5934592, 2545664,
  2108662, 1961742, 3684385, 5143837, 1968128, 8011776, 1883602, 6533121, 16629226, 28107997,
  8249687, 5524900, 140200, 132133, 110439, 6244043, 6867367, 43883, 514855, 479296, 9530356,
  355527744, 1819289, 1897269, 16855568, 16964112, 2023236, 5918208, 31445308, 24390144, 10657176,
  460288, 19521024, 15076480, 7204864, 1613824, 1499136, 1488896, 9332326, 9400174, 10071288,
  9400174, 10071288,
];

/** Блок 4: точные размеры JAR-файлов в байтах (*.jar). */
const SIZE_EXACT_JAR = [
  2263, 5266, 6515, 6770, 6778, 7016, 7218, 7803, 7891, 9327, 10283, 10605, 10958, 11554, 16541,
  17308, 17339, 18180, 18527, 18587, 18734, 19266, 20578, 20583, 20639, 20883, 21161, 21234,
  21664, 22036, 22861, 26247, 27546, 27809, 28084, 28439, 29304, 29567, 30279, 31549, 31607,
  34449, 34669, 35971, 35993, 38149, 39017, 39321, 40142, 42782, 47159, 48242, 50828, 51212,
  52426, 54088, 59381, 62782, 65316, 65486, 65765, 66659, 67491, 68794, 69757, 72334, 74105,
  80751, 88896, 95530, 98811, 100523, 100799, 101297, 101571, 101703, 102297, 102733, 103761,
  104954, 105623, 105672, 112386, 120640, 138417, 143006, 143597, 143600, 147329, 147873, 151762,
  153937, 156722, 156779, 166677, 169718, 173698, 183634, 183651, 192156, 202720, 257482, 263070,
  267746, 274865, 300286, 334588, 343169, 350629, 409616, 410358, 517248, 519731, 532826, 539151,
  556494, 597406, 636621, 640838, 878781, 925493, 1077149, 1165063, 1181556, 1444714, 1471429,
  1569093, 1822841, 3113569, 3425801, 3541075, 3541138, 3642292, 3684385, 4642998, 5630483,
  7052171, 7059952, 22258750, 25704986, 26179274, 26691896,
];

/**
 * Дополнительные высокоточные сигнатуры чит-клиентов, собранные из открытых
 * источников (репозитории Wurst7, Meteor Client, LiquidBounce, ThunderHack,
 * Aoba, BleachHack, 3arthh4ck, каталоги mc-cheats.com, minecrafthackedclients.com,
 * ZygoteCode/Minecraft-Lists, AGENTISNUM1/1.16-1.21-client-archive и др.).
 * Это только имена/идентификаторы, без какого-либо кода читов.
 */
const EXTRA_CHEAT_NAMES = [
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

/** Имена из списков, которые на деле являются легальными модами/плагинами/лаунчерами. */
const ALLOW_TOKENS = [
  "viaversion", "viabackwards", "viarewind", "viafabric", "viaforge", "viaproxy", "vialoader",
  "viamcp", "viafriend", "worldedit", "replaymod", "schematica", "tweakeroo", "voxelmap",
  "invmove", "itemscroller", "inventoryprofilesnext", "inventorytotem", "librarian_trade_finder",
  "feather", "easyanticheat", "mobhealthbar", "playerhealthindicators", "legacylauncher",
  "clientcommands", "savesearcher", "elytra",
];

/** Mod ID из fabric.mod.json / mods.toml / mcmod.info, однозначно указывающие на чит-клиент. */
const KNOWN_CHEAT_MOD_IDS = [
  "meteor-client", "wurst", "liquidbounce", "thunderhack", "aoba", "bleachhack",
  "earthhack-fabric", "baritone", "impact", "aristois", "sigma", "wolfram",
];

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

/** Домены, связанные с читами/авторизацией, для сетевой проверки Ocean. */
const SUSPICIOUS_DOMAINS = [
  "systemdlc.com",
  "liquidbounce.net",
  "meteorclient.com",
  "wurstclient.net",
  "rusherhack.org",
  "futureclient.net",
  "aristois.net",
  "impactclient.net",
  "doomsdayclient.com",
  "catlean.fun",
  "boze.dev",
  "prestigeclient.vip",
  "intent.store",
  "mcclients.com",
];

const CONTENT_30720 =
  "size:30720 utf8content:net/minecraft/client/entity/player/clientplayerentity|net/minecraft/util/math/axisalignedbb";

const TARGET_URL = "https://systemdlc.com/";

/**
 * Последовательность «ввода» в верификатор:
 * 11 блоков сигнатур + 3 системные проверки.
 */
const SCAN_STEPS = [
  {
    id: "names-1",
    kind: "names",
    group: "signature",
    label: "Сигнатуры имён · часть 1",
    input: NAME_BLOCK_1.join(" | "),
  },
  {
    id: "names-2",
    kind: "names",
    group: "signature",
    label: "Сигнатуры имён · часть 2",
    input: NAME_BLOCK_2.join(" | "),
  },
  {
    id: "sizes-all",
    kind: "sizes",
    group: "signature",
    label: "Точные размеры файлов",
    input: SIZE_EXACT_ALL.map((n) => `size:${n}`).join("|"),
  },
  {
    id: "sizes-jar",
    kind: "sizes",
    group: "signature",
    label: "Точные размеры JAR",
    input: `${SIZE_EXACT_JAR.map((n) => `size:${n}`).join("|")} *.jar`,
  },
  {
    id: "content-30720-a",
    kind: "content-30720",
    group: "signature",
    label: "Содержимое 30 КБ · часть 1",
    input: CONTENT_30720,
  },
  {
    id: "content-30720-b",
    kind: "content-30720",
    group: "signature",
    label: "Содержимое 30 КБ · часть 2",
    input: CONTENT_30720,
  },
  {
    id: "jar-lpng-mcmod",
    kind: "jar-lpng-mcmod",
    group: "signature",
    label: "JAR: l.png + mcmod.info",
    input: 'ext:jar size:21kb-10mb content:"l.png" content:"mcmod.info"',
  },
  {
    id: "jar-lpng-classes",
    kind: "jar-lpng-classes",
    group: "signature",
    label: "JAR: l.png + net/java",
    input:
      'ext:jar size:21kb-10mb content:"l.png" utf8content:net/java/s.class | utf8content:net/java/f.class',
  },
  {
    id: "jar-intel",
    kind: "jar-intel",
    group: "internal",
    label: "Аудит JAR: метаданные и пакеты классов",
    input: "fabric.mod.json | mods.toml | mcmod.info | plugin.yml | package path",
  },
  {
    id: "exe-range",
    kind: "exe-range",
    group: "signature",
    label: "EXE 12–25 МБ",
    input: ".exe size:12mb-25mb",
  },
  {
    id: "scripts-java-jar",
    kind: "script-java-jar",
    group: "signature",
    label: "Скрипты java -jar",
    input: 'ext:txt;cmd;bat content:"java -jar"',
  },
  {
    id: "jar-range",
    kind: "jar-range",
    group: "signature",
    label: "JAR 15–19 МБ",
    input: "ext:jar size:15mb..19mb",
  },
  {
    id: "java-launcher-log",
    kind: "java-log",
    group: "system",
    label: "Проверка JavaLauncher.log",
    input: "%LOCALAPPDATA%\\Temp\\JavaLauncher.log",
  },
  {
    id: "utorrent-configs",
    kind: "utorrent",
    group: "system",
    label: "Проверка uTorrent configs",
    input: "%LOCALAPPDATA%\\uTorrent\\configs",
  },
  {
    id: "browsers",
    kind: "browsers",
    group: "system",
    label: "Проверка браузеров",
    input: "Профили браузеров · сессии и сохранённые аккаунты",
  },
];

const SIGNATURE_STEPS = SCAN_STEPS.filter((s) => s.group === "signature");
const SYSTEM_STEPS = SCAN_STEPS.filter((s) => s.group === "system");

module.exports = {
  NAME_BLOCK_1,
  NAME_BLOCK_2,
  EXTRA_CHEAT_NAMES,
  ALLOW_TOKENS,
  KNOWN_CHEAT_MOD_IDS,
  KNOWN_CHEAT_PACKAGES,
  SUSPICIOUS_DOMAINS,
  SIZE_EXACT_ALL,
  SIZE_EXACT_JAR,
  CONTENT_30720,
  TARGET_URL,
  SCAN_STEPS,
  SIGNATURE_STEPS,
  SYSTEM_STEPS,
  TOTAL_UNITS: 1 + SCAN_STEPS.length,
};
