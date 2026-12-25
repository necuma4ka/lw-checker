/**
 * Интеграционный тест интерфейса и сквозного сценария проверки в режиме разработки.
 * Использует фикстуры (scripts/fixtures.js), поэтому не сканирует реальный профиль.
 * Запуск: node scripts/test-app.js
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { _electron: electron } = require("playwright-core");
const { createFixture, removeFixture } = require("./fixtures");

const ROOT = path.resolve(__dirname, "..");
const SHOTS = path.join(ROOT, "screenshots");
const KEY = "LW-CHECKER-242-JDAH-CZXF";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function verifierTempDirs() {
  try {
    return fs.readdirSync(os.tmpdir()).filter((name) => name.startsWith("lw-verifier-"));
  } catch {
    return [];
  }
}

async function launchApp(env) {
  return electron.launch({
    args: [ROOT],
    cwd: ROOT,
    env: { ...process.env, LW_CHECKER_TEST_NO_BROWSER_LAUNCH: "1", ...env },
  });
}

async function loginToMain(app) {
  const auth = await app.firstWindow();
  await auth.waitForLoadState("domcontentloaded");
  await auth.waitForTimeout(1700);
  const mainPromise = app.waitForEvent("window", { timeout: 10000 });
  await auth.fill("#accessKey", KEY);
  await auth.click("#submitBtn");
  const main = await mainPromise;
  await main.waitForLoadState("domcontentloaded");
  await main.waitForTimeout(1700);
  return main;
}

async function closeApp(app) {
  try {
    await Promise.race([app.close(), sleep(3000)]);
  } catch {
    /* приложение уже закрыто */
  }
}

async function testErrorFlow() {
  const fixture = createFixture("findings");
  const beforeDirs = new Set(verifierTempDirs());
  const app = await launchApp({
    LW_CHECKER_TEST_SCAN_ROOT: fixture.root,
    LW_CHECKER_TEST_LOCALAPPDATA: fixture.local,
    LW_CHECKER_TEST_APPDATA: fixture.roaming,
    LW_CHECKER_TEST_STEP_DELAY_MS: "170",
  });

  try {
    const main = await loginToMain(app);
    await main.click("#startCheck");
    await main.waitForSelector("#scanView:not([hidden])");

    // Ждём, пока в ленте появится несколько сигнатур, и снимаем экран проверки.
    await main.waitForFunction(
      () => document.querySelectorAll(".feed-line").length >= 3,
      null,
      { timeout: 10000 }
    );
    await main.waitForTimeout(420);
    const scanShotInfo = await main.evaluate(() => ({
      view: document.getElementById("app").dataset.view,
      title: document.getElementById("scanTitle").textContent,
      percent: document.getElementById("scanPercent").textContent,
      step: document.getElementById("scanStepText").textContent,
      feedLines: [...document.querySelectorAll(".feed-line")].map((el) => el.innerText.replace(/\s+/g, " ")),
    }));
    console.log("SCANNING_SNAPSHOT", JSON.stringify(scanShotInfo));
    await main.screenshot({ path: path.join(SHOTS, "scan-01-scanning.png") });

    await main.waitForSelector("#errorView:not([hidden])", { timeout: 30000 });
    await main.waitForTimeout(650);

    const errorInfo = await main.evaluate(() => ({
      view: document.getElementById("app").dataset.view,
      word: document.getElementById("errorWord").textContent,
      title: document.getElementById("errorTitle").textContent,
      sub: document.getElementById("errorSub").textContent,
      detailsVisible: !document.getElementById("detailsBtn").hidden,
      retryVisible: !document.getElementById("retryBtn").hidden,
      feedCount: document.querySelectorAll(".feed-line").length,
    }));
    console.log("ERROR_SNAPSHOT", JSON.stringify(errorInfo));

    assert.equal(errorInfo.view, "error");
    assert.equal(errorInfo.word, "ERROR");
    assert.equal(errorInfo.detailsVisible, true);
    assert.equal(errorInfo.retryVisible, false);
    assert.match(errorInfo.sub, /Верификатор нашёл \d+ подозрительных/);
    assert.equal(errorInfo.feedCount, 4, "в ленте остаются последние 4 введённые строки");

    // После ERROR временная папка верификатора уже удалена.
    await sleep(350);
    const afterErrorDirs = verifierTempDirs().filter((name) => !beforeDirs.has(name));
    assert.deepEqual(afterErrorDirs, [], "после ERROR временная папка верификатора удалена");

    await main.screenshot({ path: path.join(SHOTS, "scan-02-error.png") });

    await main.click("#detailsBtn");
    await main.waitForSelector("#detailsView:not([hidden])");
    await main.waitForTimeout(550);

    const expectedCount = Number(
      (await main.evaluate(() => document.getElementById("errorSub").textContent)).match(/нашёл (\d+)/)[1]
    );
    const rowCount = await main.locator(".finding").count();
    assert.equal(rowCount, expectedCount, "число элементов списка совпадает с числом найденных");
    assert.ok(rowCount >= 20, "фикстура даёт достаточно находок");

    const firstTitles = await main.locator(".finding__title").evaluateAll((els) =>
      els.slice(0, 6).map((e) => e.textContent)
    );
    console.log("DETAILS_FIRST_TITLES", JSON.stringify(firstTitles));
    await main.screenshot({ path: path.join(SHOTS, "scan-03-details.png") });

    // Подменяем открытие проводника/браузера, чтобы проверить действие клика без окон.
    await app.evaluate(({ shell }) => {
      globalThis.__opened = [];
      shell.showItemInFolder = (p) => {
        globalThis.__opened.push({ type: "file", path: p });
      };
      shell.openExternal = async (u) => {
        globalThis.__opened.push({ type: "url", url: u });
      };
    });

    const urlButton = main.locator('.finding[title^="Открыть в обнаруженном браузере"]').first();
    assert.ok((await urlButton.count()) >= 1, "в списке есть находка браузера");
    await urlButton.click();
    await sleep(150);

    const fileButton = main.locator('.finding[title="Показать элемент в проводнике"]').first();
    const filePath = await fileButton.locator(".finding__path").getAttribute("title");
    await fileButton.click();
    await sleep(150);

    const opened = await app.evaluate(() => globalThis.__opened);
    console.log("OPENED_ACTIONS", JSON.stringify(opened));
    assert.deepEqual(opened[0], { type: "url", url: "https://systemdlc.com/" });
    assert.equal(opened[1].type, "file");
    assert.equal(opened[1].path, filePath);
    assert.ok(fs.existsSync(filePath), "файл из находки существует на диске");

    // Назад → ERROR, Escape из подробностей также работает.
    await main.click("#backBtn");
    await main.waitForSelector("#errorView:not([hidden])");
    assert.equal(await main.isVisible("#errorBackBtn"), true, "после ERROR видна стрелка возврата в меню");
    await main.click("#detailsBtn");
    await main.waitForSelector("#detailsView:not([hidden])");
    await main.keyboard.press("Escape");
    await main.waitForSelector("#errorView:not([hidden])");

    // Стрелка «В главное меню» возвращает на главный экран и сбрасывает проверку.
    await main.click("#errorBackBtn");
    await main.waitForFunction(() => document.getElementById("app").dataset.view === "idle");
    assert.equal(await main.isVisible("#startCheck"), true, "главное меню снова доступно");
    assert.equal(await main.isVisible("#programsBtn"), true, "кнопка доп. программ видна в меню");
    assert.equal(await main.isVisible("#errorBackBtn"), false, "стрелки возврата нет вне ERROR");

    // Повторный запуск после возврата работает (состояние проверки сброшено).
    await main.click("#startCheck");
    await main.waitForSelector("#scanView:not([hidden])");
    await main.waitForSelector("#errorView:not([hidden])", { timeout: 30000 });
    await main.click("#errorBackBtn");
    await main.waitForFunction(() => document.getElementById("app").dataset.view === "idle");

    // Закрытие кастомной кнопкой.
    await main.click('[data-win="close"]');
    await sleep(700);
  } finally {
    await closeApp(app);
    removeFixture(fixture);
  }

  await sleep(500);
  const leftovers = verifierTempDirs().filter((name) => !beforeDirs.has(name));
  assert.deepEqual(leftovers, [], "временные файлы верификатора не остались после выхода");
  console.log("ERROR FLOW OK");
}

async function testSuccessFlow() {
  const fixture = createFixture("clean");
  const beforeDirs = new Set(verifierTempDirs());
  const app = await launchApp({
    LW_CHECKER_TEST_SCAN_ROOT: fixture.root,
    LW_CHECKER_TEST_LOCALAPPDATA: fixture.local,
    LW_CHECKER_TEST_APPDATA: fixture.roaming,
  });

  try {
    const main = await loginToMain(app);
    await main.click("#startCheck");
    await main.waitForSelector("#successView:not([hidden])", { timeout: 30000 });
    await main.waitForTimeout(450);

    const successInfo = await main.evaluate(() => ({
      view: document.getElementById("app").dataset.view,
      code: document.querySelector(".result-code--success").textContent,
      title: document.querySelector(".success-title").textContent,
      sub: document.querySelector(".success-sub").textContent,
      timer: document.getElementById("autoCloseTimer").textContent,
      autocloseText: document.querySelector(".autoclose__text p").innerText.replace(/\s+/g, " "),
      files: document.getElementById("successFiles").textContent,
    }));
    console.log("SUCCESS_SNAPSHOT", JSON.stringify(successInfo));

    assert.equal(successInfo.view, "success");
    assert.equal(successInfo.code, "SUCCESS");
    assert.equal(successInfo.title, "Проверка успешно пройдена");
    assert.match(successInfo.autocloseText, /закроется через/);
    assert.match(successInfo.autocloseText, /будут удалены/);
    assert.equal(successInfo.timer, "01:00");

    const activeDirs = verifierTempDirs().filter((name) => !beforeDirs.has(name));
    assert.equal(activeDirs.length, 1, "скрытая папка верификатора существует до автозакрытия");
    console.log("ACTIVE_VERIFIER_DIR", activeDirs[0]);

    await main.screenshot({ path: path.join(SHOTS, "scan-04-success.png") });

    // Закрываем вручную (проверка очистки при закрытии окна).
    await main.click('[data-win="close"]');
    await sleep(700);
  } finally {
    await closeApp(app);
    removeFixture(fixture);
  }

  await sleep(500);
  const leftovers = verifierTempDirs().filter((name) => !beforeDirs.has(name));
  assert.deepEqual(leftovers, [], "после закрытия успешной проверки временные файлы удалены");
  console.log("SUCCESS FLOW OK");
}

async function testAutoCloseFlow() {
  const fixture = createFixture("clean");
  const beforeDirs = new Set(verifierTempDirs());
  const app = await launchApp({
    LW_CHECKER_TEST_SCAN_ROOT: fixture.root,
    LW_CHECKER_TEST_LOCALAPPDATA: fixture.local,
    LW_CHECKER_TEST_APPDATA: fixture.roaming,
    LW_CHECKER_TEST_AUTO_CLOSE_MS: "3000",
  });

  try {
    const main = await loginToMain(app);
    const processExited = new Promise((resolve) => {
      app.process().once("exit", (code) => resolve(code));
    });

    await main.click("#startCheck");
    await main.waitForSelector("#successView:not([hidden])", { timeout: 30000 });

    const timerStart = await main.textContent("#autoCloseTimer");
    assert.match(timerStart, /^00:0[1-3]$/);

    await main.waitForTimeout(1300);
    const timerLater = await main.textContent("#autoCloseTimer").catch(() => "window-closed");
    console.log("AUTO_CLOSE_TIMER", timerStart, "→", timerLater);
    assert.notEqual(timerLater, timerStart, "таймер обратного отсчёта уменьшается");

    const startedWaiting = Date.now();
    const exitCode = await Promise.race([
      processExited,
      sleep(6000).then(() => "timeout"),
    ]);
    console.log("AUTO_CLOSE_EXIT", exitCode, "after", Date.now() - startedWaiting, "ms");
    assert.notEqual(exitCode, "timeout", "приложение само закрылось после успешной проверки");
  } finally {
    await closeApp(app);
    removeFixture(fixture);
  }

  await sleep(500);
  const leftovers = verifierTempDirs().filter((name) => !beforeDirs.has(name));
  assert.deepEqual(leftovers, [], "после автозакрытия временные файлы удалены");
  console.log("AUTO-CLOSE FLOW OK");
}

async function testProgramsFlows() {
  const expected = ["Everifying", "ShellBack", "System Informer", "Everyfinding", "Journal Trace", "Ocean"];

  // Чистый результат дополнительной программы.
  const app = await launchApp({ LW_CHECKER_TEST_TOOLS_MODE: "clean" });
  try {
    const main = await loginToMain(app);
    assert.equal(await main.isVisible("#programsBtn"), true, "кнопка «Дополнительные программы» в главном меню");
    await main.click("#programsBtn");
    await main.waitForSelector("#programsView:not([hidden])");
    await main.waitForTimeout(450);

    const names = await main.locator(".program-card__name").evaluateAll((els) => els.map((e) => e.textContent));
    assert.deepEqual(names, expected, "в хабе ровно 6 дополнительных программ");
    assert.equal(await main.textContent("#topbarPage"), "Доп. программы");
    console.log("PROGRAMS_HUB", JSON.stringify(names));
    await main.screenshot({ path: path.join(SHOTS, "programs-01-hub.png") });

    await main.locator('.program-card[data-program-id="everifying"]').click();
    await main.waitForSelector("#scanView:not([hidden])");
    await main.waitForTimeout(300);
    assert.equal(await main.evaluate(() => document.getElementById("app").dataset.view), "scanning");
    await main.screenshot({ path: path.join(SHOTS, "programs-02-running.png") });

    await main.waitForSelector("#programResultView:not([hidden])", { timeout: 15000 });
    await main.waitForTimeout(450);
    const cleanInfo = await main.evaluate(() => ({
      badge: document.getElementById("programResultBadge").textContent,
      title: document.getElementById("programResultTitle").textContent,
      sub: document.getElementById("programResultSub").textContent,
      summary: document.getElementById("programResultSummary").textContent,
    }));
    console.log("PROGRAM_CLEAN", JSON.stringify(cleanInfo));
    assert.match(cleanInfo.title, /^Everifying: проверка завершена$/);
    assert.match(cleanInfo.sub, /Подозрительных элементов не найдено/);
    await main.screenshot({ path: path.join(SHOTS, "programs-03-clean.png") });

    await main.click("#programResultHomeBtn");
    await main.waitForFunction(() => document.getElementById("app").dataset.view === "idle");

    // Escape из хаба возвращает в главное меню.
    await main.click("#programsBtn");
    await main.waitForSelector("#programsView:not([hidden])");
    await main.keyboard.press("Escape");
    await main.waitForFunction(() => document.getElementById("app").dataset.view === "idle");
    await main.click('[data-win="close"]');
    await sleep(700);
  } finally {
    await closeApp(app);
  }
  console.log("PROGRAMS CLEAN FLOW OK");

  // ERROR от дополнительной программы: «Подробнее» и стрелка возврата в главное меню.
  const app2 = await launchApp({ LW_CHECKER_TEST_TOOLS_MODE: "error" });
  try {
    const main = await loginToMain(app2);
    await main.click("#programsBtn");
    await main.waitForSelector("#programsView:not([hidden])");
    await main.waitForTimeout(350);
    await main.locator('.program-card[data-program-id="ocean"]').click();
    await main.waitForSelector("#scanView:not([hidden])");
    await main.waitForSelector("#errorView:not([hidden])", { timeout: 15000 });
    await main.waitForTimeout(650);

    assert.equal(await main.textContent("#errorWord"), "ERROR");
    assert.equal(await main.isVisible("#errorBackBtn"), true, "после ERROR от программы есть стрелка в меню");
    const errorSub = await main.textContent("#errorSub");
    assert.match(errorSub, /Ocean: найдено 1 подозрительный элемент/);
    await main.screenshot({ path: path.join(SHOTS, "programs-04-error.png") });

    await main.click("#detailsBtn");
    await main.waitForSelector("#detailsView:not([hidden])");
    await main.waitForTimeout(450);
    assert.equal(await main.locator(".finding").count(), 1);
    assert.match(await main.textContent(".finding__title"), /Тестовая находка · Ocean/);
    await main.screenshot({ path: path.join(SHOTS, "programs-05-error-details.png") });

    await main.click("#backBtn");
    await main.waitForSelector("#errorView:not([hidden])");
    await main.click("#errorBackBtn");
    await main.waitForFunction(() => document.getElementById("app").dataset.view === "idle");
    assert.equal(await main.isVisible("#startCheck"), true);

    // После возврата хаб снова открывается без старых результатов.
    await main.click("#programsBtn");
    await main.waitForSelector("#programsView:not([hidden])");
    assert.equal(await main.locator(".program-card").count(), 6);
    await main.click("#programsBackBtn");
    await main.waitForFunction(() => document.getElementById("app").dataset.view === "idle");

    await main.click('[data-win="close"]');
    await sleep(700);
  } finally {
    await closeApp(app2);
  }
  console.log("PROGRAMS ERROR FLOW OK");
}

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  await testErrorFlow();
  await testSuccessFlow();
  await testAutoCloseFlow();
  await testProgramsFlows();
  console.log("APP TESTS OK");
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
