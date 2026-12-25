/**
 * Проверка уже собранного portable-приложения dist/LW Checker-win32-x64/LW Checker.exe.
 * Управляет окном через CDP (--remote-debugging-port), потому что упакованный процесс
 * нельзя запустить через Playwright _electron.launch().
 *
 * Запуск: node scripts/verify-packaged.js
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { chromium } = require("playwright-core");

const ROOT = path.resolve(__dirname, "..");
const SHOTS = path.join(ROOT, "screenshots");
const EXE_DIR = path.join(ROOT, "dist", "LW Checker-win32-x64");
const EXE = path.join(EXE_DIR, "LW Checker.exe");
const PORT = 9333;
const KEY = "LW-CHECKER-242-JDAH-CZXF";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function verifierTempDirs() {
  try {
    return fs.readdirSync(os.tmpdir()).filter((name) => name.startsWith("lw-verifier-"));
  } catch {
    return [];
  }
}

async function waitForHttp(url, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return true;
    } catch {
      /* ещё не поднялся */
    }
    await sleep(200);
  }
  return false;
}

async function main() {
  fs.mkdirSync(SHOTS, { recursive: true });
  assert.ok(fs.existsSync(EXE), "Собранный EXE не найден — выполните npm run pack");

  const beforeDirs = new Set(verifierTempDirs());
  const child = spawn(EXE, [`--remote-debugging-port=${PORT}`], {
    cwd: EXE_DIR,
    stdio: "ignore",
  });

  let browser = null;
  let exitResolve;
  const exitPromise = new Promise((resolve) => {
    exitResolve = resolve;
  });
  child.once("exit", (code) => exitResolve(code));

  try {
    assert.ok(await waitForHttp(`http://127.0.0.1:${PORT}/json/version`, 15000), "CDP не запустился");

    browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`);
    const context = browser.contexts()[0];

    let auth = context.pages()[0];
    if (!auth) {
      await sleep(800);
      auth = context.pages()[0];
    }
    await auth.waitForLoadState("domcontentloaded");
    await auth.waitForTimeout(2400);

    const authUrl = auth.url();
    assert.ok(authUrl.includes("auth.html"), "Первым открывается окно входа");
    assert.deepEqual(await auth.evaluate(() => [innerWidth, innerHeight]), [980, 620]);
    assert.equal(await auth.getAttribute("#accessKey", "type"), "password");
    assert.deepEqual(
      await auth.locator("[data-win]").evaluateAll((els) => els.map((e) => e.dataset.win)),
      ["minimize", "close"]
    );
    await auth.screenshot({ path: path.join(SHOTS, "packaged-01-auth.png") });
    console.log("AUTH OK: 980x620, поле ключа скрыто (type=password)");

    // Неверный ключ.
    await auth.fill("#accessKey", "not-a-key");
    await auth.press("#accessKey", "Enter");
    await auth.waitForTimeout(500);
    assert.match(await auth.textContent("#keyErrorText"), /Неверный ключ/);
    assert.equal(await auth.evaluate(() => window.lw.openMain()), false, "прямое открытие панели заблокировано");
    console.log("INVALID KEY OK: ошибка показана, openMain() заблокирован");

    // Верный ключ в нижнем регистре.
    await auth.fill("#accessKey", KEY.toLowerCase());
    await auth.press("#accessKey", "Enter");
    await auth.waitForTimeout(260);
    assert.equal(await auth.textContent("#submitLabel"), "Ключ принят");

    let main = null;
    for (let i = 0; i < 50; i++) {
      main = context.pages().find((p) => p !== auth && p.url().includes("main.html"));
      if (main) break;
      await sleep(200);
    }
    assert.ok(main, "Главное окно не открылось после верного ключа");
    await main.waitForLoadState("domcontentloaded");
    await main.waitForTimeout(2300);

    assert.deepEqual(await main.evaluate(() => [innerWidth, innerHeight]), [1280, 800]);
    assert.ok((await main.locator("#startCheck").count()) === 1, "Кнопка «Начать проверку» на месте");
    await main.screenshot({ path: path.join(SHOTS, "packaged-02-main.png") });
    console.log("MAIN OK: 1280x800");

    // Управление окном: развернуть / восстановить.
    await main.click('[data-win="maximize"]');
    await main.waitForTimeout(650);
    const maxInfo = await main.evaluate(() => ({
      vp: [innerWidth, innerHeight],
      cls: document.documentElement.className,
    }));
    assert.ok(maxInfo.cls.includes("is-maximized"), "Класс is-maximized выставлен");
    assert.ok(maxInfo.vp[0] > 1280, "Окно развернулось");
    await main.click('[data-win="maximize"]');
    await main.waitForTimeout(550);
    assert.deepEqual(await main.evaluate(() => [innerWidth, innerHeight]), [1280, 800]);
    console.log("WINDOW CONTROLS OK: maximize/restore");

    // Запуск проверки (реальная система).
    const scanStartedAt = Date.now();
    await main.click("#startCheck");
    await main.waitForSelector("#scanView:not([hidden])", { timeout: 5000 });
    await main.waitForTimeout(900);
    assert.equal(await main.evaluate(() => document.getElementById("app").dataset.view), "scanning");
    await main.screenshot({ path: path.join(SHOTS, "packaged-03-scanning.png") });

    await main.waitForFunction(
      () => ["error", "success"].includes(document.getElementById("app").dataset.view),
      null,
      { timeout: 120000 }
    );
    await main.waitForTimeout(750);
    const status = await main.evaluate(() => document.getElementById("app").dataset.view);
    console.log(`SCAN OK: status=${status}, elapsed=${((Date.now() - scanStartedAt) / 1000).toFixed(1)}s`);

    if (status === "error") {
      assert.equal(await main.textContent("#errorWord"), "ERROR");
      assert.equal(await main.isVisible("#detailsBtn"), true);
      await main.screenshot({ path: path.join(SHOTS, "packaged-04-error.png") });

      await main.click("#detailsBtn");
      await main.waitForSelector("#detailsView:not([hidden])");
      await main.waitForTimeout(500);
      const rows = await main.locator(".finding").count();
      assert.ok(rows > 0, "Список находок не пуст");
      console.log("ERROR VIEW OK: найдено", rows, "элементов, кнопка «Подробнее» работает");
      await main.screenshot({ path: path.join(SHOTS, "packaged-05-details.png") });

      await main.click("#backBtn");
      await main.waitForSelector("#errorView:not([hidden])");
      await sleep(250);

      // Возврат в главное меню возможен только с экрана ERROR (стрелка слева).
      assert.equal(await main.isVisible("#errorBackBtn"), true, "На ERROR видна стрелка возврата в меню");
      await main.click("#errorBackBtn");
      await main.waitForFunction(() => document.getElementById("app").dataset.view === "idle", null, { timeout: 8000 });
      assert.equal(await main.isVisible("#startCheck"), true, "Главное меню открылось после возврата");
      assert.equal(await main.isVisible("#errorBackBtn"), false, "Стрелки возврата нет вне ERROR");
      console.log("ERROR → BACK TO MENU OK");
    } else {
      assert.equal(await main.textContent(".result-code--success"), "SUCCESS");
      assert.match(await main.textContent(".success-title"), /Проверка успешно пройдена/);
      assert.match(await main.textContent("#autoCloseTimer"), /^\d{2}:\d{2}$/);
      console.log("SUCCESS VIEW OK: автозакрытие через", await main.textContent("#autoCloseTimer"));
      await main.screenshot({ path: path.join(SHOTS, "packaged-04-success.png") });
    }

    // Дополнительные программы: хаб и запуск реального модуля System Informer.
    await main.click("#programsBtn");
    await main.waitForSelector("#programsView:not([hidden])", { timeout: 8000 });
    await main.waitForTimeout(500);
    const programNames = await main.locator(".program-card__name").evaluateAll((els) => els.map((e) => e.textContent));
    assert.deepEqual(programNames, [
      "Everifying",
      "ShellBack",
      "System Informer",
      "Everyfinding",
      "Journal Trace",
      "Ocean",
    ]);
    await main.screenshot({ path: path.join(SHOTS, "packaged-06-programs.png") });
    console.log("PROGRAMS HUB OK:", programNames.join(", "));

    await main.locator('.program-card[data-program-id="systeminformer"]').click();
    await main.waitForSelector("#scanView:not([hidden])", { timeout: 8000 });
    await main.waitForFunction(
      () => ["error", "programresult"].includes(document.getElementById("app").dataset.view),
      null,
      { timeout: 40000 }
    );
    await main.waitForTimeout(550);
    const toolView = await main.evaluate(() => document.getElementById("app").dataset.view);
    if (toolView === "error") {
      assert.equal(await main.isVisible("#detailsBtn"), true);
      assert.equal(await main.isVisible("#errorBackBtn"), true);
      await main.screenshot({ path: path.join(SHOTS, "packaged-07-tool-error.png") });
      await main.click("#errorBackBtn");
    } else {
      const summary = await main.textContent("#programResultSummary");
      assert.match(await main.textContent("#programResultTitle"), /^System Informer: проверка завершена/);
      assert.match(summary, /Процессов проверено/);
      await main.screenshot({ path: path.join(SHOTS, "packaged-07-tool-clean.png") });
      await main.click("#programResultHomeBtn");
    }
    await main.waitForFunction(() => document.getElementById("app").dataset.view === "idle", null, { timeout: 8000 });
    console.log("PROGRAM RUN OK: System Informer →", toolView);

    // Закрытие кастомной кнопкой.
    await main.click('[data-win="close"]');
    const exitCode = await Promise.race([exitPromise, sleep(6000).then(() => "timeout")]);
    assert.notEqual(exitCode, "timeout", "Процесс завершился после закрытия окна");
    console.log("CLOSE OK: процесс завершён, код", exitCode);
  } finally {
    try {
      if (browser) await browser.close();
    } catch {
      /* ignore */
    }
    try {
      child.kill();
    } catch {
      /* ignore */
    }
  }

  await sleep(500);
  const leftovers = verifierTempDirs().filter((name) => !beforeDirs.has(name));
  assert.deepEqual(leftovers, [], "Временные файлы верификатора удалены");
  console.log("TEMP CLEANUP OK");
  console.log("PACKAGED APP TESTS OK");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
