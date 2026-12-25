/**
 * Снимает скриншоты всех состояний приложения в режиме разработки.
 * Использует фикстуры, поэтому не сканирует реальный профиль пользователя.
 * Запуск: npm run screenshots
 */
const { _electron: electron } = require("playwright-core");
const path = require("node:path");
const fs = require("node:fs");
const { createFixture, removeFixture } = require("./fixtures");

const ROOT = path.resolve(__dirname, "..");
const OUT_DIR = path.join(ROOT, "screenshots");
const VALID_KEY = "LW-CHECKER-242-JDAH-CZXF";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function launchWithFixture(fixture, extraEnv = {}) {
  return electron.launch({
    args: [ROOT],
    cwd: ROOT,
    env: {
      ...process.env,
      LW_CHECKER_TEST_SCAN_ROOT: fixture.root,
      LW_CHECKER_TEST_LOCALAPPDATA: fixture.local,
      LW_CHECKER_TEST_APPDATA: fixture.roaming,
      ...extraEnv,
    },
  });
}

async function closeApp(app) {
  try {
    await Promise.race([app.close(), sleep(3000)]);
  } catch {
    /* уже закрыто */
  }
}

async function captureAuthAndError() {
  const fixture = createFixture("findings");
  const app = await launchWithFixture(fixture, { LW_CHECKER_TEST_STEP_DELAY_MS: "170" });
  try {
    const auth = await app.firstWindow();
    await auth.waitForLoadState("domcontentloaded");
    // В теме Края фон и сцена анимированы постоянно, поэтому ждём завершения
    // только стартовых анимаций появления (у них finite-итерации).
    await auth.waitForFunction(
      () => {
        const intro = document
          .getAnimations()
          .filter((a) => a.effect && a.effect.getTiming().iterations !== Infinity);
        return intro.length > 0 && intro.every((a) => a.playState !== "running");
      },
      null,
      { timeout: 6000 }
    );
    await auth.waitForTimeout(350);

    console.log(
      "AUTH",
      JSON.stringify(
        await auth.evaluate(() => ({
          title: document.title,
          url: location.href,
          inputType: document.getElementById("accessKey")?.type,
          viewport: [innerWidth, innerHeight],
          scroll: [document.documentElement.scrollWidth, document.documentElement.scrollHeight],
        }))
      )
    );
    await auth.screenshot({ path: path.join(OUT_DIR, "01-auth.png") });

    // Неверный ключ.
    await auth.fill("#accessKey", "LW-WRONG-KEY");
    await auth.click("#submitBtn");
    await auth.waitForTimeout(620);
    assertInvalid(await auth.textContent("#keyErrorText"));
    await auth.screenshot({ path: path.join(OUT_DIR, "02-auth-error.png") });

    // Верный ключ.
    const mainPromise = app.waitForEvent("window", { timeout: 10000 });
    await auth.fill("#accessKey", VALID_KEY);
    await auth.click("#submitBtn");
    await auth.waitForTimeout(260);
    await auth.screenshot({ path: path.join(OUT_DIR, "02b-auth-success.png") });

    const main = await mainPromise;
    await main.waitForLoadState("domcontentloaded");
    await main.waitForTimeout(1900);

    console.log(
      "MAIN",
      JSON.stringify(
        await main.evaluate(() => {
          const rect = document.getElementById("startCheck")?.getBoundingClientRect();
          return {
            title: document.title,
            viewport: [innerWidth, innerHeight],
            scroll: [document.documentElement.scrollWidth, document.documentElement.scrollHeight],
            buttonCenter: rect ? [Math.round(rect.left + rect.width / 2), Math.round(rect.top + rect.height / 2)] : null,
            buttonSize: rect ? [Math.round(rect.width), Math.round(rect.height)] : null,
          };
        })
      )
    );
    await main.screenshot({ path: path.join(OUT_DIR, "03-main-idle.png") });

    // Запуск проверки.
    await main.click("#startCheck");
    await main.waitForSelector("#scanView:not([hidden])");
    await main.waitForFunction(() => document.querySelectorAll(".feed-line").length >= 3, null, {
      timeout: 10000,
    });
    await main.waitForTimeout(430);
    await main.screenshot({ path: path.join(OUT_DIR, "scan-01-scanning.png") });

    await main.waitForSelector("#errorView:not([hidden])", { timeout: 30000 });
    await main.waitForTimeout(700);
    await main.screenshot({ path: path.join(OUT_DIR, "scan-02-error.png") });

    await main.click("#detailsBtn");
    await main.waitForSelector("#detailsView:not([hidden])");
    await main.waitForTimeout(550);
    await main.screenshot({ path: path.join(OUT_DIR, "scan-03-details.png") });

    await main.click("#backBtn");
    await main.waitForSelector("#errorView:not([hidden])");
    await main.click('[data-win="close"]');
    await sleep(600);
  } finally {
    await closeApp(app);
    removeFixture(fixture);
  }
  console.log("ERROR FLOW SCREENSHOTS OK");
}

function assertInvalid(errorText) {
  if (!/Неверный ключ/.test(errorText || "")) {
    throw new Error(`Ожидалась ошибка неверного ключа, получено: ${errorText}`);
  }
}

async function captureSuccess() {
  const fixture = createFixture("clean");
  const app = await launchWithFixture(fixture);
  try {
    const auth = await app.firstWindow();
    await auth.waitForLoadState("domcontentloaded");
    await auth.waitForTimeout(1700);
    const mainPromise = app.waitForEvent("window", { timeout: 10000 });
    await auth.fill("#accessKey", VALID_KEY);
    await auth.click("#submitBtn");
    const main = await mainPromise;
    await main.waitForLoadState("domcontentloaded");
    await main.waitForTimeout(1700);

    await main.click("#startCheck");
    await main.waitForSelector("#successView:not([hidden])", { timeout: 30000 });
    await main.waitForTimeout(480);
    await main.screenshot({ path: path.join(OUT_DIR, "scan-04-success.png") });
    await main.click('[data-win="close"]');
    await sleep(650);
  } finally {
    await closeApp(app);
    removeFixture(fixture);
  }
  console.log("SUCCESS FLOW SCREENSHOTS OK");
}

(async () => {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  await captureAuthAndError();
  await captureSuccess();
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
