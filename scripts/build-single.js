/**
 * Сборка одиночного portable-EXE: dist\LW Checker.exe.
 * Запуск: npm run pack:single (сначала build.js, затем этот скрипт).
 *
 * Внутри EXE — ZIP с portable-версией приложения (дописан после PE-секций).
 * При первом запуске лаунчер распаковывает его в
 * %LOCALAPPDATA%\Programs\LW Checker\app-<id> и запускает LW Checker.exe.
 * Исходники, Node.js и установка на другом ПК не требуются.
 */
const fs = require("node:fs");
const fsp = fs.promises;
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
const { spawnSync } = require("node:child_process");
const { pipeline } = require("node:stream/promises");

const ROOT = path.resolve(__dirname, "..");
const DIST_DIR = path.join(ROOT, "dist");
const PORTABLE_DIR = path.join(DIST_DIR, "LW Checker-win32-x64");
const OUT_EXE = path.join(DIST_DIR, "LW Checker.exe");
const WORK_DIR = path.join(os.tmpdir(), "lw-checker-single-build");
const ZIP_PATH = path.join(WORK_DIR, "payload.zip");
const STUB_PATH = path.join(WORK_DIR, "stub.exe");
const ICON_PATH = path.join(ROOT, "src", "assets", "icon.ico");
const MANIFEST_PATH = path.join(ROOT, "scripts", "desktop-launcher.manifest");
const LAUNCHER_SOURCE = path.join(ROOT, "scripts", "single-launcher.cs");
const ZIP_SCRIPT = path.join(ROOT, "scripts", "zip-portable.ps1");
const MAGIC = "LWCHECKERPAYLOAD";

function run(command, args, title) {
  const result = spawnSync(command, args, { stdio: "inherit", windowsHide: true });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${title} завершился с кодом ${result.status}`);
}

function hashFile(file) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash("sha256");
    fs.createReadStream(file)
      .on("data", (chunk) => hash.update(chunk))
      .on("end", () => resolve(hash.digest("hex").toUpperCase()))
      .on("error", reject);
  });
}

/**
 * Обновляет PowerShell-установщик: подставляет актуальный SHA-256 собранного
 * EXE и (если задана переменная окружения LW_CHECKER_EXE_URL) ссылку на него.
 * scripts/install-from-web.ps1 сохраняется с BOM (для запуска через -File),
 * dist/install.ps1 — без BOM (для хостинга и запуска через «irm ... | iex»).
 */
async function updatePowerShellInstaller(exePath) {
  const templatePath = path.join(ROOT, "scripts", "install-from-web.ps1");
  const hostedPath = path.join(DIST_DIR, "install.ps1");
  let text = await fsp.readFile(templatePath, "utf8");
  text = text.replace(/^\uFEFF/, "");

  const urlMatch = text.match(/\$script:DefaultExeUrl\s*=\s*"([^"]*)"/);
  const currentUrl = urlMatch
    ? urlMatch[1]
    : "https://github.com/ВАШ_АККАУНТ/ВАШ_РЕПОЗИТОРИЙ/releases/latest/download/LWChecker.exe";
  const url = process.env.LW_CHECKER_EXE_URL ? process.env.LW_CHECKER_EXE_URL.trim() : currentUrl;
  const sha256 = await hashFile(exePath);

  text = text
    .replace(/\$script:DefaultExeUrl\s*=\s*"[^"]*"/, () => `$script:DefaultExeUrl = "${url}"`)
    .replace(/\$script:DefaultSha256\s*=\s*"[^"]*"/, () => `$script:DefaultSha256 = "${sha256}"`);

  await fsp.writeFile(templatePath, "\uFEFF" + text, "utf8");
  await fsp.writeFile(hostedPath, text, "utf8");
  return { sha256, url, hostedPath };
}

async function main() {
  if (!fs.existsSync(path.join(PORTABLE_DIR, "LW Checker.exe"))) {
    throw new Error("Не найдена portable-сборка dist\\LW Checker-win32-x64. Сначала выполните: npm run pack");
  }
  if (!fs.existsSync(path.join(PORTABLE_DIR, "resources", "app.asar"))) {
    throw new Error("В portable-сборке отсутствует resources\\app.asar");
  }

  // Служебный лог запуска не должен попадать в дистрибутив.
  const debugLog = path.join(PORTABLE_DIR, "debug.log");
  if (fs.existsSync(debugLog)) await fsp.rm(debugLog, { force: true });

  await fsp.rm(WORK_DIR, { recursive: true, force: true });
  await fsp.mkdir(WORK_DIR, { recursive: true });

  // 1. Сжимаем portable-папку в ZIP.
  console.log("Сжатие portable-версии в ZIP…");
  const zipStarted = Date.now();
  run(
    "powershell.exe",
    [
      "-NoProfile",
      "-ExecutionPolicy",
      "Bypass",
      "-File",
      ZIP_SCRIPT,
      "-Source",
      PORTABLE_DIR,
      "-Destination",
      ZIP_PATH,
    ],
    "Сжатие ZIP"
  );
  const zipSize = (await fsp.stat(ZIP_PATH)).size;
  console.log(
    `ZIP готов: ${(zipSize / 1024 / 1024).toFixed(1)} МБ за ${((Date.now() - zipStarted) / 1000).toFixed(1)} с`
  );

  // 2. Компилируем C#-лаунчер (стаб).
  const csc = path.join(process.env.WINDIR || "C:\\Windows", "Microsoft.NET", "Framework64", "v4.0.30319", "csc.exe");
  if (!fs.existsSync(csc)) throw new Error(`Не найден компилятор C#: ${csc}`);
  console.log("Компиляция одиночного лаунчера…");
  run(
    csc,
    [
      "/nologo",
      "/codepage:65001",
      "/target:winexe",
      "/optimize+",
      "/platform:anycpu",
      `/win32icon:${ICON_PATH}`,
      `/win32manifest:${MANIFEST_PATH}`,
      "/r:System.dll",
      "/r:System.Core.dll",
      "/r:System.Drawing.dll",
      "/r:System.Windows.Forms.dll",
      "/r:System.IO.Compression.dll",
      "/r:System.IO.Compression.FileSystem.dll",
      `/out:${STUB_PATH}`,
      LAUNCHER_SOURCE,
    ],
    "Компиляция лаунчера"
  );

  // 3. Собираем итоговый EXE: стаб + ZIP + футер (длина, GUID, магия).
  await fsp.copyFile(STUB_PATH, OUT_EXE);
  await pipeline(fs.createReadStream(ZIP_PATH), fs.createWriteStream(OUT_EXE, { flags: "a" }));

  const guid = crypto.randomBytes(16);
  const footer = Buffer.alloc(8 + 16 + MAGIC.length);
  footer.writeBigInt64LE(BigInt(zipSize), 0);
  guid.copy(footer, 8);
  footer.write(MAGIC, 24, "ascii");
  await fsp.appendFile(OUT_EXE, footer);

  // 4. Контрольная сумма, .sha256-файл и обновление PowerShell-установщика.
  const installer = await updatePowerShellInstaller(OUT_EXE);
  await fsp.writeFile(OUT_EXE + ".sha256", `${installer.sha256}  LW Checker.exe\n`, "utf8");

  await fsp.rm(WORK_DIR, { recursive: true, force: true });

  const totalMb = ((await fsp.stat(OUT_EXE)).size / 1024 / 1024).toFixed(1);
  console.log(`Готово: ${OUT_EXE} (${totalMb} МБ)`);
  console.log(`SHA-256: ${installer.sha256}`);
  console.log(`Установщик для хостинга: ${installer.hostedPath} (без BOM, для «irm ... | iex»)`);
  if (/ВАШ_АККАУНТ|example\.com/.test(installer.url)) {
    console.log("Ссылка на EXE пока не задана: впишите её в dist\\install.ps1 или задайте LW_CHECKER_EXE_URL при сборке.");
  }
  console.log("Это самодостаточный EXE: на другом ПК достаточно открыть его без исходников и папок.");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
