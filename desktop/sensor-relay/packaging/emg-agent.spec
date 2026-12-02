# PyInstaller — emg-agent.app (P14). Apple Silicon d'abord ; x86_64 en build
# séparé (universal2 non garanti avec numpy/pyobjc) : voir documentation/desktop/release.md.
# Lancement : uv run --with pyinstaller python -m PyInstaller packaging/emg-agent.spec

import os
import plistlib

from PyInstaller.utils.hooks import collect_submodules

# Chemins relatifs au spec : SPECPATH = dossier contenant le spec (packaging/) ;
# ce n'est PAS le dossier du module (PyInstaller peut-être exécuté d'ailleurs).
_SPEC_DIR = os.path.abspath(SPECPATH)  # packaging/
_MODULE_ROOT = os.path.dirname(_SPEC_DIR)  # desktop/sensor-relay/


def _rel(path: str) -> str:
    """Résout un chemin relatif au module en chemin absolu."""
    return os.path.join(_MODULE_ROOT, path)


# Info.plist rendu par build_macos.sh (substitution de @BUNDLE_ID@/@PRODUCT_NAME@/
# @VERSION@ depuis pyproject.toml) — PyInstaller 6.22 n'accepte que le dict, pas le chemin.
with open(_rel("packaging/Info.plist.rendered"), "rb") as _fh:
    INFO_PLIST = plistlib.load(_fh)


# Identifiant de bundle variable en build (défaut : dev) — lu depuis l'Info.plist
# rendu par build_macos.sh ; le daemon le relit à l'exécution (running_bundle_id).
BUNDLE_ID = os.environ.get("EMG_BUNDLE_ID", "com.emgagent.desktop")

datas = [
    # UI statique embarquée (P12) + schéma de protocole + profils capteurs.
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
    info_plist=INFO_PLIST,
)
