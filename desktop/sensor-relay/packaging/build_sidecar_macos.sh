#!/bin/bash
# P17 — Build du sidecar PyInstaller (daemon Python unique) embarqué par la
# coque Tauri (externalBin : binaries/emg-agent).
# Sortie : desktop/sensor-relay-shell/src-tauri/binaries/emg-agent-<triple>
# Variables : EMG_SHELL_DIR (défaut : ../sensor-relay-shell par rapport à ce module)
set -euo pipefail
cd "$(dirname "$0")/.."

[ "$(uname -s)" = "Darwin" ] || { echo "build_sidecar_macos.sh : à exécuter sous macOS uniquement." >&2; exit 1; }

MODULE_ROOT="$(pwd)"
SHELL_DIR="${EMG_SHELL_DIR:-$(cd "$MODULE_ROOT/../sensor-relay-shell" && pwd)}"
BINARIES_DIR="$SHELL_DIR/src-tauri/binaries"
ARCH="$(uname -m)"
case "$ARCH" in
    arm64|aarch64) TRIPLE="aarch64-apple-darwin" ;;
    x86_64)        TRIPLE="x86_64-apple-darwin" ;;
    *) echo "build_sidecar_macos.sh : architecture non supportée ($ARCH)." >&2; exit 1 ;;
esac
VERSION="$(uv run python -c 'import tomllib; print(tomllib.load(open("pyproject.toml", "rb"))["project"]["version"])')"

echo "Sidecar : emg-agent v$VERSION → $BINARIES_DIR/emg-agent-$TRIPLE"

# PyInstaller (onefile). Sortie dist/emg-agent.
rm -rf build dist/emg-agent
uv run --with "pyinstaller>=6.10" python -m PyInstaller \
    --distpath dist --workpath build packaging/emg-agent-sidecar.spec --noconfirm

# Binaire final : renommage + chmod +x (Tauri externalBin exige l'exécution).
mkdir -p "$BINARIES_DIR"
cp dist/emg-agent "$BINARIES_DIR/emg-agent-$TRIPLE"
chmod +x "$BINARIES_DIR/emg-agent-$TRIPLE"

echo "OK : $BINARIES_DIR/emg-agent-$TRIPLE"
