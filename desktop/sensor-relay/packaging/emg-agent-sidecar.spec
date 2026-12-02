# PyInstaller — binaire sidecar unique (P17, macOS).
# Le daemon Python embarqué comme sidecar Tauri (externalBin) — même
# dépendances natives que le .app P14. Lancement :
#   uv run --with pyinstaller>=6.10 python -m PyInstaller packaging/emg-agent-sidecar.spec
# Sortie : dist/emg-agent (à renommer en emg-agent-<triple> dans les binaries Tauri).

import os

from PyInstaller.utils.hooks import collect_submodules

# Chemins relatifs au spec : SPECPATH = dossier contenant le spec (packaging/) ;
# ce n'est PAS le dossier du module (PyInstaller peut-être exécuté d'ailleurs).
_SPEC_DIR = os.path.abspath(SPECPATH)  # packaging/
_MODULE_ROOT = os.path.dirname(_SPEC_DIR)  # desktop/sensor-relay/


def _rel(path: str) -> str:
    """Résout un chemin relatif au module en chemin absolu."""
    return os.path.join(_MODULE_ROOT, path)


# Même charge que la spec P14 (sidecar = daemon — identique).
datas = [
    # UI statique embarquée (P12, dev navigateur) + schéma de protocole + profils capteurs.
    (_rel("src/emg_agent/ui/static"), "emg_agent/ui/static"),
    (_rel("src/emg_agent/protocol/block.schema.json"), "emg_agent/protocol"),
    (_rel("src/emg_agent/adapters/profiles"), "emg_agent/adapters/profiles"),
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
    a.binaries,
    a.zipfiles,
    a.datas,
    [],
    name="emg-agent",
    debug=False,
    strip=False,
    upx=False,  # UPX incompatible avec la signature hardened runtime.
    console=True,  # logs sidecar visibles dans la sortie console
)
