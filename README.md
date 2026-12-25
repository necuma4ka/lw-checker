# LW Checker

Десктопное приложение для Windows для проверки игроков Minecraft на читы. Интерфейс оформлен в стиле измерения Край (The End): глубокая фиолетовая ночь с сиянием портала, бирюза эндер-жемчуга, пиксельные иконки (Око Края, эндермен, кристалл Края, шалкер), анимированный звёздный фон и живые сцены с эндерменами, драконом и порталом. Вход по специальному ключу проверяющего, полный цикл проверки и шесть дополнительных программ проверяющего.

## Оформление в стиле Края

- **Палитра.** Глубокий индиго и фиолетовый (`#0a0616`, `#8b5cf6`, `#c4a7ff`), сияние портала (`#d946ef`) и бирюзовые акценты эндер-жемчуга (`#2dd4bf`, `#5eead4`). Успешные экраны — бирюзово-мятные, ошибки — розово-пурпурные, карточки дополнительных программ получили собственные акценты в фиолетово-бирюзовой гамме.
- **Анимированный фон.** `<canvas>` (`src/renderer/background.js`) рисует мерцающие звёзды, восходящие частицы портала и редкие «падающие эндер-жемчуги»; поверх медленно вращаются кольца портала и дрейфуют туманности. Анимация учитывает `prefers-reduced-motion` и останавливается, когда окно скрыто.
- **Живые сцены.** На экране входа — остров Края с обсидиановыми столпами, кристаллами, хорусом, двумя эндерменами и летящим эндер-драконом; главная панель проверки — лаконичная центральная карточка без боковых карточек. У эндерменов мерцают и моргают глаза, кристаллы покачиваются, звёзды переливаются, частицы поднимаются.
- **Иконки.** 17 пиксельных спрайтов 16×16 в `src/assets/img/icons/` (Око Края, эндер-жемчуг, эндермен, кристалл Края и его «тревожная» версия, рама портала, шалкер, яйцо дракона, хорус, стержень Края, элитры, компас, дыхание дракона, обсидиан, камень Края, портал Края, эндер-сундук). Логотип и иконки приложения (`logo.svg`, `icon.svg`, `icon.png`, `icon.ico`) собираются из Ока Края. Пересобрать всё: `npm run icons`.
- **Анимации интерфейса.** Появление панелей и карточек, стаггер-анимация списка находок и карточек доп. программ, свечение и подъём кнопок, шиммер градиентов, вращающийся радар проверки с орбитой, пульсация эмблемы ERROR, круги и орбиты у SUCCESS.

## Как работает основная проверка

1. **Вход.** При запуске открывается окно «Вход для проверяющих». Ключ вводится скрыто (`type=password`, без кнопки показа), проверяется в main-процессе по SHA-256-хешу. Без верного ключа главная панель недоступна.
2. **Запуск.** В главной панели есть две кнопки: **«Начать проверку»** и **«Дополнительные программы»**. После нажатия «Начать проверку» приложение разворачивает скрытый верификатор в `%TEMP%\lw-verifier-XXXXXXXX` (папка с атрибутом Hidden) и запускает его отдельным процессом без окна и консоли.
3. **Последовательный ввод сигнатур.** Верификатору по очереди передаются 11 блоков из задания:
   - два блока имён читов и артефактов;
   - два блока точных размеров файлов (общий и `*.jar`);
   - содержимое файлов ровно 30 720 байт (`clientplayerentity|axisalignedbb`);
   - JAR 21 КБ–10 МБ с `l.png` + `mcmod.info`;
   - JAR 21 КБ–10 МБ с `l.png` + `net/java/s.class` или `net/java/f.class`;
   - `.exe` 12–25 МБ;
   - `.txt` / `.cmd` / `.bat` со строкой `java -jar`;
   - `.jar` 15–19 МБ.
4. **Аудит JAR-клиентов** (внутренний шаг): читаются `fabric.mod.json`, `mods.toml`, `neoforge.mods.toml`, `mcmod.info`, `plugin.yml`, `MANIFEST.MF`; проверяются mod id (`meteor-client`, `wurst`, `liquidbounce`, `thunderhack`, `aoba`, `bleachhack`, `earthhack-fabric`, `baritone`, `impact`, `aristois`, `sigma`, `wolfram`) и пути классов (`net/wurstclient/`, `meteordevelopment/meteorclient/`, `net/ccbluex/liquidbounce/`, `thunder/hack/`, `net/aoba/`, `org/bleachhack/`, `me/earth/earthhack/`).
5. **Системные проверки** (скрытно, без окон и Win+R):
   - `%LOCALAPPDATA%\Temp\JavaLauncher.log` — ссылки на подозрительные JAR/DLL/EXE, `systemdlc.com`, а также `-javaagent`/`-agentlib`/`-agentpath`/`-Xbootclasspath` только вместе с подозрительным файлом в той же строке;
   - `%LOCALAPPDATA%\uTorrent\configs` — имена, содержимое и подозрительные исполняемые файлы;
   - **браузеры** (Chrome, Edge, Brave, Яндекс, Opera, Opera GX, Vivaldi, Firefox и др.) — сохранённые логины, cookie активной авторизации и локальное хранилище сайта авторизации. В интерфейсе сайт называется «сайт авторизации» без технического домена. Пароли не расшифровываются, обычные гостевые cookie сессии не считаются авторизацией.
6. **Результат:**
   - **ERROR** — найдены реальные совпадения. Кнопка **«Подробнее»** открывает список. Клик по файлу/папке открывает проводник с выделением элемента; клик по находке браузера открывает сайт авторизации в обнаруженном браузере и профиле (или в браузере по умолчанию). **Только на экране ERROR слева есть стрелка «В главное меню»** — она сбрасывает проверку и возвращает на главный экран.
   - **SUCCESS** — ничего не найдено. Уведомление с таймером `01:00`: приложение само закрывается и удаляет `%TEMP%\lw-verifier-*` и временные данные.

## Дополнительные программы

Кнопка **«Дополнительные программы»** в главном меню открывает хаб из шести модулей. Все они запускаются скрытно (`windowsHide`), без консоли, Win+R и лишних окон; результаты открываются так же, как в основной проверке, а на экране ERROR доступна стрелка возврата в главное меню.

| Программа | Что проверяет |
| --- | --- |
| **Everifying** | Аудит JAR в папках `mods` лаунчеров (.minecraft, Prism, MultiMC, CurseForge, Modrinth, GDLauncher): метаданные Fabric/Forge/NeoForge, пути классов и имена файлов. |
| **ShellBack** | Автозагрузка: папки Startup пользователя и системы, ключи реестра `Run`/`RunOnce` (HKCU, HKLM, WOW6432Node), недавние документы `Recent`. |
| **System Informer** | Запущенные процессы: имена, пути и командные строки (`Win32_Process`) на совпадения с чит-клиентами и сигнатурами. |
| **Everyfinding** | Корзина (`$Recycle.Bin`, разбор `$I`-файлов с оригинальными именами), `%TEMP%`, OneDrive и общие папки. |
| **Journal Trace** | История PowerShell (`ConsoleHost_history.txt`), кэш Win+R (`RunMRU`), следы запуска в `Prefetch`. |
| **Ocean** | Файл `hosts`, DNS-кэш (`ipconfig /displaydns`) и системный прокси (реестр Internet Settings). |

## Умный поиск и защита от ложных срабатываний

- **Версия вместо `1.16.5`.** Устаревшая сигнатура заменена точным поиском версий начиная с `1.21.11`: `1.21.11+`, `1.22–1.29`, `26.x–39.x`. Сравнение идёт по целому имени без расширения (`OptiFine_1.21.11.jar` не совпадение), служебные `versions`/`libraries` пропускаются.
- **Белый список легальных модов и плагинов.** `ViaVersion`, `ViaBackwards`, `ViaRewind`, `ViaFabric`, `ViaForge`, `ViaProxy`, `ViaLoader`, `ViaMCP`, `ViaFriend`, `WorldEdit`, `ReplayMod`, `Schematica`, `Tweakeroo`, `VoxelMap`, `InvMove`, `ItemScroller`, `InventoryProfilesNext`, `InventoryTotem`, `LibrarianTradeFinder`, `ClientCommands`, `MobHealthBar`, `PlayerHealthIndicators`, `Feather`, `EasyAntiCheat`, `LegacyLauncher`, `SaveSearcher` исключены из списка сигнатур.
- **Общие слова (weak).** `free`, `hack`, `airplane`, `nightmare`, `eternity`, `meteor`, `sigma`, `worldedit` и др. срабатывают только при точном совпадении имени файла с исполняемым/архивным расширением (`.jar`, `.exe`, `.dll`, `.zip`, `.akr`, `.celka`, `.wex`, `.bat`, `.cmd`, `.ps1` и т. п.), поэтому конфиги `airplane.yml`, `eternity.yml`, `nightmare.yml` не создают ERROR.
- **Размеры — только подтверждение.** Блоки 3, 4, 9 и 11 (точные размеры, `.exe` 12–25 МБ, `.jar` 15–19 МБ) больше не вызывают ERROR сами по себе: они добавляются к находке, только если файл уже подтверждён именем, метаданными/классами JAR, сигнатурой содержимого, логом, uTorrent или браузером. Простые `TG.exe`, `ulta-vpn.exe`, `MythicMobs.jar`, `Expansion-bungee.jar` и ассеты `.bundle` не флагуются.
- **Скрипты `java -jar`.** Обычный `start.bat` с `java -jar server.jar` не считается читом. ERROR будет, только если скрипт запускает JAR с именем чит-клиента (например, `celestial.jar`); иначе команда учитывается лишь как дополнение к находке по имени файла.
- **JavaLauncher.log.** Ссылки на файлы проверяются только по сильным сигнатурам; легальные `-javaagent:authlib-injector.jar` и версионные JAR не флагуются.
- **Браузеры.** Учитываются только сохранённый аккаунт, cookie с признаками авторизации (`auth`, `token`, `session`-токены вроде `systemdlc_session`, `next-auth`, `remember`) и локальные ключи авторизации. Одна гостевая cookie (`PHPSESSID`, `laravel_session`) или аналитика (`_ga`, `_ym`, `geo_country`) ошибкой не считается.
- **Расширенный список читов из открытых источников.** Добавлены проверенные названия и идентификаторы: Meteor Client, Wurst, LiquidBounce, ThunderHack, Aoba, BleachHack, 3arthh4ck, Lambda, Nicotine, Boze, CatLean, RusherHack, Future, Phobos, RavenB++, Astolfo, SalHack и др. Источники: GitHub-репозитории Wurst7, Meteor Client, LiquidBounce, ThunderHack-Recode, Aoba-Client, BleachHack, 3arthh4ck-Fabric (их `fabric.mod.json`), каталоги mc-cheats.com, minecrafthackedclients.com, списки ZygoteCode/Minecraft-Lists, AGENTISNUM1/1.16-1.21-client-archive, xiaofeng356/1.21-clients.
- **Где ищем.** Рабочий стол, Загрузки, Документы, `%APPDATA%`, `%LOCALAPPDATA%` (без `Temp`, кэшей браузеров, `node_modules`, `.git`, `libraries`, `.paper-remapped`, игровых `region/entities/playerdata` и т. п.). Индекс: до 80 000 файлов / 25 000 папок / 32 секунды, бюджет распределён по областям (Рабочий стол 24 000, Загрузки 10 000, Документы 14 000, Roaming 16 000, Local 16 000). При превышении в отчёте выводится «достигнут лимит области поиска».

## Запуск

Требуется Node.js 18+ (проверено на Node.js 26).

```powershell
cd LW-Checker
npm install
npm start
```

Готовая portable-сборка: `dist\LW Checker-win32-x64\LW Checker.exe` (ярлык `LW Checker.lnk` в корне проекта).

Одиночный самодостаточный EXE: `dist\LW Checker.exe` (~152 МБ, собирается `npm run pack:single`). Его можно просто открыть на другом ПК без исходников и соседних папок: при первом запуске он распаковывает приложение в `%LOCALAPPDATA%\Programs\LW Checker\app-<id>` и запускает его, а повторные запуски мгновенные. Нужна Windows 10/11 x64.

Установка на рабочий стол (копирует одиночный `dist\LW Checker.exe` на рабочий стол как `LW Checker.exe`):

```powershell
powershell -ExecutionPolicy Bypass -File scripts\install-desktop.ps1
```

## Красивое скачивание через Windows PowerShell (без установки)

Одиночный `LW Checker.exe` собирается в GitHub Actions и публикуется в Releases репозитория [necuma4ka/lw-checker](https://github.com/necuma4ka/lw-checker). Проверяющий выполняет одну короткую команду:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -Command "irm https://raw.githubusercontent.com/necuma4ka/lw-checker/main/install.ps1 | iex"
```

Что происходит:

- скрипт рисует баннер, скачивает EXE в уникальную временную папку `%TEMP%\lw-checker-setup-*` с прогресс-баром (процент, МБ, скорость) и сверяет SHA-256;
- запускает чекер в эфемерном режиме (`LW_CHECKER_EPHEMERAL=1`) и **сразу закрывает окно PowerShell** — ждать, пока закроют чекер, не нужно;
- приложение распаковывается в уникальную временную папку `%TEMP%\lw-checker-run\run-*`, профиль Electron (кэш, cookie) тоже хранится внутри неё; постоянный EXE, ярлык или папка установки на диске не создаются — чекер сразу открывается;
- после закрытия окна LW Checker лаунчер сам удаляет временную папку запуска, профиль Electron, скачанный EXE и его папку `lw-checker-setup-*` (через скрытого помощника PowerShell).

Сборка и публикация: workflow `.github/workflows/build-release.yml` при пуше в `main` запускает `npm ci`, установку Electron, `npm run pack:single`, загружает `LWChecker.exe` и `LWChecker.exe.sha256` в Release `v1.0.0` и коммитит `install.ps1` с актуальным SHA-256. Локально `npm run pack:single` собирает `dist\LW Checker.exe`, `dist\LW Checker.exe.sha256` и `dist\install.ps1` (без BOM — для `irm ... | iex`), а также обновляет `scripts\install-from-web.ps1` (с BOM — для локального запуска через `-File`).

Важно: сервер должен отдавать `install.ps1` как `text/plain; charset=utf-8` (GitHub raw делает это сам). Если хостинг отдаёт файл как octet-stream, используйте универсальную команду:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -Command "iwr https://example.com/install.ps1 -OutFile $env:TEMP\lw-install.ps1 -UseBasicParsing; & $env:TEMP\lw-install.ps1"
```

Локальный запуск скрипта с параметрами (например, для проверки):

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts\install-from-web.ps1 -Url "https://example.com/LWChecker.exe"
```

Флаги: `-Sha256 "<хэш>"` — проверить конкретный хэш, `-Sha256 ""` — отключить проверку, `-NoLaunch` — только скачать и проверить файл (для теста), ничего не запуская; временный файл удаляется. Ссылка должна быть прямой на файл (публичная страница Яндекс.Диска не подойдёт — нужна ссылка из API Диска).

## Ключ проверяющего

Используется специальный ключ из задания. В исходниках хранится только его SHA-256-хеш. Ввод не чувствителен к регистру, пробелы по краям обрезаются.

Чтобы сменить ключ, вычислите его SHA-256 и замените константу `ACCESS_KEY_SHA256` в `src/main/main.js`:

```powershell
node -e "const c=require('crypto'); console.log(c.createHash('sha256').update('НОВЫЙ-КЛЮЧ').digest('hex'))"
```

## Сборка portable-версии

```powershell
npm run pack          # portable-папка dist\LW Checker-win32-x64 (~359 МБ)
npm run pack:single   # + одиночный dist\LW Checker.exe (~152 МБ) и dist\install.ps1
```

Скрипт `scripts/build.js` берёт Electron из `node_modules/electron/dist`, упаковывает `package.json` и папку `src` в `resources/app.asar`, переименовывает исполняемый файл, внедряет новую иконку `src/assets/icon.ico` и метаданные через `rcedit`, а затем включает защитные Electron Fuses (`RunAsNode` и отладочные аргументы отключены, cookie шифруются, загрузка разрешена только из `app.asar`). Результат — в `dist/LW Checker-win32-x64/`.

Скрипт `scripts/build-single.js` сжимает portable-папку в ZIP, компилирует C#-лаунчер (`scripts/single-launcher.cs`) и дописывает архив в конец EXE. При первом запуске лаунчер распаковывает архив в `%LOCALAPPDATA%\Programs\LW Checker\app-<id>` и запускает приложение; старые версии и прежняя установка автоматически подчищаются.

## Антивирусы и VirusTotal

Приложение не подписано коммерческим сертификатом подписи кода, поэтому антивирусы и VirusTotal могут выдавать эвристические ложные срабатывания на незнакомый Electron-бинарник и компактный лаунчер. Что уже сделано для их снижения:

- включены Electron Fuses (нельзя переиспользовать EXE как Node.js, отключены `NODE_OPTIONS` и `--inspect`, загрузка только из `app.asar`);
- из интерфейса и текстов находок убраны технические упоминания домена авторизации;
- лаунчер собирается с манифестом совместимости Windows 10/11, `asInvoker` и обычным запуском через оболочку;
- в сборку не попадают тесты, фикстуры и README.

Полностью исключить ложные срабатывания можно только подписью EXE и лаунчера сертификатом подписи кода (OV/EV) и отправкой отчёта о ложном срабатывании в Microsoft и вендорам из VirusTotal (кнопка «Report false positive» на странице проверки).

## Тесты и скриншоты

```powershell
npm test                  # тесты верификатора на фикстурах + интеграционные тесты UI
npm run screenshots       # скриншоты экранов входа, проверки, ERROR, SUCCESS
npm run test:packaged     # проверка уже собранного EXE (после npm run pack)
```

- `scripts/test-verifier.js` — прогоняет 15 шагов верификатора на фикстурах: имена и версии, размеры (в том числе как подтверждение), содержимое 30 КБ и JAR, метаданные/классы Fabric (Meteor, Wurst, 3arthh4ck), легальные моды Sodium и ViaVersion без ложных срабатываний, скрипты, `JavaLauncher.log`, uTorrent, браузеры (Chrome и Firefox — да; Edge и Opera только с гостевой сессией — нет).
- `scripts/test-app.js` — сквозные сценарии: ERROR → «Подробнее» → клики по находкам → возврат стрелкой в главное меню → повторный запуск; SUCCESS → таймер → автозакрытие; хаб дополнительных программ → Everifying → чистый результат; ERROR от Ocean → «Подробнее» → возврат в меню.
- `scripts/verify-packaged.js` — запускает готовый EXE, проверяет вход, ключ, окно, сворачивание/разворачивание, реальную проверку, ERROR → стрелка в главное меню, хаб из 6 программ и реальный запуск System Informer, закрытие и очистку временных файлов.
- `scripts/capture.js` — делает скриншоты: `01-auth.png`, `02-auth-error.png`, `02b-auth-success.png`, `03-main-idle.png`, `scan-01-scanning.png`, `scan-02-error.png`, `scan-03-details.png`, `scan-04-success.png`. Ждёт завершения только стартовых анимаций появления, так как фоновые анимации Края бесконечны.
- `npm test` дополнительно создаёт `programs-01-hub.png` … `programs-05-error-details.png`.
- `npm run icons` — пересобирает пиксельные спрайты, логотип, `icon.png` и `icon.ico` (`scripts/make-icons.js`); флаг `node scripts/make-icons.js --preview` дополнительно сохраняет контактный лист иконок в `%TEMP%\lw-icons-preview.png`.

> В тестах используются только фикстуры-пустышки с именами/размерами из сигнатур. Реальные читы не загружаются и не создаются. Для UI-тестов дополнительных программ в режиме разработки доступны `LW_CHECKER_TEST_TOOLS_MODE=clean|error`.

## Структура проекта

```text
LW-Checker/
├─ package.json
├─ scripts/
│  ├─ build.js                # сборка portable-версии в dist/
│  ├─ build-single.js         # сборка одиночного dist\LW Checker.exe
│  ├─ single-launcher.cs      # C#-лаунчер одиночного EXE (распаковка при первом запуске)
│  ├─ zip-portable.ps1        # упаковка portable-папки в ZIP
│  ├─ install-from-web.ps1    # скачивание и запуск готового EXE через PowerShell
│  ├─ capture.js              # скриншоты основных экранов
│  ├─ fixtures.js             # генератор тестовых фикстур
│  ├─ make-icons.js           # генератор пиксель-иконок, логотипа, icon.png и icon.ico
│  ├─ test-verifier.js        # тесты верификатора
│  ├─ test-app.js             # интеграционные тесты UI и доп. программ
│  ├─ verify-packaged.js      # проверка собранного EXE
│  ├─ desktop-launcher.manifest # манифест совместимости Windows 10/11 для лаунчера
│  └─ install-desktop.ps1     # копирование готового одиночного EXE на рабочий стол
└─ src/
   ├─ main/
   │  ├─ main.js              # окна, IPC, проверка ключа, безопасность
   │  ├─ preload.js           # contextBridge → window.lw
   │  ├─ scan-controller.js   # скрытый верификатор, прогресс, результаты, автозакрытие
   │  └─ tools-controller.js  # 6 дополнительных программ (Everifying … Ocean)
   ├─ shared/
   │  └─ signatures.js        # блоки сигнатур, доп. список читов, mod id, пакеты, домены
   ├─ verifier/
   │  └─ verifier.js          # скрытый рабочий процесс проверки
   ├─ renderer/
   │  ├─ auth.html / auth.css / auth.js
   │  ├─ main.html / main.css / main.js
   │  ├─ background.js        # анимированный canvas-фон: звёзды, частицы, эндер-жемчуги
   │  └─ base.css / fonts.css / window.js
   └─ assets/                 # логотип и иконки приложения, пиксель-спрайты icons/, шрифты
```

## Использованные материалы

- Шрифты [Manrope](https://fonts.google.com/specimen/Manrope) и [Unbounded](https://fonts.google.com/specimen/Unbounded) (Google Fonts, OFL).
- Пиксельные иконки, логотип-«Око Края», SVG-сцены с эндерменами, драконом и порталом нарисованы специально для проекта (`scripts/make-icons.js`, `auth.html`, `main.html`).

Minecraft — торговая марка Mojang AB / Microsoft. Проект не связан с Mojang AB.
