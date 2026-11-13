"""Fixtures communes aux tests du module (P01).

- ``iso_dirs`` (autouse) : redirige TOUS les chemins platformdirs vers un dossier
  temporaire — aucun test n'écrira dans le vrai home de l'utilisateur ni en CI.
  Les fonctions sont patchées à l'import de ``platformdirs`` (et non ``sys.platform``)
  car platformdirs 4.x choisit sa classe plateforme au moment de l'import.
- Les tests marqués ``macos``/``windows``/``posix`` sont auto-skip hors de leur
  plateforme (AGENTS.md ; ``windows``/``posix`` ajoutés en P15).
- P06 : ``fake_clock`` / ``fake_state`` / ``fake_backend`` — faux backend
  FastAPI in-process (ASGITransport) avec horloge pilotable.
"""

from __future__ import annotations

import os
import sys
from collections.abc import AsyncIterator, Callable, Iterator
from pathlib import Path

import httpx
import platformdirs
import pytest
import structlog.contextvars

from fake_backend.app import FakeBackendState, create_app
from fake_backend.clock import FakeClock


def pytest_runtest_setup(item: pytest.Item) -> None:
    if "macos" in item.keywords and sys.platform != "darwin":
        pytest.skip("test réservé à macOS")
    if "windows" in item.keywords and sys.platform != "win32":
        pytest.skip("test réservé à Windows")
    if "posix" in item.keywords and os.name != "posix":
        pytest.skip("test réservé à un système POSIX (port virtuel pty)")


@pytest.fixture(autouse=True)
def iso_dirs(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Iterator[None]:
    """Isole les 4 dossiers platformdirs (data/config/log/cache) dans ``tmp_path``."""

    def make_fake(subdir: str) -> Callable[..., str]:
        def fake(appname: str, appauthor: str | None = None, roaming: bool = False) -> str:
            return str(tmp_path / subdir / appname)

        return fake

    monkeypatch.setattr(platformdirs, "user_data_dir", make_fake("data"))
    monkeypatch.setattr(platformdirs, "user_config_dir", make_fake("config"))
    monkeypatch.setattr(platformdirs, "user_log_dir", make_fake("log"))
    monkeypatch.setattr(platformdirs, "user_cache_dir", make_fake("cache"))

    structlog.contextvars.clear_contextvars()
    yield
    structlog.contextvars.clear_contextvars()


# ---------------------------------------------------------------------------
# Faux backend d'authentification (P06) — réutilisé en P07/P08.
# ---------------------------------------------------------------------------


@pytest.fixture()
def fake_clock() -> FakeClock:
    """Horloge pilotable partagée entre le faux backend et les clients de test."""
    return FakeClock()


@pytest.fixture()
def fake_state(fake_clock: FakeClock) -> FakeBackendState:
    """État neuf du faux backend, synchronisé sur ``fake_clock`` (un utilisateur)."""
    return FakeBackendState(clock=fake_clock.now)


@pytest.fixture()
async def fake_backend(fake_state: FakeBackendState) -> AsyncIterator[httpx.AsyncClient]:
    """Client httpx in-process branché sur le faux backend (ASGITransport)."""
    transport = httpx.ASGITransport(app=create_app(state=fake_state))
    async with httpx.AsyncClient(transport=transport, base_url="http://fake-backend") as client:
        yield client
