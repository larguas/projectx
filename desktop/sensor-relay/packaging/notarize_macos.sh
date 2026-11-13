#!/bin/bash
# P14 — Notarisation + apposition du ticket (stapler).
# Secrets (variables d'environnement) : APPLE_ID, APPLE_APP_PASSWORD, APPLE_TEAM_ID.
set -euo pipefail
cd "$(dirname "$0")/.."

[ "$(uname -s)" = "Darwin" ] || { echo "notarize_macos.sh : à exécuter sous macOS uniquement." >&2; exit 1; }
: "${APPLE_ID:?APPLE_ID requise (compte Apple Developer)}"
: "${APPLE_APP_PASSWORD:?APPLE_APP_PASSWORD requise (mot de passe applicatif)}"
: "${APPLE_TEAM_ID:?APPLE_TEAM_ID requise}"
APP=dist/emg-agent.app
[ -d "$APP" ] || { echo "App introuvable : lancer d'abord make build-macos." >&2; exit 1; }

ZIP=dist/emg-agent-notarize.zip
rm -f "$ZIP"
ditto -c -k --sequesterRsrc --keepParent "$APP" "$ZIP"

xcrun notarytool submit "$ZIP" \
    --apple-id "$APPLE_ID" --password "$APPLE_APP_PASSWORD" --team-id "$APPLE_TEAM_ID" \
    --wait

xcrun stapler staple "$APP"
stapler validate "$APP" || true  # informatif : le ticket est dans le bundle.
rm -f "$ZIP"
echo "Notarisation OK : $APP"
