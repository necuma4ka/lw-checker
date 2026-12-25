<#
.SYNOPSIS
    Красивая загрузка и запуск LW Checker через Windows PowerShell без установки.

.DESCRIPTION
    Скачивает одиночный LW Checker.exe во временную папку с прогресс-баром,
    проверяет SHA-256 и сразу запускает чекер, после чего окно PowerShell
    автоматически закрывается. Постоянный EXE на диск не сохраняется, а после
    закрытия окна LW Checker все временные файлы (включая распакованное
    приложение и сам скачанный EXE) удаляются.

    Вариант 1 (скрипт лежит на сайте/GitHub, одна короткая команда у пользователя):
        powershell -NoProfile -ExecutionPolicy Bypass -Command "irm https://ВАШ_САЙТ/install.ps1 | iex"

    Для этого впишите ссылку на EXE в $DefaultExeUrl ниже и выложите этот скрипт рядом.

    Вариант 2 (локальный запуск с параметрами):
        powershell -NoProfile -ExecutionPolicy Bypass -File .\install-from-web.ps1 -Url "https://example.com/LWChecker.exe"

.PARAMETER Url
    Прямая HTTPS-ссылка на одиночный LW Checker.exe (переопределяет $DefaultExeUrl).

.PARAMETER Sha256
    Ожидаемый SHA-256 файла. Если не указан — берётся $DefaultSha256; пустая строка "" отключает проверку.

.PARAMETER NoLaunch
    Только скачать и проверить файл (для теста), не запускать чекер.
#>
param(
    [string]$Url = "",
    [string]$Sha256 = "__DEFAULT__",
    [switch]$NoLaunch
)

# ======================= НАСТРОЙКИ РАЗМЕЩЕНИЯ =======================
# Прямая HTTPS-ссылка на одиночный LW Checker.exe.
# Пример GitHub Releases (всегда последняя версия):
#   https://github.com/ВАШ_АККАУНТ/ВАШ_РЕПОЗИТОРИЙ/releases/latest/download/LWChecker.exe
$script:DefaultExeUrl = "https://github.com/necuma4ka/lw-checker/releases/latest/download/LWChecker.exe"

# SHA-256 текущей сборки. Меняется после каждой пересборки LW Checker.exe.
# Пустая строка "" — не проверять хэш.
$script:DefaultSha256 = "4AD66D93AA8BDFD40973F2F4BDC70D8E76297CDD660E93400A04AFCCB29CD867"
# ===================================================================

$ErrorActionPreference = "Stop"
$script:FromIex = [string]::IsNullOrEmpty($PSScriptRoot)
$script:ExitCode = 0
$setupDir = $null
$tempExe = $null
$launched = $false

if ($Url) { $script:TargetUrl = $Url } else { $script:TargetUrl = $script:DefaultExeUrl }
if ($Sha256 -eq "__DEFAULT__") { $script:TargetHash = $script:DefaultSha256 } else { $script:TargetHash = $Sha256 }

# TLS 1.2 для Windows PowerShell 5.1 (GitHub и большинство хостингов).
try {
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
}
catch { }

function Write-Banner {
    $lines = @(
        '█     █   █   ████ █   █ ████ ████ █   █ ████ ████ ',
        '█     █   █   █    █   █ █    █    █  █  █    █   █',
        '█     █ █ █   █    █████ ███  █    ███   ███  ████ ',
        '█     █ █ █   █    █   █ █    █    █  █  █    █  █ ',
        '█████  █ █    ████ █   █ ████ ████ █   █ ████ █   █'
    )
    $colors = @('DarkMagenta', 'Magenta', 'Cyan', 'Magenta', 'DarkCyan')
    Write-Host ''
    for ($i = 0; $i -lt $lines.Count; $i++) {
        Write-Host ('  ' + $lines[$i]) -ForegroundColor $colors[$i]
    }
    Write-Host ''
    Write-Host '          Проверка игроков Minecraft на читы' -ForegroundColor White
    Write-Host '          Запуск через Windows PowerShell без установки' -ForegroundColor DarkGray
    Write-Host ''
    Write-Host ('  ' + ('─' * 51)) -ForegroundColor DarkGray
    Write-Host ''
}

function Write-Step {
    param([string]$Number, [string]$Text)
    Write-Host "  $Number  " -ForegroundColor Cyan -NoNewline
    Write-Host $Text -ForegroundColor White
    Write-Host ''
}

function Show-DownloadProgress {
    param(
        [long]$Done,
        [long]$Total,
        [double]$ElapsedSeconds,
        [int]$Width = 26
    )

    $mb = 1MB
    $doneMb = $Done / $mb
    $speed = 0.0
    if ($ElapsedSeconds -gt 0.001) { $speed = $doneMb / $ElapsedSeconds }

    Write-Host "`r  " -NoNewline
    if ($Total -gt 0) {
        $ratio = [Math]::Min(1.0, $Done / [double]$Total)
        $filled = [int][Math]::Floor($ratio * $Width)
        $empty = $Width - $filled
        $pct = [int][Math]::Floor($ratio * 100)
        $totalMb = $Total / $mb

        Write-Host ('█' * $filled) -ForegroundColor Magenta -NoNewline
        Write-Host ('░' * $empty) -ForegroundColor DarkGray -NoNewline
        Write-Host ("  {0,3}%  " -f $pct) -ForegroundColor White -NoNewline
        Write-Host ("{0,5:N1} / {1:N1} МБ" -f $doneMb, $totalMb) -ForegroundColor Gray -NoNewline
        Write-Host ("  {0,4:N1} МБ/с   " -f $speed) -ForegroundColor DarkGray -NoNewline
    }
    else {
        Write-Host ('░' * $Width) -ForegroundColor DarkGray -NoNewline
        Write-Host ("  {0,5:N1} МБ  {1,4:N1} МБ/с   " -f $doneMb, $speed) -ForegroundColor Gray -NoNewline
    }
}

function Save-FileWithProgress {
    param([string]$SourceUrl, [string]$Destination)

    $request = [System.Net.HttpWebRequest]::Create($SourceUrl)
    $request.UserAgent = 'LWChecker-Installer/1.0'
    $request.Timeout = 30000
    $request.ReadWriteTimeout = 60000
    $request.AllowAutoRedirect = $true

    $response = $request.GetResponse()
    try {
        $total = [long]$response.ContentLength
        if ($total -le 0) { $total = -1 }

        $stream = $response.GetResponseStream()
        $file = [System.IO.File]::Open($Destination, [System.IO.FileMode]::Create, [System.IO.FileAccess]::Write, [System.IO.FileShare]::None)
        try {
            $buffer = New-Object byte[] 131072
            [long]$done = 0
            $watch = [System.Diagnostics.Stopwatch]::StartNew()
            $lastDraw = -1000

            while (($read = $stream.Read($buffer, 0, $buffer.Length)) -gt 0) {
                $file.Write($buffer, 0, $read)
                $done += $read
                $now = $watch.ElapsedMilliseconds
                if (($now - $lastDraw) -ge 110) {
                    Show-DownloadProgress -Done $done -Total $total -ElapsedSeconds $watch.Elapsed.TotalSeconds
                    $lastDraw = $now
                }
            }

            Show-DownloadProgress -Done $done -Total $total -ElapsedSeconds $watch.Elapsed.TotalSeconds
            Write-Host ''
            $watch.Stop()

            if ($total -gt 0 -and $done -ne $total) {
                throw "Загрузка прервана: получено $done из $total байт."
            }
            if ($done -lt 1024) {
                throw "Сервер вернул пустой файл."
            }
        }
        finally {
            $file.Close()
            $stream.Close()
        }
    }
    finally {
        $response.Close()
    }
}

try {
    Write-Banner

    if (-not $script:TargetUrl -or $script:TargetUrl -match 'ВАШ_АККАУНТ|example\.com') {
        throw "Не указана ссылка на LW Checker.exe. Впишите её в `$DefaultExeUrl в начале скрипта или передайте параметр -Url."
    }

    # Скачиваем в уникальную временную папку: постоянный EXE на диск не сохраняется.
    $setupDir = Join-Path $env:TEMP ('lw-checker-setup-' + [Guid]::NewGuid().ToString('N').Substring(0, 8))
    New-Item -ItemType Directory -Force -Path $setupDir | Out-Null
    $tempExe = Join-Path $setupDir 'LWChecker.exe'

    Write-Step '1/3' 'Загрузка LW Checker'
    Write-Host "       $($script:TargetUrl)" -ForegroundColor DarkGray
    Write-Host ''
    Save-FileWithProgress -SourceUrl $script:TargetUrl -Destination $tempExe
    Write-Host ''

    Write-Host ''
    Write-Step '2/3' 'Проверка целостности'
    if ($script:TargetHash) {
        $expected = $script:TargetHash.Trim().ToUpperInvariant()
        $actual = (Get-FileHash -LiteralPath $tempExe -Algorithm SHA256).Hash.ToUpperInvariant()
        if ($actual -ne $expected) {
            throw "SHA-256 не совпадает. Ожидался $expected, получен $actual."
        }
        Write-Host '       [OK] SHA-256 подтверждён' -ForegroundColor Green
        Write-Host ''
    }
    else {
        Write-Host '       [--] Проверка хэша отключена' -ForegroundColor DarkGray
        Write-Host ''
    }

    Write-Step '3/3' 'Запуск'
    if ($NoLaunch) {
        Write-Host '       [OK] Файл скачан и проверен. Запуск отключён (-NoLaunch), временный файл удалён.' -ForegroundColor Green
        Write-Host ''
    }
    else {
        Write-Host '       Запускаю LW Checker во временной папке…' -ForegroundColor Gray
        Write-Host '       Постоянный EXE не создаётся, окно PowerShell сейчас закроется.' -ForegroundColor DarkGray

        $oldEphemeral = $env:LW_CHECKER_EPHEMERAL
        $env:LW_CHECKER_EPHEMERAL = '1'
        try {
            Start-Process -FilePath $tempExe | Out-Null
            $launched = $true
        }
        finally {
            if ($null -eq $oldEphemeral) {
                Remove-Item Env:\LW_CHECKER_EPHEMERAL -ErrorAction SilentlyContinue
            }
            else {
                $env:LW_CHECKER_EPHEMERAL = $oldEphemeral
            }
        }

        Write-Host ''
        Write-Host '  LW Checker запущен. Закрываю PowerShell…' -ForegroundColor Green
        Write-Host '  После закрытия окна чекера все временные файлы удалятся автоматически.' -ForegroundColor DarkGray
        Write-Host ''
    }
}
catch {
    $message = $_.Exception.Message
    if ($_.Exception -is [System.Net.WebException] -and $_.Exception.Response) {
        $code = [int]$_.Exception.Response.StatusCode
        $message = "сервер вернул код $code. Проверьте ссылку на файл."
    }
    Write-Host ''
    Write-Host "  Ошибка: $message" -ForegroundColor Red
    Write-Host '  Проверьте ссылку и подключение к интернету, затем попробуйте ещё раз.' -ForegroundColor DarkGray
    Write-Host ''
    $script:ExitCode = 1
}
finally {
    # Если запуск не состоялся (ошибка или -NoLaunch) — сразу убираем временную
    # папку. После успешного запуска её удалит сам лаунчер, когда закроют чекер.
    if (-not $launched -and $setupDir -and (Test-Path -LiteralPath $setupDir)) {
        for ($attempt = 0; $attempt -lt 10; $attempt++) {
            try {
                Remove-Item -LiteralPath $setupDir -Recurse -Force -ErrorAction Stop
                break
            }
            catch {
                Start-Sleep -Milliseconds 250
            }
        }
    }
}

if (-not $script:FromIex) {
    exit $script:ExitCode
}
