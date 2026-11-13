#!/bin/bash
# P14 — Image disque installable (glisser-déposer) avec raccourci Applications.
# Préfère create-dmg (brew) ; sinon hdiutil + AppleScript de mise en page.
set -euo pipefail
cd "$(dirname "$0")/.."

[ "$(uname -s)" = "Darwin" ] || { echo "make_dmg.sh : à exécuter sous macOS uniquement." >&2; exit 1; }
APP=dist/emg-agent.app
[ -d "$APP" ] || { echo "App introuvable : lancer d'abord make build-macos." >&2; exit 1; }

VERSION="$(uv run python -c 'import tomllib; print(tomllib.load(open("pyproject.toml", "rb"))["project"]["version"])')"
ARCH="${EMG_ARCH:-arm64}"
DMG="dist/EMG-Agent-${VERSION}-${ARCH}.dmg"
rm -f "$DMG"

if command -v create-dmg >/dev/null 2>&1; then
    create-dmg \
        --volname "EMG Agent" \
        --window-size 540 380 \
        --icon-size 100 \
        --app-drop-link 400 190 \
        "$DMG" "$APP"
else
    STAGE=build/dmg-stage
    rm -rf "$STAGE"; mkdir -p "$STAGE"
    cp -R "$APP" "$STAGE/"
    ln -s /Applications "$STAGE/Applications"
    hdiutil create -volname "EMG Agent" -srcfolder "$STAGE" -ov -format UDZO "$DMG"
    rm -rf "$STAGE"
fi

echo "DMG OK : $DMG"
