# PyInstaller — emg-agent/ (onedir) sous Windows (P15).
# Lancement : packaging/build_windows.ps1 (ou uv run --with pyinstaller
# python -m PyInstaller packaging/emg-agent-win.spec).
# Mêmes données embarquées que le .app macOS ; dépendances tray/notif Windows
# (pystray, winotify, Pillow) à la place de rumps.

import os

from PyInstaller.utils.hooks import collect_submodules

# Chemins relatifs au spec : SPECPATH = dossier contenant le spec (packaging/) ;
# ce n'est PAS le dossier du module (PyInstaller peut-être exécuté d'ailleurs).
_SPEC_DIR = os.path.abspath(SPECPATH)  # packaging/
_MODULE_ROOT = os.path.dirname(_SPEC_DIR)  # desktop/sensor-relay/


def _rel(path: str) -> str:
    return os.path.join(_MODULE_ROOT, path)


datas = [
    # UI statique embarquée (P12) + schéma de protocole + profils capteurs.
    (_rel("src/emg_agent/ui/static"), "emg_agent/ui/static"),
    (_rel("src/emg_agent/protocol/block.schema.json"), "emg_agent/protocol"),
    (_rel("src/emg_agent/adapters/profiles"), "emg_agent/adapters/profiles"),
]

hiddenimports = [
    # Dépendances natives / chargées dynamiquement (bleak, uvicorn).
    *collect_submodules("bleak"),
    *collect_submodules("uvicorn"),
    "pystray",  # tray Windows (extra « windows »)
    "winotify",  # notifications Windows (extra « windows »)
    "Crypto.Cipher.AES",  # keyring (chiffrage du trousseau fichier)
]

a = Analysis(
    [_rel("src/emg_agent/cli.py")],
    pathex=[_rel("src")],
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
    upx=False,
    console=False,  # daemon de fond : pas de console (journaux dans %APPDATA%)
)

coll = COLLECT(
    exe,
    a.binaries,
    a.datas,
    strip=False,
    upx=False,
    name="emg-agent",
)
