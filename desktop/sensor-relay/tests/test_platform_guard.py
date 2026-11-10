"""Garde-fou multi-plateforme (AGENTS.md, P01).

Échoue si du code dépendant de l'OS apparaît en dehors de ``platform/`` et des
adaptateurs : ``fcntl``, ``os.getuid``, chemins en dur (``/Users``, ``~/Library``,
``AppData``). Le reste du module doit passer par ``paths.py`` (platformdirs) et
la couche ``platform/``.
"""

from __future__ import annotations

import sys
from pathlib import Path

import pytest

from emg_agent.platform import GenericPlatform, MacosPlatform, get_platform, reset_platform_cache

SRC: Path = Path(__file__).resolve().parent.parent / "src" / "emg_agent"

#: Dossers autorisés à contenir du code OS-spécifique.
EXCLUDED_DIRS: frozenset[str] = frozenset({"platform", "adapters"})

#: Chaînes interdites ailleurs (motifs de dépendance directe à l'OS).
FORBIDDEN: tuple[str, ...] = ("fcntl", "os.getuid", "/Users", "~/Library", "AppData")


def test_no_os_specific_code_outside_platform() -> None:
    violations: list[str] = []
    for path in sorted(SRC.rglob("*.py")):
        rel = path.relative_to(SRC)
        if rel.parts and rel.parts[0] in EXCLUDED_DIRS:
            continue
        lines = path.read_text(encoding="utf-8").splitlines()
        for lineno, line in enumerate(lines, start=1):
            for needle in FORBIDDEN:
                if needle in line:
                    violations.append(f"{rel}:{lineno}: {needle!r} → {line.strip()}")
    assert not violations, (
        "Code OS-spécifique en dehors de platform/ et des adaptateurs :\n" + "\n".join(violations)
    )


def test_platform_factory_selects_by_sys_platform(monkeypatch: pytest.MonkeyPatch) -> None:
    """La fabrique choisit l'implémentation selon ``sys.platform`` (cache vidé)."""
    for platform_value, expected in (("darwin", MacosPlatform), ("linux", GenericPlatform)):
        monkeypatch.setattr(sys, "platform", platform_value)
        reset_platform_cache()
        assert type(get_platform()) is expected
    reset_platform_cache()
