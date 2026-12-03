#!/bin/bash
# P17 — Build du sidecar Rust (daemon sensor-relay natif) embarqué par la
# coque Tauri (externalBin : binaries/sensor-relay).
# Sortie : desktop/sensor-relay-shell/src-tauri/binaries/sensor-relay-<triple>
# Variables : EMG_SHELL_DIR (défaut : ../sensor-relay-shell par rapport à ce module)
# Note : le sidecar est maintenant un binaire cargo (pas PyInstaller) — le corps
# P14 (emg-agent.app + dmg) reste sur le chemin Python, indépendant.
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
VERSION="$(grep -m1 '^version = ' Cargo.toml | sed 's/.*"\(.*\)".*/\1/')"

echo "Sidecar : sensor-relay v$VERSION ($TRIPLE) → $BINARIES_DIR/sensor-relay-$TRIPLE"

# Binaire release (onefile par nature — cargo ne produit qu'un binaire).
rm -rf "$MODULE_ROOT/target/aarch64-apple-darwin" "$MODULE_ROOT/target/x86_64-apple-darwin"
cargo build --release --locked --target "$TRIPLE"

# Binaire final : renommage + chmod +x (Tauri externalBin exige l'exécution).
mkdir -p "$BINARIES_DIR"
cp "target/$TRIPLE/release/sensor-relay" "$BINARIES_DIR/sensor-relay-$TRIPLE"
chmod +x "$BINARIES_DIR/sensor-relay-$TRIPLE"

echo "OK : $BINARIES_DIR/sensor-relay-$TRIPLE"
