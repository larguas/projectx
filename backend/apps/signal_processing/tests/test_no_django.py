"""Le moteur doit rester une bibliothèque pure : aucune dépendance à Django.

L'adaptateur Django arrive en feature 09 ; tant que ce module existe, aucun code de
``engine/`` ne peut importer ``django`` (vérification statique sur l'AST, donc
indépendante de l'environnement d'exécution des tests).
"""

from __future__ import annotations

import ast
from pathlib import Path

ENGINE_DIR = Path(__file__).resolve().parents[1] / "engine"


def _django_imports(path: Path) -> list[str]:
    """Retourne les emplacements (nom de fichier : ligne) des imports Django."""
    tree = ast.parse(path.read_text(encoding="utf-8"), filename=str(path))
    offenders: list[str] = []
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            names = [alias.name for alias in node.names if alias.name.split(".")[0] == "django"]
        elif isinstance(node, ast.ImportFrom) and node.module is not None:
            names = [node.module] if node.module.split(".")[0] == "django" else []
        else:
            continue
        offenders.extend(f"{path.name}:{node.lineno} → {name}" for name in names)
    return offenders


def test_engine_sources_never_import_django() -> None:
    engine_files = sorted(ENGINE_DIR.rglob("*.py"))
    assert engine_files, f"aucun fichier Python trouvé dans {ENGINE_DIR}"

    all_offenders = [offender for path in engine_files for offender in _django_imports(path)]
    assert not all_offenders, "imports Django interdits dans engine/ : " + ", ".join(all_offenders)
