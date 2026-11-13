# P15 — Rendu + compilation de l'installateur Inno Setup.
# Prérequis : dist\emg-agent\ (build_windows.ps1) et Inno Setup 6 (ISCC dans le
# PATH, ex. "C:\Program Files (x86)\Inno Setup 6\ISCC.exe"). Sans ISCC, le
# script rend le .iss et s'arrête avec une instruction.
$ErrorActionPreference = "Stop"
Set-Location (Join-Path $PSScriptRoot "..")

if ($env:OS -ne "Windows_NT") {
    Write-Error "installer_windows.ps1 : à exécuter sous Windows uniquement."
}

$ProductName = ${env:EMG_PRODUCT_NAME}
if (-not $ProductName) { $ProductName = "EMG Agent" }
$Version = uv run python -c 'import tomllib; print(tomllib.load(open("pyproject.toml", "rb"))["project"]["version"])'

if (-not (Test-Path dist\emg-agent)) {
    Write-Error "dist\emg-agent introuvable : lancer d'abord build_windows.ps1."
}

# Rendu du template (@VERSION@ / @PRODUCT_NAME@).
$Iss = Get-Content packaging\installer.iss -Raw `
    -replace "@VERSION@", $Version -replace "@PRODUCT_NAME@", [regex]::Escape($ProductName)
Set-Content -Path packaging\installer.rendered.iss -Value $Iss -Encoding UTF8

$iscc = Get-Command ISCC.exe -ErrorAction SilentlyContinue
if (-not $iscc) {
    Write-Warning "ISCC introuvable : installer.rendered.iss rendu — compiler avec Inno Setup 6."
    exit 0
}

& ISCC.exe packaging\installer.rendered.iss
if ($LASTEXITCODE -ne 0) { Write-Error "ISCC a échoué" }
Write-Host "OK : Output\emg-agent-setup-$Version.exe"
