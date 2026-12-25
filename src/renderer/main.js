(() => {
  "use strict";

  const api = window.lw;
  const app = document.getElementById("app");

  const views = {
    scanning: document.getElementById("scanView"),
    error: document.getElementById("errorView"),
    details: document.getElementById("detailsView"),
    success: document.getElementById("successView"),
    programs: document.getElementById("programsView"),
    programresult: document.getElementById("programResultView"),
  };

  const startBtn = document.getElementById("startCheck");
  const programsBtn = document.getElementById("programsBtn");
  const topbarPage = document.getElementById("topbarPage");

  // Сканирование
  const scanProgress = document.getElementById("scanProgress");
  const scanProgressFill = document.getElementById("scanProgressFill");
  const scanPercent = document.getElementById("scanPercent");
  const scanPhaseLabel = document.getElementById("scanPhaseLabel");
  const scanTitle = document.getElementById("scanTitle");
  const scanSub = document.getElementById("scanSub");
  const scanStepText = document.getElementById("scanStepText");
  const scanCounter = document.getElementById("scanCounter");
  const scanFeedLines = document.getElementById("scanFeedLines");

  // ERROR
  const errorWord = document.getElementById("errorWord");
  const errorTitle = document.getElementById("errorTitle");
  const errorSub = document.getElementById("errorSub");
  const errorNote = document.getElementById("errorNote");
  const detailsBtn = document.getElementById("detailsBtn");
  const retryBtn = document.getElementById("retryBtn");
  const errorBackBtn = document.getElementById("errorBackBtn");

  // Подробности
  const detailsCount = document.getElementById("detailsCount");
  const detailsStats = document.getElementById("detailsStats");
  const findingsList = document.getElementById("findingsList");
  const backBtn = document.getElementById("backBtn");

  // SUCCESS
  const autoCloseTimer = document.getElementById("autoCloseTimer");
  const autoCloseFill = document.getElementById("autoCloseFill");
  const successFiles = document.getElementById("successFiles");

  // Дополнительные программы
  const programsGrid = document.getElementById("programsGrid");
  const programsBackBtn = document.getElementById("programsBackBtn");
  const programResultBadge = document.getElementById("programResultBadge");
  const programResultTitle = document.getElementById("programResultTitle");
  const programResultSub = document.getElementById("programResultSub");
  const programResultSummary = document.getElementById("programResultSummary");
  const programResultProgramsBtn = document.getElementById("programResultProgramsBtn");
  const programResultHomeBtn = document.getElementById("programResultHomeBtn");

  const FALLBACK_PROGRAMS = [
    {
      id: "everifying",
      name: "Everifying",
      title: "Аудит JAR-клиентов",
      subtitle: "Метаданные Fabric / Forge / NeoForge и классы чит-клиентов в папках mods",
      badge: "EVERIFYING",
      eta: "~4 сек",
      accent: "orange",
    },
    {
      id: "shellback",
      name: "ShellBack",
      title: "Автозагрузка и недавние файлы",
      subtitle: "Startup, ключи Run/RunOnce и список недавних документов",
      badge: "SHELLBACK",
      eta: "~3 сек",
      accent: "red",
    },
    {
      id: "systeminformer",
      name: "System Informer",
      title: "Процессы и командные строки",
      subtitle: "Запущенные процессы, пути исполняемых файлов и аргументы Java",
      badge: "SYSTEM INFORMER",
      eta: "~2 сек",
      accent: "amber",
    },
    {
      id: "everyfinding",
      name: "Everyfinding",
      title: "Корзина, Temp и OneDrive",
      subtitle: "Следы удалённых и временных чит-файлов в корзине и общих папках",
      badge: "EVERYFINDING",
      eta: "~4 сек",
      accent: "ember",
    },
    {
      id: "journaltrace",
      name: "Journal Trace",
      title: "Журнал запусков и история команд",
      subtitle: "История PowerShell, кэш Win+R (RunMRU) и следы запуска в Prefetch",
      badge: "JOURNAL TRACE",
      eta: "~3 сек",
      accent: "wine",
    },
    {
      id: "ocean",
      name: "Ocean",
      title: "Сеть, hosts и прокси",
      subtitle: "Файл hosts, DNS-кэш и настройки системного прокси",
      badge: "OCEAN",
      eta: "~2 сек",
      accent: "coral",
    },
  ];

  const state = {
    view: "idle",
    scanRunning: false,
    lastPercent: 0,
    lastFeedIndex: 0,
    findings: [],
    stats: null,
    resultSource: null, // null — основная проверка; { type: "program", ... } — доп. программа
    autoCloseMs: 0,
    autoCloseDeadline: 0,
    autoCloseInterval: null,
    unsubscribeProgress: null,
    statsNormalText: "",
    statsResetTimer: null,
    programs: FALLBACK_PROGRAMS,
    programsRendered: false,
    retryAction: null,
  };

  // -------------------------------------------------------------------------
  // Иконки и подписи категорий (статичная разметка, без пользовательских данных)
  // -------------------------------------------------------------------------

  // Пиксельные спрайты-иконки в стиле Края (файлы src/assets/img/icons/*.svg)
  const sprite = (name) =>
    `<img class="sprite" src="../assets/img/icons/${name}.svg" alt="" aria-hidden="true" draggable="false">`;

  const ICONS = {
    browser: sprite("elytra"),
    name: sprite("ender-pearl"),
    version: sprite("obsidian"),
    size: sprite("end-stone"),
    content: sprite("eye-ender"),
    jar: sprite("shulker"),
    exe: sprite("dragon-egg"),
    script: sprite("end-rod"),
    log: sprite("compass"),
    utorrent: sprite("dragon-breath"),
    cpu: sprite("enderman"),
    history: sprite("compass"),
    rocket: sprite("chorus"),
    trash: sprite("ender-chest"),
    search: sprite("eye-ender"),
    waves: sprite("end-portal"),
    external:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13.5 5H19v5.5"/><path d="M19 5l-8.2 8.2"/><path d="M18 14.5v3.2a2.3 2.3 0 01-2.3 2.3H6.3A2.3 2.3 0 014 17.7V8.3A2.3 2.3 0 016.3 6h3.2"/></svg>',
    folder:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 7.5a2 2 0 012-2h4l2 2.3h7a2 2 0 012 2V17a2 2 0 01-2 2h-13a2 2 0 01-2-2V7.5z"/><path d="M9.5 14.5l2.5-2.5 2.5 2.5"/><path d="M12 12v4"/></svg>',
    info:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8.8"/><path d="M12 11v5.2"/><path d="M12 7.6v.2"/></svg>',
    arrowRight:
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 12h14"/><path d="M13 6.5l5.5 5.5-5.5 5.5"/></svg>',
  };

  const PROGRAM_ICONS = {
    everifying: "jar",
    shellback: "rocket",
    systeminformer: "cpu",
    everyfinding: "trash",
    journaltrace: "history",
    ocean: "waves",
  };

  const CATEGORY_META = {
    browser: { label: "Браузер", icon: "browser", tone: "browser" },
    name: { label: "Сигнатура", icon: "name", tone: "" },
    version: { label: "Версия", icon: "version", tone: "" },
    size: { label: "Размер", icon: "size", tone: "" },
    content: { label: "Контент", icon: "content", tone: "" },
    jar: { label: "JAR", icon: "jar", tone: "" },
    exe: { label: "EXE", icon: "exe", tone: "exe" },
    script: { label: "Скрипт", icon: "script", tone: "script" },
    log: { label: "Лог", icon: "log", tone: "" },
    utorrent: { label: "uTorrent", icon: "utorrent", tone: "" },
    network: { label: "Сеть", icon: "browser", tone: "network" },
    process: { label: "Процесс", icon: "cpu", tone: "process" },
    trace: { label: "След", icon: "history", tone: "trace" },
    startup: { label: "Автозапуск", icon: "rocket", tone: "startup" },
    recycle: { label: "Корзина", icon: "trash", tone: "recycle" },
  };

  // -------------------------------------------------------------------------
  // Вспомогательные функции
  // -------------------------------------------------------------------------

  function formatNumber(n) {
    return String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  }

  function plural(n, one, few, many) {
    const mod10 = n % 10;
    const mod100 = n % 100;
    if (mod10 === 1 && mod100 !== 11) return one;
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
    return many;
  }

  function shortenPath(value, max = 92) {
    const text = String(value || "");
    if (text.length <= max) return text;
    const head = Math.ceil((max - 1) * 0.42);
    const tail = max - 1 - head;
    return `${text.slice(0, head)}…${text.slice(-tail)}`;
  }

  function formatSeconds(totalSeconds) {
    const sec = Math.max(0, Math.floor(totalSeconds));
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }

  function statsSummary() {
    const st = state.stats || {};
    if (state.resultSource && state.resultSource.type === "program") {
      const parts = [state.resultSource.name];
      if (st.programSummary) parts.push(st.programSummary);
      if (st.durationMs) parts.push(`${(st.durationMs / 1000).toFixed(1).replace(".", ",")} с`);
      return parts.join(" · ");
    }
    const parts = [`Проверено файлов: ${formatNumber(st.files || 0)}`];
    if (st.dirs) parts.push(`папок: ${formatNumber(st.dirs)}`);
    if (st.durationMs) parts.push(`${(st.durationMs / 1000).toFixed(1).replace(".", ",")} с`);
    let line = parts.join(" · ");
    if (st.truncated) line += " · достигнут лимит области поиска";
    return line;
  }

  function getProgramMeta(id) {
    return state.programs.find((p) => p.id === id) || FALLBACK_PROGRAMS.find((p) => p.id === id) || null;
  }

  // -------------------------------------------------------------------------
  // Переключение экранов
  // -------------------------------------------------------------------------

  const PAGE_LABELS = {
    idle: "Панель проверки",
    scanning: "Проверка",
    error: "Результат проверки",
    details: "Подробности",
    success: "Проверка завершена",
    programs: "Доп. программы",
    programresult: "Результат модуля",
  };

  function setView(name) {
    if (state.view === "success" && name !== "success" && state.autoCloseInterval) {
      clearInterval(state.autoCloseInterval);
      state.autoCloseInterval = null;
    }
    state.view = name;
    app.dataset.view = name;
    for (const [key, element] of Object.entries(views)) {
      if (element) element.hidden = key !== name;
    }
    if (topbarPage) topbarPage.textContent = PAGE_LABELS[name] || "Панель проверки";
  }

  // -------------------------------------------------------------------------
  // Экран сканирования (общий для проверки и доп. программ)
  // -------------------------------------------------------------------------

  function resetScanUi() {
    state.lastPercent = 0;
    state.lastFeedIndex = 0;

    scanProgressFill.style.width = "0%";
    scanPercent.textContent = "0%";
    scanProgress.setAttribute("aria-valuenow", "0");
    scanPhaseLabel.textContent = "ПОДГОТОВКА";
    scanTitle.textContent = "Загрузка верификатора…";
    scanSub.textContent = "Модуль проверки размещается в защищённой временной папке";
    scanStepText.textContent = "Подготовка верификатора";
    scanCounter.textContent = "Верификатор: инициализация…";

    scanFeedLines.replaceChildren();
    const placeholder = document.createElement("div");
    placeholder.className = "scan-feed__placeholder";
    placeholder.id = "scanFeedPlaceholder";
    placeholder.append("Ожидание верификатора");
    const caret = document.createElement("span");
    caret.className = "scan-feed__caret";
    placeholder.append(caret);
    scanFeedLines.append(placeholder);
  }

  function addFeedLine(feed) {
    if (!feed || !feed.preview) return;
    if (feed.index <= state.lastFeedIndex) return;
    state.lastFeedIndex = feed.index;

    const placeholder = document.getElementById("scanFeedPlaceholder");
    if (placeholder) placeholder.remove();

    const line = document.createElement("div");
    line.className = `feed-line${feed.system ? " feed-line--system" : ""}`;

    const idx = document.createElement("span");
    idx.className = "feed-line__idx";
    idx.textContent = String(feed.index).padStart(2, "0");

    const mark = document.createElement("span");
    mark.className = "feed-line__mark";
    mark.textContent = "›";

    const text = document.createElement("span");
    text.className = "feed-line__text";
    text.textContent = feed.preview;
    text.title = `${feed.label || "Сигнатура"}: ${feed.preview}`;

    line.append(idx, mark, text);

    if (feed.system) {
      const tag = document.createElement("span");
      tag.className = "feed-line__tag";
      tag.textContent = "система";
      line.append(tag);
    }

    scanFeedLines.append(line);

    const lines = scanFeedLines.querySelectorAll(".feed-line");
    if (lines.length > 4) lines[0].remove();
  }

  function handleScanProgress(payload) {
    if (!payload || state.view !== "scanning") return;

    const total = Number(payload.totalUnits) || 16;
    const completed = Number(payload.completedUnits) || 0;
    const active = Number(payload.activeFraction) || 0;

    let percent;
    if (payload.phase === "done") {
      percent = 100;
    } else {
      percent = Math.floor(((completed + active) / total) * 100);
    }
    percent = Math.max(state.lastPercent, Math.min(100, Math.max(0, percent)));
    state.lastPercent = percent;

    scanProgressFill.style.width = `${percent}%`;
    scanPercent.textContent = `${percent}%`;
    scanProgress.setAttribute("aria-valuenow", String(percent));

    if (payload.phaseLabel) scanPhaseLabel.textContent = payload.phaseLabel;
    if (payload.title) scanTitle.textContent = payload.title;
    if (payload.subtitle !== undefined) scanSub.textContent = payload.subtitle;
    if (payload.stepText) scanStepText.textContent = payload.stepText;
    if (payload.counter) scanCounter.textContent = payload.counter;
    if (payload.feed) addFeedLine(payload.feed);
  }

  function unsubscribeProgress() {
    if (state.unsubscribeProgress) {
      state.unsubscribeProgress();
      state.unsubscribeProgress = null;
    }
  }

  // -------------------------------------------------------------------------
  // Основная проверка
  // -------------------------------------------------------------------------

  async function startScan() {
    if (state.scanRunning) return;
    state.scanRunning = true;
    state.findings = [];
    state.stats = null;
    state.resultSource = null;
    state.retryAction = () => startScan();

    resetScanUi();
    setView("scanning");
    if (document.activeElement && typeof document.activeElement.blur === "function") {
      document.activeElement.blur();
    }

    unsubscribeProgress();
    state.unsubscribeProgress = api.onScanProgress(handleScanProgress);

    let result;
    try {
      result = await api.startScan();
    } catch {
      result = { ok: false, error: "Не удалось связаться с верификатором. Попробуйте ещё раз." };
    }

    unsubscribeProgress();
    state.scanRunning = false;

    if (!result || !result.ok) {
      showFailure(result && result.error ? result.error : "Не удалось запустить проверку.");
      return;
    }

    state.findings = Array.isArray(result.findings) ? result.findings : [];
    state.stats = result.stats || {};

    if (result.status === "success") {
      showSuccess(result.autoCloseMs || 60000);
    } else {
      showError();
    }
  }

  // -------------------------------------------------------------------------
  // ERROR / возврат в главное меню
  // -------------------------------------------------------------------------

  function showError() {
    const count = state.findings.length;
    const src = state.resultSource;

    setView("error");
    errorWord.textContent = "ERROR";
    errorTitle.textContent = "Обнаружены подозрительные элементы";
    errorSub.textContent = src
      ? `${src.name}: найдено ${count} ${plural(
          count,
          "подозрительный элемент",
          "подозрительных элемента",
          "подозрительных элементов"
        )}. Нажмите «Подробнее», чтобы открыть список.`
      : `Верификатор нашёл ${count} ${plural(
          count,
          "подозрительный элемент",
          "подозрительных элемента",
          "подозрительных элементов"
        )}. Проверьте список и откройте нужные файлы.`;
    errorNote.lastElementChild.textContent =
      "В списке можно открыть каждый подозрительный элемент прямо на компьютере";
    errorNote.hidden = false;
    detailsBtn.hidden = false;
    retryBtn.hidden = true;

    window.setTimeout(() => {
      if (state.view === "error") detailsBtn.focus({ preventScroll: true });
    }, 140);
  }

  function showFailure(message) {
    setView("error");
    errorWord.textContent = "ERROR";
    errorTitle.textContent = "Проверка не завершена";
    errorSub.textContent = message || "Не удалось выполнить проверку. Попробуйте ещё раз.";
    errorNote.hidden = true;
    detailsBtn.hidden = true;
    retryBtn.hidden = false;

    window.setTimeout(() => {
      if (state.view === "error") retryBtn.focus({ preventScroll: true });
    }, 140);
  }

  async function goHome() {
    try {
      await api.resetScan();
    } catch {
      /* ignore */
    }
    unsubscribeProgress();
    state.findings = [];
    state.stats = null;
    state.resultSource = null;
    state.retryAction = null;
    setView("idle");
    window.setTimeout(() => {
      if (state.view === "idle") startBtn.focus({ preventScroll: true });
    }, 120);
  }

  // -------------------------------------------------------------------------
  // Подробности
  // -------------------------------------------------------------------------

  function createFindingElement(finding, index = 0) {
    const meta = CATEGORY_META[finding.category] || CATEGORY_META.name;
    const actionType = finding.action && finding.action.type;
    const isUrl = actionType === "open-url";
    const isInfo = actionType === "info";

    const button = document.createElement("button");
    button.type = "button";
    button.className = "finding";
    button.dataset.findingId = finding.id;
    button.style.setProperty("--i", String(Math.min(index, 14)));
    button.setAttribute("role", "listitem");
    button.title = isUrl
      ? "Открыть в обнаруженном браузере"
      : isInfo
        ? "Запись журнала или реестра — подробности в описании"
        : "Показать элемент в проводнике";

    const icon = document.createElement("span");
    icon.className = "finding__icon";
    if (meta.tone) icon.dataset.tone = meta.tone;
    icon.innerHTML = ICONS[meta.icon] || ICONS.name;

    const body = document.createElement("span");
    body.className = "finding__body";

    const top = document.createElement("span");
    top.className = "finding__top";

    const badge = document.createElement("span");
    badge.className = "finding__badge";
    badge.textContent = meta.label;

    const title = document.createElement("span");
    title.className = "finding__title";
    title.textContent = finding.title || "Подозрительный элемент";

    top.append(badge, title);

    const detail = document.createElement("span");
    detail.className = "finding__detail";
    detail.textContent = finding.detail || "";
    detail.title = finding.detail || "";

    const path = document.createElement("span");
    path.className = "finding__path";
    path.textContent = shortenPath(finding.path);
    path.title = String(finding.path || "");

    body.append(top, detail, path);

    const action = document.createElement("span");
    action.className = "finding__action";
    action.setAttribute("aria-hidden", "true");
    action.innerHTML = isUrl ? ICONS.external : isInfo ? ICONS.info : ICONS.folder;

    button.append(icon, body, action);

    button.addEventListener("click", async () => {
      try {
        const response = await api.openFinding(finding.id);
        if (!response || !response.ok) {
          showDetailsNotice(
            response && response.error ? response.error : "Не удалось открыть элемент"
          );
        } else if (response.type === "info" && response.message) {
          showDetailsNotice(response.message);
        }
      } catch {
        showDetailsNotice("Не удалось открыть элемент");
      }
    });

    return button;
  }

  function showDetailsNotice(message) {
    detailsStats.textContent = message;
    detailsStats.classList.add("is-warn");
    if (state.statsResetTimer) clearTimeout(state.statsResetTimer);
    state.statsResetTimer = window.setTimeout(() => {
      if (state.view === "details") {
        detailsStats.textContent = state.statsNormalText;
        detailsStats.classList.remove("is-warn");
      }
    }, 3000);
  }

  function showDetails() {
    if (!state.findings.length) return;

    setView("details");
    detailsCount.textContent = String(state.findings.length);
    state.statsNormalText = statsSummary();
    detailsStats.textContent = state.statsNormalText;
    detailsStats.classList.remove("is-warn");

    const fragment = document.createDocumentFragment();
    state.findings.forEach((finding, index) => fragment.append(createFindingElement(finding, index)));
    findingsList.replaceChildren(fragment);
    findingsList.scrollTop = 0;

    window.setTimeout(() => {
      if (state.view === "details") backBtn.focus({ preventScroll: true });
    }, 120);
  }

  // -------------------------------------------------------------------------
  // SUCCESS и таймер автозакрытия
  // -------------------------------------------------------------------------

  function updateAutoClose() {
    if (state.view !== "success") return;
    const remaining = Math.max(0, state.autoCloseDeadline - performance.now());
    const total = state.autoCloseMs || 1;
    const ratio = Math.max(0, Math.min(1, remaining / total));

    autoCloseFill.style.width = `${(ratio * 100).toFixed(1)}%`;

    if (remaining <= 0) {
      autoCloseTimer.textContent = "закрытие…";
    } else {
      autoCloseTimer.textContent = formatSeconds(Math.ceil(remaining / 1000));
    }
  }

  function showSuccess(autoCloseMs) {
    setView("success");

    const st = state.stats || {};
    successFiles.textContent = formatNumber(st.files || 0);

    state.autoCloseMs = Number(autoCloseMs) > 0 ? Number(autoCloseMs) : 60000;
    state.autoCloseDeadline = performance.now() + state.autoCloseMs;

    if (state.autoCloseInterval) clearInterval(state.autoCloseInterval);
    updateAutoClose();
    state.autoCloseInterval = window.setInterval(updateAutoClose, 200);
  }

  // -------------------------------------------------------------------------
  // Дополнительные программы
  // -------------------------------------------------------------------------

  async function loadPrograms() {
    try {
      const list = await api.listPrograms();
      if (Array.isArray(list) && list.length) state.programs = list;
    } catch {
      state.programs = FALLBACK_PROGRAMS;
    }
  }

  function renderPrograms() {
    if (state.programsRendered) return;
    state.programsRendered = true;
    const fragment = document.createDocumentFragment();
    state.programs.forEach((program, index) => {
      const card = document.createElement("button");
      card.type = "button";
      card.className = "program-card";
      card.dataset.programId = program.id;
      card.style.setProperty("--i", String(index));
      if (program.accent) card.dataset.accent = program.accent;
      card.title = `Запустить ${program.name}`;

      const top = document.createElement("span");
      top.className = "program-card__top";

      const icon = document.createElement("span");
      icon.className = "program-card__icon";
      icon.setAttribute("aria-hidden", "true");
      icon.innerHTML = ICONS[PROGRAM_ICONS[program.id] || "search"];

      const eta = document.createElement("span");
      eta.className = "program-card__eta";
      eta.textContent = program.eta || "~3 сек";

      top.append(icon, eta);

      const name = document.createElement("span");
      name.className = "program-card__name";
      name.textContent = program.name;

      const desc = document.createElement("span");
      desc.className = "program-card__desc";
      desc.textContent = `${program.title}. ${program.subtitle || ""}`.trim();

      const run = document.createElement("span");
      run.className = "program-card__run";
      run.append("Запустить");
      const runIcon = document.createElement("span");
      runIcon.setAttribute("aria-hidden", "true");
      runIcon.innerHTML = ICONS.arrowRight;
      run.append(runIcon);

      card.append(top, name, desc, run);
      card.addEventListener("click", () => runProgramById(program.id));
      fragment.append(card);
    });
    programsGrid.replaceChildren(fragment);
  }

  async function openPrograms() {
    await loadPrograms();
    renderPrograms();
    setView("programs");
    window.setTimeout(() => {
      if (state.view !== "programs") return;
      const first = programsGrid.querySelector(".program-card");
      if (first) first.focus({ preventScroll: true });
    }, 120);
  }

  async function runProgramById(programId) {
    if (state.scanRunning) return;
    const meta = getProgramMeta(programId) || { id: programId, name: programId, title: "", badge: String(programId).toUpperCase() };

    state.scanRunning = true;
    state.findings = [];
    state.stats = null;
    state.resultSource = {
      type: "program",
      id: meta.id,
      name: meta.name,
      title: meta.title,
      badge: meta.badge || meta.name.toUpperCase(),
    };
    state.retryAction = () => runProgramById(meta.id);

    resetScanUi();
    // Для доп. программ не показываем текст про верификатор до первого progress-события.
    scanTitle.textContent = `${meta.name}: подготовка…`;
    scanSub.textContent = meta.title;
    scanPhaseLabel.textContent = meta.badge || meta.name.toUpperCase();
    scanStepText.textContent = `${meta.name} · запуск`;
    scanCounter.textContent = `${meta.name}: инициализация…`;
    setView("scanning");
    if (document.activeElement && typeof document.activeElement.blur === "function") {
      document.activeElement.blur();
    }

    unsubscribeProgress();
    state.unsubscribeProgress = api.onScanProgress(handleScanProgress);

    let result;
    try {
      result = await api.runProgram(meta.id);
    } catch {
      result = { ok: false, error: "Не удалось запустить программу. Попробуйте ещё раз." };
    }

    unsubscribeProgress();
    state.scanRunning = false;

    if (!result || !result.ok) {
      showFailure(result && result.error ? result.error : "Не удалось выполнить программу.");
      return;
    }

    state.findings = Array.isArray(result.findings) ? result.findings : [];
    state.stats = {
      ...(result.stats || {}),
      programSummary: result.summary || "",
      programName: result.programName || meta.name,
      programTitle: result.title || meta.title,
    };
    state.resultSource = {
      type: "program",
      id: result.programId || meta.id,
      name: result.programName || meta.name,
      title: result.title || meta.title,
      badge: meta.badge || meta.name.toUpperCase(),
    };

    if (result.status === "error") {
      showError();
    } else {
      showProgramResult(result, meta);
    }
  }

  function showProgramResult(result, meta) {
    setView("programresult");
    const name = result.programName || meta.name;
    programResultBadge.textContent = meta.badge || name.toUpperCase();
    programResultTitle.textContent = `${name}: проверка завершена`;
    programResultSub.textContent = `${meta.title}. Подозрительных элементов не найдено.`;
    programResultSummary.textContent =
      result.summary || "Совпадений с сигнатурами чит-клиентов не обнаружено.";

    window.setTimeout(() => {
      if (state.view === "programresult") programResultProgramsBtn.focus({ preventScroll: true });
    }, 140);
  }

  // -------------------------------------------------------------------------
  // События
  // -------------------------------------------------------------------------

  startBtn.addEventListener("click", () => {
    startScan();
  });

  programsBtn.addEventListener("click", () => {
    openPrograms();
  });

  programsBackBtn.addEventListener("click", () => {
    goHome();
  });

  programResultProgramsBtn.addEventListener("click", () => {
    openPrograms();
  });

  programResultHomeBtn.addEventListener("click", () => {
    goHome();
  });

  detailsBtn.addEventListener("click", () => {
    showDetails();
  });

  backBtn.addEventListener("click", () => {
    showError();
  });

  errorBackBtn.addEventListener("click", () => {
    goHome();
  });

  retryBtn.addEventListener("click", () => {
    if (typeof state.retryAction === "function") state.retryAction();
    else startScan();
  });

  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    if (state.view === "details") {
      event.preventDefault();
      showError();
    } else if (state.view === "programs" || state.view === "programresult") {
      event.preventDefault();
      goHome();
    } else if (state.view === "error") {
      event.preventDefault();
      goHome();
    }
  });

  // Прогреваем список программ, чтобы карточки открывались без задержки.
  loadPrograms();
})();
