#!/bin/bash
# P17 — Build complet de la coque Tauri (macOS).
# Ordre des builds : UI (Vite) → sidecar (PyInstaller) → Tauri (tauri build).
# Sorties :
#   desktop/sensor-relay-shell/src-tauri/target/release/bundle/macos/EMG Agent.app
#   desktop/sensor-relay-shell/src-tauri/target/release/bundle/dmg/EMG-Agent-<ver>-<arch>.dmg
set -euo pipefail
cd "$(dirname "$0")/.."
MODULE_ROOT="$(pwd)"
SHELL_DIR="${EMG_SHELL_DIR:-$(cd "$MODULE_ROOT/../sensor-relay-shell" && pwd)}"

[ "$(uname -s)" = "Darwin" ] || { echo "build_tauri_macos.sh : à exécuter sous macOS uniquement." >&2; exit 1; }

# Cargo/rustc (keg-only formula de brew) sur PATH.
if ! command -v cargo >/dev/null 2>&1; then
    KEG="$(brew --prefix rustup 2>/dev/null || true)/bin"
    if [ -x "$KEG/cargo" ]; then
        export PATH="$KEG:$PATH"
    fi
fi
command -v cargo >/dev/null 2>&1 || { echo "build_tauri_macos.sh : cargo introuvable (installez rustup)." >&2; exit 1; }
command -v npm >/dev/null 2>&1 || { echo "build_tauri_macos.sh : npm introuvable." >&2; exit 1; }

echo "=== 1/3 — UI (Vite) ==="
cd "$SHELL_DIR"
npm install
npm run build

echo "=== 2/3 — Sidecar (PyInstaller) ==="
cd "$MODULE_ROOT"
bash packaging/build_sidecar_macos.sh

echo "=== 3/3 — Tauri (.app) ==="
cd "$SHELL_DIR"
# --bundles app : le .app est l'artefact principal. La création du .dmg final
# n'est pas fiable dans toutes les sessions (Finder AppleEvent) ; on le tente
# par hdiutil juste après — même approche que P14 (create-dmg puis hdiutil).
npx tauri build --bundles app

cd "$MODULE_ROOT"
echo "=== dmg (hdiutil) ==="
VERSION="$(uv run python -c 'import tomllib; print(tomllib.load(open("pyproject.toml", "rb"))["project"]["version"])')"
ARCH="$(uname -m)"
case "$ARCH" in
    arm64|aarch64) ARCH_NAME="arm64" ;;
    x86_64)        ARCH_NAME="x64" ;;
    *) echo "build_tauri_macos.sh : architecture non supportée ($ARCH)." >&2; exit 1 ;;
esac
APP="$SHELL_DIR/src-tauri/target/release/bundle/macos/EMG Agent.app"
BUNDLE_DIR="$SHELL_DIR/src-tauri/target/release/bundle"
DMG="$BUNDLE_DIR/dmg/EMG-Agent-${VERSION}-${ARCH_NAME}.dmg"
[ -d "$APP" ] || { echo "build_tauri_macos.sh : $APP introuvable." >&2; exit 1; }
rm -f "$DMG"
mkdir -p "$BUNDLE_DIR/dmg"

if command -v create-dmg >/dev/null 2>&1; then
    create-dmg --volname "EMG Agent" --window-size 540 380 --icon-size 100 \
        --app-drop-link 400 190 "$DMG" "$APP"
else
    STAGE="$SHELL_DIR/build/dmg-stage"
    rm -rf "$STAGE"; mkdir -p "$STAGE"
    cp -R "$APP" "$STAGE/"
    ln -s /Applications "$STAGE/Applications"
    hdiutil create -volname "EMG Agent" -srcfolder "$STAGE" -ov -format UDZO "$DMG"
    rm -rf "$STAGE"
fi

echo "OK : $APP"
echo "OK : $DMG"
