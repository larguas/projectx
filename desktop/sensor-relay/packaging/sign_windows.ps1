# P15 — Signature du code (signtool) sur dist\emg-agent\.
# Évite SmartScreen et réduit les faux positifs antivirus (docs P15).
# Variables requises : EMG_SIGN_PFX (chemin .pfx), EMG_SIGN_PFX_PASSWORD.
# Variable optionnelle : EMG_SIGN_TIMESTAMP (défaut http://timestamp.digicert.com).
$ErrorActionPreference = "Stop"
Set-Location (Join-Path $PSScriptRoot "..")

if ($env:OS -ne "Windows_NT") {
    Write-Error "sign_windows.ps1 : à exécuter sous Windows uniquement."
}
if (-not $env:EMG_SIGN_PFX) {
    Write-Warning "EMG_SIGN_PFX absent : signature ignorée (l'installateur déclenchera SmartScreen)."
    exit 0
}

$Timestamp = ${env:EMG_SIGN_TIMESTAMP}
if (-not $Timestamp) { $Timestamp = "http://timestamp.digicert.com" }
$Target = Join-Path (Get-Location) "dist\emg-agent"
if (-not (Test-Path $Target)) {
    Write-Error "dist\emg-agent introuvable : lancer d'abord build_windows.ps1."
}

# Exécutable d'abord, puis DLL/exe embarqués (ordre indifférent pour signtool).
Get-ChildItem -Path $Target -Recurse -Include *.exe, *.dll | ForEach-Object {
    Write-Host "Signature : $($_.Name)"
    signtool sign /f $env:EMG_SIGN_PFX /p $env:EMG_SIGN_PFX_PASSWORD `
        /tr $Timestamp /td sha256 /fd sha256 $_.FullName
    if ($LASTEXITCODE -ne 0) { Write-Error "signtool a échoué sur $($_.Name)" }
}

# Vérification (équivalent codesign --verify côté macOS).
Get-ChildItem -Path $Target -Recurse -Include *.exe, *.dll | ForEach-Object {
    signtool verify /pa $_.FullName | Out-Null
    if ($LASTEXITCODE -ne 0) { Write-Error "signtool verify a échoué sur $($_.Name)" }
}

Write-Host "OK : dist\emg-agent\ signé et vérifié."
