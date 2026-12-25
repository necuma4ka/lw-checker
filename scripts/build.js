/**
 * Сборка portable-версии LW Checker для Windows x64.
 * Запуск: npm run pack
 *
 * Скрипт собирает готовую папку dist/LW Checker-win32-x64 без установщика:
 * берёт установленный Electron, заменяет приложение на app.asar, переименовывает
 * исполняемый файл и внедряет иконку и метаданные через rcedit.
 */
const fs = require("node:fs");
const fsp = fs.promises;
const os = require("node:os");
const path = require("node:path");
const asar = require("@electron/asar");
const rcedit = require("rcedit");

const ROOT = path.resolve(__dirname, "..");
const DIST_DIR = path.join(ROOT, "dist");
const OUT_DIR = path.join(DIST_DIR, "LW Checker-win32-x64");
const STAGE_DIR = path.join(os.tmpdir(), "lw-checker-asar-stage");
const ELECTRON_DIST = path.join(ROOT, "node_modules", "electron", "dist");
const ICON_PATH = path.join(ROOT, "src", "assets", "icon.ico");
const EXE_NAME = "LW Checker.exe";

async function main() {
  const pkg = JSON.parse(await fsp.readFile(path.join(ROOT, "package.json"), "utf8"));

  if (!fs.existsSync(path.join(ELECTRON_DIST, "electron.exe"))) {
    throw new Error(
      "Не найден Electron в node_modules/electron/dist. Выполните npm install и повторите сборку."
    );
  }

  await fsp.mkdir(DIST_DIR, { recursive: true });
  await fsp.rm(OUT_DIR, { recursive: true, force: true });
  await fsp.mkdir(OUT_DIR, { recursive: true });

  // 1. Копируем среду выполнения Electron (без стандартного приложения и отладочных файлов).
  for (const entry of await fsp.readdir(ELECTRON_DIST, { withFileTypes: true })) {
    if (entry.name === "debug.log") continue;

    const from = path.join(ELECTRON_DIST, entry.name);
    const to = path.join(OUT_DIR, entry.name);

    if (entry.name === "resources") {
      await fsp.mkdir(to, { recursive: true });
      for (const resource of await fsp.readdir(from)) {
        if (resource === "default_app.asar") continue;
        await fsp.cp(path.join(from, resource), path.join(to, resource), { recursive: true });
      }
      continue;
    }

    await fsp.cp(from, to, { recursive: true });
  }

  const exePath = path.join(OUT_DIR, EXE_NAME);
  await fsp.rename(path.join(OUT_DIR, "electron.exe"), exePath);

  // 2. Собираем app.asar из package.json и исходников приложения.
  await fsp.rm(STAGE_DIR, { recursive: true, force: true });
  await fsp.mkdir(STAGE_DIR, { recursive: true });

  const stagePackage = {
    name: pkg.name,
    productName: pkg.productName,
    version: pkg.version,
    description: pkg.description,
    main: pkg.main,
    author: pkg.author,
    license: pkg.license,
    private: true,
  };
  await fsp.writeFile(
    path.join(STAGE_DIR, "package.json"),
    JSON.stringify(stagePackage, null, 2),
    "utf8"
  );
  await fsp.cp(path.join(ROOT, "src"), path.join(STAGE_DIR, "src"), { recursive: true });
  await asar.createPackage(STAGE_DIR, path.join(OUT_DIR, "resources", "app.asar"));
  await fsp.rm(STAGE_DIR, { recursive: true, force: true });

  // 3. Иконка, версия и описание исполняемого файла.
  await rcedit(exePath, {
    icon: ICON_PATH,
    "version-string": {
      CompanyName: "LW Checker",
      FileDescription: "LW Checker — проверка игроков Minecraft на читы",
      ProductName: "LW Checker",
      InternalName: "LW Checker",
      OriginalFilename: EXE_NAME,
      LegalCopyright: "© 2026 LW Checker",
      FileVersion: pkg.version,
      ProductVersion: pkg.version,
    },
    "file-version": `${pkg.version}.0`,
    "product-version": `${pkg.version}.0`,
  });

  // 4. Усиление Electron Fuses: отключаем запуск бинарника как Node.js и
  // отладочные аргументы, включаем шифрование cookie и загрузку только из
  // app.asar. Это снижает поверхность атаки и уменьшает эвристические
  // срабатывания антивирусов на неупакованный Electron.
  const { flipFuses, FuseVersion, FuseV1Options } = await import("@electron/fuses");
  const flipped = await flipFuses(exePath, {
    version: FuseVersion.V1,
    [FuseV1Options.RunAsNode]: false,
    [FuseV1Options.EnableCookieEncryption]: true,
    [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
    [FuseV1Options.EnableNodeCliInspectArguments]: false,
    [FuseV1Options.OnlyLoadAppFromAsar]: true,
  });
  if (!flipped) throw new Error("Не удалось применить Electron Fuses");

  const sizeMb = ((await fsp.stat(exePath)).size / 1024 / 1024).toFixed(1);
  console.log(`Готово: ${OUT_DIR}`);
  console.log(`Запуск:  ${exePath} (${sizeMb} МБ)`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
