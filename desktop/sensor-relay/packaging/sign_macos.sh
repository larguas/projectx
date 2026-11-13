#!/bin/bash
# P14 — Signature Developer ID (hardened runtime) de dist/emg-agent.app.
# Secret : EMG_SIGN_IDENTITY (ex. "Developer ID Application: Nom (TEAMID)") —
# certificat importé dans la keychain avant l'appel (voir documentation/desktop/release.md).
set -euo pipefail
cd "$(dirname "$0")/.."

[ "$(uname -s)" = "Darwin" ] || { echo "sign_macos.sh : à exécuter sous macOS uniquement." >&2; exit 1; }
IDENTITY="${EMG_SIGN_IDENTITY:?EMG_SIGN_IDENTITY requise (Developer ID Application)}"
APP=dist/emg-agent.app
[ -d "$APP" ] || { echo "App introuvable : lancer d'abord make build-macos." >&2; exit 1; }

# 1. Binaires internes (extensions Python, frameworks) — sans entitlements.
find "$APP/Contents" \( -name "*.so" -o -name "*.dylib" -o -name "*.framework" \) -print0 \
    | xargs -0 -n1 codesign --force --sign "$IDENTITY" --timestamp 2>/dev/null || true

# 2. Exécutable principal, puis bundle avec hardened runtime + entitlements.
codesign --force --sign "$IDENTITY" --timestamp \
    "$APP/Contents/MacOS/emg-agent"
codesign --force --options runtime --timestamp \
    --entitlements packaging/entitlements.plist --sign "$IDENTITY" "$APP"

codesign --verify --deep --strict --verbose=2 "$APP"
echo "Signature OK : $APP (identité : $IDENTITY)"
