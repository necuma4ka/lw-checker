/**
 * Модульный тест скрытого верификатора на детерминированных фикстурах.
 * Запуск: node scripts/test-verifier.js
 */
const assert = require("node:assert/strict");
const path = require("node:path");
const { fork } = require("node:child_process");
const { SCAN_STEPS, TOTAL_UNITS } = require("../src/shared/signatures");
const { createFixture, removeFixture } = require("./fixtures");

const WORKER = path.join(__dirname, "..", "src", "verifier", "verifier.js");

function runScan(fixture) {
  return new Promise((resolve, reject) => {
    const child = fork(WORKER, [], { stdio: ["ignore", "ignore", "ignore", "ipc"] });
    const results = new Map();
    let readyResolved = false;
    let readyStats = null;
    let feedQueue = Promise.resolve();
    let currentReject = null;

    const timeout = setTimeout(() => {
      try {
        child.kill();
      } catch {}
      reject(new Error("Таймаут теста верификатора"));
    }, 60000);

    const finish = (error, value) => {
      clearTimeout(timeout);
      try {
        child.send({ type: "shutdown" });
      } catch {}
      try {
        child.kill();
      } catch {}
      if (error) reject(error);
      else resolve(value);
    };

    child.on("message", (message) => {
      if (message.type === "ready") {
        readyResolved = true;
        readyStats = message.stats;
        return;
      }
      if (message.type === "result") {
        const pending = results.get(message.id);
        if (pending) {
          results.delete(message.id);
          pending.resolve(message);
        }
        return;
      }
      if (message.type === "error") {
        const error = new Error(message.message || "Ошибка верификатора");
        if (message.id && results.has(message.id)) {
          results.get(message.id).reject(error);
          results.delete(message.id);
        } else if (!readyResolved) {
          currentReject(error);
        } else {
          currentReject(error);
        }
      }
    });

    child.on("exit", (code) => {
      if (!readyResolved) currentReject(new Error(`Верификатор завершился с кодом ${code}`));
    });

    const sendFeed = (step) =>
      new Promise((res, rej) => {
        results.set(step.id, { resolve: res, reject: rej });
        child.send({ type: "feed", step });
      });

    const readyPromise = new Promise((res, rej) => {
      currentReject = rej;
      child.send({
        type: "init",
        roots: [{ path: fixture.root, label: "Тестовый полигон", role: "test" }],
        localAppData: fixture.local,
        appData: fixture.roaming,
        workDir: path.join(fixture.base, "_work"),
        verifierDir: path.join(fixture.base, "_verifier"),
      });
      const check = () => {
        if (readyResolved) res(readyStats);
        else setTimeout(check, 15);
      };
      check();
    });

    readyPromise
      .then(async (stats) => {
        for (const step of SCAN_STEPS) {
          const result = await sendFeed(step);
          feedQueue = feedQueue.then(() => {
            results.set("collected:" + step.id, result);
          });
          await feedQueue;
        }
        const collected = SCAN_STEPS.map((s) => results.get("collected:" + s.id));
        finish(null, { stats, results: collected, steps: SCAN_STEPS });
      })
      .catch((error) => finish(error));
  });
}

function mergeAll(steps, results) {
  const map = new Map();
  steps.forEach((step, index) => {
    const result = results[index];
    for (const f of result.findings) {
      const key = f.mergeKey || `${f.action.type}:${f.action.path || f.action.url}`;
      let entry = map.get(key);
      if (!entry) {
        entry = { key, path: f.path, action: f.action, priority: 0, reasons: [] };
        map.set(key, entry);
      }
      const sig = `${f.category}|${f.title}|${f.detail}`;
      if (!entry.reasons.some((r) => r.sig === sig)) {
        entry.reasons.push({
          sig,
          category: f.category,
          title: f.title,
          detail: f.detail,
          priority: f.priority,
          corroborateOnly: Boolean(f.corroborateOnly),
        });
      }
    }
  });

  // Как и scan-controller: подтверждающие признаки (размеры, диапазоны EXE/JAR,
  // обычный java -jar) не создают находку без подтверждённого совпадения.
  const out = [];
  for (const entry of map.values()) {
    const confirmed = entry.reasons.filter((r) => !r.corroborateOnly);
    if (!confirmed.length) continue;
    confirmed.sort((a, b) => b.priority - a.priority);
    entry.priority = confirmed[0].priority;
    out.push(entry);
  }
  return out;
}

(async () => {
  const fixtures = [];
  try {
    // ------------------------- ERROR-сценарий -------------------------
    const bad = createFixture("findings");
    fixtures.push(bad);
    const badRun = await runScan(bad);
    const merged = mergeAll(SCAN_STEPS, badRun.results);
    const byPath = new Map(merged.map((m) => [m.path.toLowerCase(), m]));
    const find = (rel) => byPath.get(path.join(bad.root, rel).toLowerCase());
    const reasonsOf = (rel, category) => {
      const entry = find(rel);
      return entry ? entry.reasons.filter((r) => r.category === category) : [];
    };

    console.log("FIXTURE files indexed:", badRun.stats.files, "dirs:", badRun.stats.dirs);
    console.log("TOTAL merged findings:", merged.length);
    for (const m of merged.sort((a, b) => b.priority - a.priority)) {
      console.log(
        `  [${m.priority}] ${m.reasons[0].category.padEnd(8)} ${path.relative(bad.base, m.path)} :: ${m.reasons[0].title}`
      );
    }

    assert.equal(SCAN_STEPS.length, 15, "15 шагов проверки (11 сигнатур + аудит JAR + 3 системных)");
    assert.equal(TOTAL_UNITS, 16, "16 юнитов прогресса");

    // Имена: сильные сигнатуры и точные слабые совпадения.
    assert.ok(find("cheats/Celestial.jar"), "Celestial.jar найден");
    assert.ok(find("cheats/aimbot.txt"), "aimbot.txt найден");
    assert.ok(find("cheats/free.jar"), "free.jar найден как точное совпадение");
    assert.ok(find("cheats/MyCelestialClient.jar"), "MyCelestialClient.jar найден по компактной сигнатуре");
    assert.ok(find("cheats/1.21.11"), "папка версии 1.21.11 найдена");
    assert.ok(find("cheats/26.4"), "папка версии 26.4 найдена");
    assert.match(reasonsOf("cheats/1.21.11", "version")[0].title, /1\.21\.11/);
    assert.match(reasonsOf("cheats/26.4", "version")[0].title, /26\.4/);
    assert.ok(find("launcher/.minecraft/mods/Wurst.jar"), "Wurst.jar найден в mods");
    assert.equal(reasonsOf("cheats/free.jar", "name").length, 1, "free.jar — совпадение имени");
    assert.match(reasonsOf("cheats/free.jar", "name")[0].title, /Точное совпадение/);
    assert.equal(reasonsOf("cheats/Celestial.jar", "name")[0].detail.includes("Celestial"), true);

    // Ложные срабатывания имени: не должно быть.
    assert.equal(find("cheats/freeclient.jar"), undefined, "freeclient.jar не флагуется по weak-токену free");
    assert.equal(find("cheats/1.21.5/config.json"), undefined, "версия 1.21.5 не флагуется");
    assert.equal(find("launcher/.minecraft/versions/26.1/26.1.jar"), undefined, "официальные versions пропущены");
    assert.equal(find("launcher/.minecraft/mods/OptiFine_1.21.11.jar"), undefined, "версия внутри имени мода не флагуется");
    assert.equal(find("cheats/tools/note.txt"), undefined, "папка tools не флагуется как weak-токен");
    assert.equal(find("jars/only-lpng.jar"), undefined, "only-lpng.jar не содержит сигнатур");
    assert.equal(find("scripts/ignore.md"), undefined, "md не входит в ext:txt;cmd;bat");
    assert.equal(find("scripts/clean.txt"), undefined, "clean.txt без java -jar");

    // Размерные сигнатуры — только подтверждение уже найденного чита, не самостоятельный ERROR.
    assert.equal(find("sizes/exact-any.bin"), undefined, "точный размер без читерского контекста не флагуется");
    assert.equal(find("sizes/exact2.bin"), undefined, "exact2.bin без контекста не флагуется");
    assert.equal(find("sizes/not-exact.bin"), undefined, "неточный размер не флагуется");
    assert.equal(find("jars/block4-2263.jar"), undefined, "простой jar 2263 без контекста не флагуется");
    assert.equal(find("jars/block4-skip-2263.txt"), undefined, "блок 4 не применяется к .txt");
    assert.ok(find("cheats/Celestial-2263.jar"), "чит с именем Celestial и точным размером найден");
    assert.match(reasonsOf("cheats/Celestial-2263.jar", "size")[0].title, /2,2 КБ/);
    assert.match(reasonsOf("cheats/Celestial-2263.jar", "name")[0].title, /Celestial/);
    assert.ok(find("cheats/CelestialTool.exe"), "чит CelestialTool.exe найден");
    assert.equal(reasonsOf("cheats/CelestialTool.exe", "exe").length, 1, "диапазон EXE подтверждает находку");
    assert.ok(find("cheats/CelestialBig.jar"), "чит CelestialBig.jar найден");
    assert.equal(reasonsOf("cheats/CelestialBig.jar", "size").length, 1, "диапазон JAR подтверждает находку");

    // Контент 30720.
    assert.equal(reasonsOf("content/exact30720.dat", "content").length, 1, "30720: сигнатура содержимого");
    assert.equal(find("content/other30720.dat"), undefined, "30720 без строк не флагуется");

    // JAR-содержимое.
    assert.match(reasonsOf("jars/modinfo.jar", "jar")[0].title, /l\.png и mcmod\.info/);
    assert.match(reasonsOf("jars/classes-cheat.jar", "jar")[0].title, /net\/java\/s\.class/);

    // Простые EXE/JAR и серверные скрипты не дают ложных срабатываний.
    assert.equal(find("bin/dummy-tool.exe"), undefined, "простой exe 12–25 МБ не флагуется");
    assert.equal(find("bin/small.exe"), undefined, "маленький exe не флагуется");
    assert.equal(find("scripts/run.bat"), undefined, "обычный start.bat с java -jar server.jar не флагуется");
    assert.equal(find("scripts/readme.txt"), undefined, "txt с java -jar без чита не флагуется");
    assert.equal(find("jars/big-16mb.jar"), undefined, "простой jar 15–19 МБ не флагуется");
    assert.equal(find("jars/block4-2263.jar"), undefined, "простой jar точного размера не флагуется");

    // Подтверждённые читы: скрипт запускает чит-JAR, аудит метаданных/классов JAR.
    assert.match(reasonsOf("scripts/cheat-start.bat", "script")[0].title, /celestial\.jar/i);
    assert.match(reasonsOf("mods/meteor-pack.jar", "jar")[0].title, /meteordevelopment\/meteorclient/);
    assert.match(find("mods/meteor-pack.jar").reasons.map((r) => r.detail + " " + r.title).join(" "), /Meteor Client/);
    assert.match(find("mods/renamed-mod.jar").reasons.map((r) => r.title).join(" "), /Метаданные JAR.*Wurst/);
    assert.match(reasonsOf("mods/earth.jar", "jar")[0].title, /me\/earth\/earthhack/);
    assert.equal(find("mods/sodium.jar"), undefined, "легальный Fabric-мод Sodium не флагуется");
    assert.equal(find("mods/viaversion.jar"), undefined, "легальный мод ViaVersion не флагуется");

    // Логи.
    const logPath = path.join(bad.local, "Temp", "JavaLauncher.log").toLowerCase();
    const logReasons = merged
      .filter((m) => m.path.toLowerCase() === logPath)
      .flatMap((m) => m.reasons.filter((r) => r.category === "log"));
    assert.equal(logReasons.length, 2, "лог: ссылка на celestial и -javaagent");
    assert.ok(logReasons.some((r) => r.title.toLowerCase().includes("celestial")));
    assert.ok(logReasons.some((r) => r.title.toLowerCase().includes("-javaagent")));
    const logText = logReasons.map((r) => r.title).join(" ");
    assert.equal(/1\.21\.11\.jar/.test(logText), false, "легитимный version jar в логе не флагуется");
    assert.equal(/authlib-injector/.test(logText), false, "легитимный authlib-injector не флагуется");

    // uTorrent.
    const torrentSettings = path.join(bad.local, "uTorrent", "configs", "settings.dat").toLowerCase();
    const torrentEvil = path.join(bad.local, "uTorrent", "configs", "evil.exe").toLowerCase();
    const torrentNormal = path.join(bad.local, "uTorrent", "configs", "normal.txt").toLowerCase();
    assert.ok(byPath.get(torrentSettings), "настройки uTorrent найдены");
    const torrentText = byPath.get(torrentSettings).reasons.map((r) => `${r.title} ${r.detail}`).join(" ");
    assert.match(torrentText, /LiquidBounce/);
    assert.match(torrentText, /сайт авторизации/);
    assert.equal(/systemdlc/i.test(torrentText), false, "домен авторизации не показывается в тексте находки uTorrent");
    assert.ok(byPath.get(torrentEvil), "исполняемый файл в конфигурации uTorrent найден");
    assert.equal(byPath.get(torrentNormal), undefined, "обычный txt в uTorrent не флагуется");

    // Браузеры.
    const browserEntries = merged.filter((m) => m.reasons.some((r) => r.category === "browser"));
    assert.equal(browserEntries.length, 2, "ровно 2 браузерных профиля с авторизацией (Chrome, Firefox)");
    for (const entry of browserEntries) {
      assert.equal(entry.action.type, "open-url");
      assert.equal(entry.action.url, "https://systemdlc.com/");
    }
    const browserText = browserEntries.map((e) => e.reasons.map((r) => `${r.title} ${r.detail}`).join(" ")).join("\n");
    assert.match(browserText, /Google Chrome.*менеджере паролей.*Player123/s);
    assert.match(browserText, /Google Chrome.*cookie активной авторизации.*auth_session/s);
    assert.match(browserText, /Mozilla Firefox.*auth_token/s);
    assert.equal(/systemdlc/i.test(browserText), false, "домен авторизации не показывается в тексте браузерных находок");
    assert.equal(/Microsoft Edge/.test(browserText), false, "Edge только с аналитикой не флагуется");
    assert.equal(/Opera/.test(browserText), false, "одна гостевая cookie сессии (PHPSESSID) без авторизации не флагуется");

    // ------------------------- SUCCESS-сценарий -------------------------
    const clean = createFixture("clean");
    fixtures.push(clean);
    const cleanRun = await runScan(clean);
    const cleanMerged = mergeAll(SCAN_STEPS, cleanRun.results);
    console.log("CLEAN files indexed:", cleanRun.stats.files, "findings:", cleanMerged.length);
    assert.equal(cleanMerged.length, 0, "чистая фикстура не даёт находок");
    assert.equal(cleanRun.stats.files > 0, true);

    console.log("VERIFIER TESTS OK");
  } finally {
    for (const f of fixtures) removeFixture(f);
  }
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
