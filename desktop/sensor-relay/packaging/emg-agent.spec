# PyInstaller — emg-agent.app (P14). Apple Silicon d'abord ; x86_64 en build
# séparé (universal2 non garanti avec numpy/pyobjc) : voir documentation/desktop/release.md.
# Lancement : uv run --with pyinstaller python -m PyInstaller packaging/emg-agent.spec

import os

from PyInstaller.utils.hooks import collect_submodules

# Identifiant de bundle variable en build (défaut : dev) — lu depuis l'Info.plist
# rendu par build_macos.sh ; le daemon le relit à l'exécution (running_bundle_id).
BUNDLE_ID = os.environ.get("EMG_BUNDLE_ID", "com.emgagent.desktop")

datas = [
    # UI statique embarquée (P12) + schéma de protocole + profils capteurs.
    ("src/emg_agent/ui/static", "emg_agent/ui/static"),
    ("src/emg_agent/protocol/block.schema.json", "emg_agent/protocol"),
    ("src/emg_agent/adapters/profiles", "emg_agent/adapters/profiles"),
]

hiddenimports = [
    # Dépendances natives / chargées dynamiquement (bleak, pyobjc, uvicorn).
    *collect_submodules("bleak"),
    *collect_submodules("uvicorn"),
    "rumps",
    "Crypto.Cipher.AES",  # keyring (chiffrage du trousseau fichier)
    # Parsers capteurs chargés dynamiquement via adapters.parsers.parser_for.
    "emg_agent.adapters.myoware.parser",
    "emg_agent.adapters.prototype_v1.parser",
]

a = Analysis(
    ["src/emg_agent/cli.py"],
    pathex=["src"],
    binaries=[],
    datas=datas,
    hiddenimports=hiddenimports,
    hookspath=[],
    runtime_hooks=[],
    excludes=["tkinter", "matplotlib", "pytest"],
)

pyz = PYZ(a.pure, a.zipped_data)

exe = EXE(
    pyz,
    a.scripts,
    [],
    exclude_binaries=True,
    name="emg-agent",
    debug=False,
    strip=False,
    upx=False,  # UPX incompatible avec la signature hardened runtime.
)

coll = COLLECT(
    exe,
    a.binaries,
    a.zipfiles,
    a.datas,
    strip=False,
    upx=False,
    name="emg-agent",
)

app = BUNDLE(
    coll,
    name="emg-agent.app",
    icon=None,  # icône ajoutée par le build (packaging/app.icns) si disponible.
    bundle_identifier=BUNDLE_ID,  # variable en build (EMG_BUNDLE_ID) ; cf. release.md.
    info_plist="packaging/Info.plist.rendered",
)
