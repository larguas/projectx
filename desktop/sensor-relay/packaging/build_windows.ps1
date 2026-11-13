# P15 — Build emg-agent/ (PyInstaller, onedir) sous Windows.
# Variables : EMG_PRODUCT_NAME (défaut « EMG Agent »).
# Suite : packaging/sign_windows.ps1 puis packaging/installer_windows.ps1.
$ErrorActionPreference = "Stop"
Set-Location (Join-Path $PSScriptRoot "..")

if ($env:OS -ne "Windows_NT") {
    Write-Error "build_windows.ps1 : à exécuter sous Windows uniquement."
}

$ProductName = ${env:EMG_PRODUCT_NAME}
if (-not $ProductName) { $ProductName = "EMG Agent" }
$Version = uv run python -c 'import tomllib; print(tomllib.load(open("pyproject.toml", "rb"))["project"]["version"])'

Write-Host "Build : $ProductName v$Version (Windows, onedir)"

# 1. PyInstaller (spec Windows : UI statique, schéma de protocole, profils).
Remove-Item -Recurse -Force build, dist/emg-agent -ErrorAction SilentlyContinue
uv run --with pyinstaller>=6.10 python -m PyInstaller `
    --distpath dist --workpath build packaging/emg-agent-win.spec

# 2. Icône si fournie (sinon icône Python par défaut).
if (Test-Path packaging\app.ico) {
    Write-Host "Icône : packaging\app.ico (à intégrer à la spec si besoin)."
}

Write-Host "OK : dist\emg-agent\ — suite : sign_windows.ps1, installer_windows.ps1."
