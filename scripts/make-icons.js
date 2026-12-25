/**
 * Генератор пиксельных иконок и иконки приложения в стиле Края (The End).
 * Запуск: npm run icons
 *
 * 1. Рисует 16×16 пиксель-арт спрайты (Око Края, эндермен, кристалл Края и др.)
 *    в src/assets/img/icons/*.svg.
 * 2. Собирает логотип src/assets/img/logo.svg (и его копию icon.svg).
 * 3. Растеризует логотип в src/assets/icon.png (512×512) и src/assets/icon.ico
 *    (16, 24, 32, 48, 64, 128, 256 px) через sharp.
 *
 * Флаг --preview дополнительно сохраняет контактный лист в %TEMP%/lw-icons-preview.png.
 */
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");

const ROOT = path.resolve(__dirname, "..");
const ICONS_DIR = path.join(ROOT, "src", "assets", "img", "icons");
const IMG_DIR = path.join(ROOT, "src", "assets", "img");
const ASSETS_DIR = path.join(ROOT, "src", "assets");

// Палитра Края: глубокая фиолетовая ночь + сияние портала, бирюза эндер-жемчуга
// и бледный жёлтый камень Края.
const PALETTE = {
  k: "#0b0616", // контур, бездна
  b: "#191031", // обсидиан тёмный
  B: "#2f1f57", // обсидиан светлый
  d: "#2a1b4d", // тёмный фиолетовый
  p: "#5b34c4", // фиолетовый глубокий
  P: "#8b5cf6", // фиолетовый светлый
  L: "#c4a7ff", // лаванда
  l: "#f1e8ff", // светло-лавандовый
  m: "#c026d3", // пурпурный
  M: "#f0abfc", // розовая орхидея
  f: "#ec4899", // горячий розовый
  r: "#fb7185", // коралл
  R: "#e11d48", // алый
  t: "#0c4f52", // глубокий бирюзовый
  T: "#0d9488", // бирюзовый
  e: "#2dd4bf", // эндер-бирюза
  G: "#34d399", // изумруд
  g: "#86efac", // светло-зелёный
  y: "#a89660", // камень Края (тень)
  Y: "#d9cf9a", // камень Края
  n: "#f2e9b8", // камень Края (свет)
  o: "#7d6f46", // камень Края (глубокая тень)
  w: "#ffffff",
  s: "#7c7fa8", // серо-фиолетовый
  S: "#b9bce0", // светлый серо-фиолетовый
  c: "#22d3ee", // циан
};

// ---------------------------------------------------------------------------
// Пиксель-арт 16×16
// ---------------------------------------------------------------------------

const SPRITES = {
  // Око Края (Eye of Ender)
  "eye-ender": [
    "......kkkk......",
    "....kkTTTTkk....",
    "...kTTGGGGTTk...",
    "..kTTGGGGGGTTk..",
    ".kTGwwggggGGTTk.",
    "kTTGwggggggGGTTk",
    "kTGGggekkegggGTk",
    "kTGGggekkegggGTk",
    "kTGGggekkegggGTk",
    "kTGGGgekkegGGGTk",
    "kTTGGggggggGGTTk",
    ".kTTGGggggGGTTk.",
    ".kTGGggggggGGtk.",
    "..kTGGggggGGTk..",
    "...kTGGGGGGTk...",
    ".....kkTTkk.....",
  ],

  // Эндер-жемчуг (Ender Pearl)
  "ender-pearl": [
    "......kkkk......",
    "....kkttttkk....",
    "...kttTTTTttk...",
    "..ktTTeeeeTTtk..",
    ".ktTeewwleeeTtk.",
    "ktTeewwllleeeTtk",
    "ktTeGlllleeeeTtk",
    "ktTeeGglleeeeeTk",
    "ktTeeeGglleeeeTk",
    "ktTeeeeGglleeeTk",
    "kTTeeeeGglleeTTk",
    ".kTTeeeeeeeeTTk.",
    ".kTteeeeeeeeTtk.",
    "..kTTeeeeeeTTk..",
    "...kTTeeeeTTk...",
    ".....kkTTkk.....",
  ],

  // Эндермен (голова с сияющими глазами)
  enderman: [
    "................",
    "...kkkkkkkkkk...",
    "..kbbbbbbbbbbk..",
    "..kbBbbbbbbBbk..",
    "..kbbbbbbbbbbk..",
    "..kbbbbbbbbbbk..",
    "..kbmMmbbmMmbk..",
    "..kbmwmbbmwmbk..",
    "..kbbbbbbbbbbk..",
    "..kbbBbbbbbBbk..",
    "..kbbbbbbBbbbk..",
    "..kbbbbbbbbbbk..",
    "...kkkkkkkkkk...",
    "................",
    "................",
    "................",
  ],

  // Кристалл Края (End Crystal)
  "end-crystal": [
    "................",
    ".LL....MM....LL.",
    ".LL...MwwM...LL.",
    ".....MfwwfM.....",
    "....MffwwffM....",
    "...MffMwwMffM...",
    "..MffMMwwMMffM..",
    ".MfffMwwwwMfffM.",
    ".MfffMwwwwMfffM.",
    "..MffMMwwMMffM..",
    "...MffMwwMffM...",
    "....MffwwffM....",
    ".....MfwwfM.....",
    ".LL...MwwM...LL.",
    ".LL....MM....LL.",
    "................",
  ],

  // Кристалл Края в тревоге (для экрана ERROR)
  "crystal-alert": [
    "................",
    ".MM....ff....MM.",
    ".MM...fwwf...MM.",
    ".....frwwrf.....",
    "....frrwwrrf....",
    "...frrMwwMrrf...",
    "..frrMMwwMMrrf..",
    ".frrrMwwwwMrrrf.",
    ".frrrMwwwwMrrrf.",
    "..frrMMwwMMrrf..",
    "...frrMwwMrrf...",
    "....frrwwrrf....",
    ".....frwwrf.....",
    ".MM...fwwf...MM.",
    ".MM....ff....MM.",
    "................",
  ],

  // Блок портала Края с Оком (для «Дополнительных программ»)
  "portal-frame": [
    "................",
    ".kkkkkkkkkkkkkk.",
    ".kYnnYYYooYYyYk.",
    ".kYkkkkkkkkkkYk.",
    ".kYkttttttttkYk.",
    ".kYktGggggGtkYk.",
    ".kYktggkkggtkYk.",
    ".kYktggkkggtkYk.",
    ".kYktggkkggtkYk.",
    ".kYktggkkggtkYk.",
    ".kYktGggggGtkYk.",
    ".kYkttttttttkYk.",
    ".kYkkkkkkkkkkYk.",
    ".kYYooYYYnnYYyk.",
    ".kkkkkkkkkkkkkk.",
    "................",
  ],

  // Шалкер (ящик-архив)
  shulker: [
    "................",
    "...kkkkkkkkkk...",
    "..kPPPPPPPPPPk..",
    "..kPLPPPPPmPPk..",
    "..kPmPPPPPPmPk..",
    "..kkkkkkkkkkkk..",
    "..kMmmMMMMmmMk..",
    "..kpPPPPPPPPpk..",
    "..kpPPPeePPPpk..",
    "..kpPPPeePPPpk..",
    "..kppPPPPPPppk..",
    "..kppppppppppk..",
    "..kpppdddddppk..",
    "...kkkkkkkkkk...",
    "................",
    "................",
  ],

  // Яйцо дракона
  "dragon-egg": [
    "......kkkk......",
    ".....kddddk.....",
    "....kdBBdddk....",
    "...kdBddmdddk...",
    "..kddBddddmddk..",
    ".kdddBddmdddddk.",
    ".kdddBBddddmddk.",
    "kddddBddmddddddk",
    "kddmddddBddddmdk",
    "kddddmddddmddddk",
    ".kddddmddddmddk.",
    ".kddmddddddbddk.",
    "..kddddmddbbdk..",
    "...kdddddbddk...",
    "....kddbbbdk....",
    ".....kkkkkk.....",
  ],

  // Хорус (цветок/росток)
  chorus: [
    "................",
    "....kkkkkkkk....",
    "...kMMMMMMMMk...",
    "..kMMmmmmmmMMk..",
    "..kMmMPllPMmMk..",
    "..kMmMPlwPMmMk..",
    "..kMmMPllPMmMk..",
    "..kMmmmMMmmmMk..",
    "...kMmmmmmmMk...",
    ".......pp.......",
    "......pPPp......",
    "...GG..PP..GG...",
    "....Gg.PP.gG....",
    ".......pp.......",
    "......pPPp......",
    ".......pp.......",
  ],

  // Стержень Края (End Rod)
  "end-rod": [
    "......kkkk......",
    ".....kPPPPk.....",
    "....kPMMMMPk....",
    "....kPmMMmPk....",
    ".....klwwlk.....",
    ".....klwwlk.....",
    ".....klwwlk.....",
    ".....klwwlk.....",
    ".....klwwlk.....",
    ".....klwwlk.....",
    ".....klwwlk.....",
    "....kPmMMmPk....",
    "....kPMMMMPk....",
    ".....kPPPPk.....",
    "......kkkk......",
    "................",
  ],

  // Элитры
  elytra: [
    "................",
    ".....kk..kk.....",
    "....kSSkkSSk....",
    "...kSssBBssSk...",
    "..kSsssBBsssSk..",
    ".kSssssBBssssSk.",
    ".kssssssBBsssssk",
    "..kBsssBBsssBk..",
    "..kBsssBBsssBk..",
    "...kBssBBssBk...",
    "....kBsBBsBk....",
    ".....kkBBkk.....",
    "......kBBk......",
    ".......kk.......",
    "................",
    "................",
  ],

  // Компас восстановления (поиск, история, таймер)
  compass: [
    "......kPPk......",
    ".....kPkkPk.....",
    ".....kPPPPk.....",
    "....kPPLLPPk....",
    "...kPPLLLLPPk...",
    "..kPPBBBBBBPPk..",
    ".kPBddddddddBPk.",
    "kPBddddMMddddBPk",
    "kPBdddMMMMdddBPk",
    "kPBddmmllmmddBPk",
    "kPBddddmmmmddBPk",
    "kPBddddddmmddBPk",
    "kPBddddddddddBPk",
    ".kPBBBBBBBBBBPk.",
    "..kPPPBBBBPPPk..",
    "...kkPPPPPPkk...",
  ],

  // Дыхание дракона (бутылочка)
  "dragon-breath": [
    "......kkkk......",
    ".....kpPPpk.....",
    ".....kSllSk.....",
    ".....kSllSk.....",
    "....kSSllSSk....",
    "...kSSlMMlSSk...",
    "..kSlMMMMMMlSk..",
    ".kSlMmMMMMmMlSk.",
    "kSlMmMMwwMMmMlSk",
    "kSlmMMMwwMMmMlSk",
    "kSlmMMMwwMMmMlSk",
    "kSlfmMMMMMMmflSk",
    ".kSlfmmmmmmflSk.",
    "..kkSlfffflSkk..",
    "...kkSSSSSSkk...",
    "....kkkkkkkk....",
  ],

  // Обсидиан
  obsidian: [
    "................",
    ".kkkkkkkkkkkkkk.",
    ".kBBBBBBBBBBBBk.",
    ".kBbbbbbpbbbbbk.",
    ".kbbpbbbbbbBbbk.",
    ".kbbbbBbbbbbpBk.",
    ".kbBbbbbpbbbbbk.",
    ".kbbbbbbbbbBbbk.",
    ".kbbpbbbBbbbbbk.",
    ".kbbbbbbbbbpbbk.",
    ".kbBbbpbbbbBbbk.",
    ".kbbbbbbbBbbbbk.",
    ".kbbpbbbbbbbpBk.",
    ".kddddddddddddk.",
    ".kkkkkkkkkkkkkk.",
    "................",
  ],

  // Камень Края
  "end-stone": [
    "................",
    ".kkkkkkkkkkkkkk.",
    ".knYYYYYYnYYYYk.",
    ".kYYYyoYYYYyYYk.",
    ".kYYYooYYYYyYYk.",
    ".kYyYYYYnYYYYok.",
    ".kYyYYYYYYnYYYk.",
    ".kYYYYyYYYyyYYk.",
    ".kYYYyyyYYyoYYk.",
    ".kYYYYyyYYYYYYk.",
    ".knYYYYYYYYyYYk.",
    ".kYYyoYYnYYYyYk.",
    ".kYYyooYYYYYyYk.",
    ".kYYYYYYYYnYYYk.",
    ".kkkkkkkkkkkkkk.",
    "................",
  ],

  // Портал Края (звёздное поле)
  "end-portal": [
    "................",
    ".kkkkkkkkkkkkkk.",
    ".kbbbbbbbeGbbbk.",
    ".kbkbbbbbbbbPbk.",
    ".kbbbbekbbbbbbk.",
    ".kbbbcekbbkbbbk.",
    ".kbkbbbkbbbbebk.",
    ".kbbbbbbbbbbbbk.",
    ".kbekbbbkbbbbbk.",
    ".kbbbbbbbbkGbbk.",
    ".kbbkbbbbbbbbbk.",
    ".kbbbbbbebbkbbk.",
    ".kbGbbkbbbbbbbk.",
    ".kbbbbbbbPbbbbk.",
    ".kkkkkkkkkkkkkk.",
    "................",
  ],

  // Эндер-сундук
  "ender-chest": [
    "................",
    "..kkkkkkkkkkkk..",
    "..kBBBBBBBBBBk..",
    "..kBddddddddPk..",
    "..kBddddddddPk..",
    "..kkkkkkkkkkkk..",
    "..kBddddddddPk..",
    "..kBddeeeeddPk..",
    "..kBddeGGeddPk..",
    "..kBddeeeeddPk..",
    "..kBddddddddPk..",
    "..kBddddddddPk..",
    "..kBddddddddPk..",
    "..kkkkkkkkkkkk..",
    "................",
    "................",
  ],
};

// Проверка размеров сетки: 16 строк по 16 символов.
for (const [name, rows] of Object.entries(SPRITES)) {
  if (rows.length !== 16) throw new Error(`${name}: строк ${rows.length}, нужно 16`);
  rows.forEach((row, index) => {
    if (row.length !== 16) {
      throw new Error(`${name}: строка ${index} длиной ${row.length}, нужно 16 → "${row}"`);
    }
    for (const ch of row) {
      if (ch !== "." && !PALETTE[ch]) throw new Error(`${name}: неизвестный цвет "${ch}"`);
    }
  });
}

// ---------------------------------------------------------------------------
// SVG из пиксель-арта
// ---------------------------------------------------------------------------

function spriteToRects(rows, palette = PALETTE, offsetX = 0, offsetY = 0) {
  const runs = [];
  for (let y = 0; y < rows.length; y += 1) {
    const row = rows[y];
    let x = 0;
    while (x < row.length) {
      const ch = row[x];
      if (ch === ".") {
        x += 1;
        continue;
      }
      let end = x + 1;
      while (end < row.length && row[end] === ch) end += 1;
      runs.push({ x: x + offsetX, y: y + offsetY, w: end - x, color: palette[ch] });
      x = end;
    }
  }
  return runs.map((r) => `<rect x="${r.x}" y="${r.y}" width="${r.w}" height="1" fill="${r.color}"/>`).join("");
}

function spriteToSvg(rows) {
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" shape-rendering="crispEdges">` +
    spriteToRects(rows) +
    `</svg>\n`
  );
}

// ---------------------------------------------------------------------------
// Логотип: Око Края в обсидиановой рамке со значком-галочкой
// ---------------------------------------------------------------------------

function buildLogoSvg() {
  const eye = SPRITES["eye-ender"];
  const cell = 21;
  const grid = 16 * cell; // 336
  const gx = (512 - grid) / 2; // 88
  const gy = 74;

  // Глоу-подложка под оком (мягкие круги вместо фильтров — быстрее и чётче).
  const eyeRects = spriteToRects(eye, PALETTE, gx / cell, gy / cell)
    .replace(/x="([\d.]+)"/g, (_m, v) => `x="${Number(v) * cell}"`)
    .replace(/y="([\d.]+)"/g, (_m, v) => `y="${Number(v) * cell}"`)
    .replace(/width="(\d+)"/g, (_m, v) => `width="${Number(v) * cell}"`)
    .replace(/height="1"/g, `height="${cell}"`);

  const stars = [
    [92, 86, 14, "#c4a7ff", 0.75],
    [402, 78, 10, "#f0abfc", 0.7],
    [430, 122, 8, "#c4a7ff", 0.5],
    [70, 150, 8, "#2dd4bf", 0.65],
    [424, 330, 10, "#2dd4bf", 0.55],
    [84, 344, 12, "#f0abfc", 0.5],
    [96, 262, 6, "#ffffff", 0.45],
    [416, 214, 6, "#ffffff", 0.4],
  ]
    .map(
      ([x, y, s, fill, op]) =>
        `<rect x="${x}" y="${y}" width="${s}" height="${s}" rx="${s / 4}" fill="${fill}" fill-opacity="${op}"/>`
    )
    .join("");

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" fill="none">
  <defs>
    <linearGradient id="bg" x1="56" y1="24" x2="462" y2="492" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#5b2fc9"/>
      <stop offset="0.42" stop-color="#3a1c8f"/>
      <stop offset="0.78" stop-color="#221050"/>
      <stop offset="1" stop-color="#120a2a"/>
    </linearGradient>
    <radialGradient id="glow" cx="0" cy="0" r="1" gradientUnits="userSpaceOnUse" gradientTransform="translate(140 88) rotate(48) scale(360)">
      <stop offset="0" stop-color="#e9d5ff" stop-opacity="0.62"/>
      <stop offset="1" stop-color="#e9d5ff" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="vignette" cx="0" cy="0" r="1" gradientUnits="userSpaceOnUse" gradientTransform="translate(430 478) rotate(-140) scale(360)">
      <stop offset="0" stop-color="#a21caf" stop-opacity="0.55"/>
      <stop offset="1" stop-color="#a21caf" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="halo" cx="0" cy="0" r="1" gradientUnits="userSpaceOnUse" gradientTransform="translate(256 244) scale(208)">
      <stop offset="0" stop-color="#5eead4" stop-opacity="0.55"/>
      <stop offset="0.55" stop-color="#8b5cf6" stop-opacity="0.34"/>
      <stop offset="1" stop-color="#8b5cf6" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="badge" x1="344" y1="330" x2="446" y2="444" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#c4a7ff"/>
      <stop offset="0.5" stop-color="#8b5cf6"/>
      <stop offset="1" stop-color="#c026d3"/>
    </linearGradient>
    <filter id="eyeShadow" x="60" y="50" width="392" height="392" filterUnits="userSpaceOnUse" color-interpolation-filters="sRGB">
      <feDropShadow dx="0" dy="16" stdDeviation="16" flood-color="#05020f" flood-opacity="0.6"/>
    </filter>
    <filter id="badgeShadow" x="310" y="304" width="166" height="166" filterUnits="userSpaceOnUse" color-interpolation-filters="sRGB">
      <feDropShadow dx="0" dy="10" stdDeviation="10" flood-color="#0b0616" flood-opacity="0.55"/>
    </filter>
  </defs>

  <!-- Фон-сквиркл -->
  <rect x="16" y="16" width="480" height="480" rx="124" fill="url(#bg)"/>
  <rect x="16" y="16" width="480" height="480" rx="124" fill="url(#glow)"/>
  <rect x="16" y="16" width="480" height="480" rx="124" fill="url(#vignette)"/>
  <path d="M16 250C110 195 190 120 276 16H140C98 70 58 122 16 168V250Z" fill="white" fill-opacity="0.08"/>
  <path d="M316 496C382 424 444 338 496 242V362C444 424 392 470 346 496H316Z" fill="#2dd4bf" fill-opacity="0.10"/>
  <rect x="28" y="28" width="456" height="456" rx="112" stroke="#e9d5ff" stroke-opacity="0.32" stroke-width="7"/>
  <rect x="46" y="46" width="420" height="420" rx="96" stroke="#0b0616" stroke-opacity="0.28" stroke-width="4"/>

  <!-- Пиксельные звёзды -->
  ${stars}

  <!-- Сияние Ока -->
  <circle cx="256" cy="244" r="208" fill="url(#halo)"/>

  <!-- Око Края (пиксель-арт) -->
  <g filter="url(#eyeShadow)">
    ${eyeRects}
  </g>

  <!-- Значок подтверждения -->
  <g filter="url(#badgeShadow)">
    <circle cx="394" cy="384" r="60" fill="url(#badge)" stroke="#f4ecff" stroke-width="10"/>
    <path d="M365 386L386 407L424 364" stroke="#ffffff" stroke-width="15" stroke-linecap="round" stroke-linejoin="round"/>
  </g>
</svg>
`;
}

// ---------------------------------------------------------------------------
// ICO (PNG-внутри-ICO)
// ---------------------------------------------------------------------------

function packIco(pngBuffers, sizes) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(sizes.length, 4);

  const entries = [];
  let offset = 6 + 16 * sizes.length;
  sizes.forEach((size, index) => {
    const data = pngBuffers[index];
    const entry = Buffer.alloc(16);
    entry.writeUInt8(size >= 256 ? 0 : size, 0);
    entry.writeUInt8(size >= 256 ? 0 : size, 1);
    entry.writeUInt8(0, 2);
    entry.writeUInt8(0, 3);
    entry.writeUInt16LE(1, 4);
    entry.writeUInt16LE(32, 6);
    entry.writeUInt32LE(data.length, 8);
    entry.writeUInt32LE(offset, 12);
    entries.push(entry);
    offset += data.length;
  });

  return Buffer.concat([header, ...entries, ...pngBuffers]);
}

// ---------------------------------------------------------------------------
// Контактный лист для визуальной проверки
// ---------------------------------------------------------------------------

function buildContactSvg(names) {
  const cols = 5;
  const cellW = 190;
  const cellH = 210;
  const scale = 9;
  const rows = Math.ceil(names.length / cols);
  const width = cols * cellW + 20;
  const height = rows * cellH + 20;
  const bg = "#140c2c";
  const items = names
    .map((name, index) => {
      const col = index % cols;
      const row = Math.floor(index / cols);
      const px = 20 + col * cellW + 14;
      const py = 20 + row * cellH + 8;
      const art = spriteToRects(SPRITES[name], PALETTE, 0, 0)
        .replace(/x="(\d+)"/g, (_m, v) => `x="${Number(v) * scale}"`)
        .replace(/y="(\d+)"/g, (_m, v) => `y="${Number(v) * scale}"`)
        .replace(/width="(\d+)"/g, (_m, v) => `width="${Number(v) * scale}"`)
        .replace(/height="1"/g, `height="${scale}"`);
      return (
        `<g transform="translate(${px} ${py})">` +
        `<rect width="${16 * scale}" height="${16 * scale}" rx="10" fill="#1d1238"/>` +
        art +
        `<text x="${(16 * scale) / 2}" y="${16 * scale + 24}" text-anchor="middle" font-family="Segoe UI, sans-serif" font-size="14" fill="#c4a7ff">${name}</text>` +
        `</g>`
      );
    })
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="${width}" height="${height}" fill="${bg}"/>${items}</svg>`;
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main() {
  fs.mkdirSync(ICONS_DIR, { recursive: true });

  for (const [name, rows] of Object.entries(SPRITES)) {
    fs.writeFileSync(path.join(ICONS_DIR, `${name}.svg`), spriteToSvg(rows), "utf8");
  }
  console.log(`Иконки: ${Object.keys(SPRITES).length} шт. → ${path.relative(ROOT, ICONS_DIR)}`);

  const logo = buildLogoSvg();
  fs.writeFileSync(path.join(IMG_DIR, "logo.svg"), logo, "utf8");
  fs.writeFileSync(path.join(IMG_DIR, "icon.svg"), logo, "utf8");

  const sharp = require("sharp");
  const logoSrc = Buffer.from(logo);
  await sharp(logoSrc, { density: 192 }).resize(512, 512).png().toFile(path.join(ASSETS_DIR, "icon.png"));

  const icoSizes = [16, 24, 32, 48, 64, 128, 256];
  const icoPngs = [];
  for (const size of icoSizes) {
    icoPngs.push(await sharp(logoSrc, { density: 192 }).resize(size, size).png().toBuffer());
  }
  fs.writeFileSync(path.join(ASSETS_DIR, "icon.ico"), packIco(icoPngs, icoSizes));
  console.log("Логотип и иконки приложения обновлены: logo.svg, icon.svg, icon.png, icon.ico");

  if (process.argv.includes("--preview")) {
    const names = Object.keys(SPRITES);
    const sheet = buildContactSvg(names);
    const out = path.join(os.tmpdir(), "lw-icons-preview.png");
    await sharp(Buffer.from(sheet)).png().toFile(out);
    console.log("Превью:", out);
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
