#!/bin/bash
# P14 — Build de emg-agent.app (PyInstaller, onedir).
# Apple Silicon d'abord ; x86_64 en build séparé : EMG_ARCH=x86_64 ./build_macos.sh
# Variables : EMG_BUNDLE_ID (défaut com.emgagent.desktop), EMG_PRODUCT_NAME, EMG_ARCH.
set -euo pipefail
cd "$(dirname "$0")/.."

[ "$(uname -s)" = "Darwin" ] || { echo "build_macos.sh : à exécuter sous macOS uniquement." >&2; exit 1; }

BUNDLE_ID="${EMG_BUNDLE_ID:-com.emgagent.desktop}"
PRODUCT_NAME="${EMG_PRODUCT_NAME:-EMG Agent}"
ARCH="${EMG_ARCH:-arm64}"
VERSION="$(uv run python -c 'import tomllib; print(tomllib.load(open("pyproject.toml", "rb"))["project"]["version"])')"

echo "Build : $PRODUCT_NAME v$VERSION (bundle $BUNDLE_ID, arch $ARCH)"

# 1. Rendu de l'Info.plist (identifiant variable, version issue de pyproject.toml).
sed -e "s|@BUNDLE_ID@|$BUNDLE_ID|g" \
    -e "s|@PRODUCT_NAME@|$PRODUCT_NAME|g" \
    -e "s|@VERSION@|$VERSION|g" \
    packaging/Info.plist.in > packaging/Info.plist.rendered
/usr/libexec/PlistBuddy -c "Print CFBundleIdentifier" packaging/Info.plist.rendered >/dev/null

# 2. PyInstaller (spec : UI statique, schéma de protocole, profils capteurs).
# PyInstaller 6.22 : --target-arch n'est plus valide avec un .spec ; le binaire est
# construit pour l'arch de l'hôte (macOS Apple Silicon en premier). Un build x86_64
# séparé doit passer via une spec dédiée ou `pyinstaller --target-arch x86_64` sans
# spec — hors périmètre de ce build.
rm -rf build dist/emg-agent.app dist/emg-agent
uv run --with "pyinstaller>=6.10" python -m PyInstaller \
    --distpath dist --workpath build packaging/emg-agent.spec

# 3. Icône si fournie (sinon icône Python par défaut).
if [ -f packaging/app.icns ]; then
    /usr/libexec/PlistBuddy -c "Set :CFBundleIconFile app" dist/emg-agent.app/Contents/Info.plist
fi

echo "OK : dist/emg-agent.app ($ARCH) — suite : make sign, make notarize, make dmg."
