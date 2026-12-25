# Копирует готовый одиночный portable-EXE (dist\LW Checker.exe) на рабочий стол.
# Сам EXE при первом запуске сам распаковывает приложение в
# %LOCALAPPDATA%\Programs\LW Checker\app-<id>, поэтому отдельная установка не нужна.
# Запуск из папки LW-Checker: powershell -ExecutionPolicy Bypass -File scripts\install-desktop.ps1

$ErrorActionPreference = "Stop"

$projectRoot = Split-Path -Parent $PSScriptRoot
$singleExe = Join-Path $projectRoot "dist\LW Checker.exe"
$desktop = [Environment]::GetFolderPath("Desktop")
$desktopExe = Join-Path $desktop "LW Checker.exe"

if (-not (Test-Path -LiteralPath $singleExe)) {
    throw "Не найдена одиночная сборка: $singleExe. Сначала выполните: npm run pack:single"
}

Copy-Item -LiteralPath $singleExe -Destination $desktopExe -Force

Write-Host "Готовый EXE скопирован на рабочий стол: $desktopExe"
Write-Host "При первом запуске он сам распакует приложение в %LOCALAPPDATA%\Programs\LW Checker."
