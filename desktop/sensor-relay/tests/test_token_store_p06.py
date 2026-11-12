"""P06 — stockage des jetons : trousseau simulé en mémoire, absence de trousseau,
fichier 0600 de développement (``--insecure-file-store``)."""

from __future__ import annotations

import json
import os
import stat
from pathlib import Path
from typing import Any

import keyring
import pytest
from keyring.errors import NoKeyringError, PasswordDeleteError

from emg_agent import logging as app_logging
from emg_agent import paths
from emg_agent.authentication.token_store import (
    INSECURE_TOKENS_FILE,
    KEYRING_SERVICE,
    NoKeyringAvailableError,
    TokenStore,
    TokenStoreError,
)
from emg_agent.authentication.types import TokenPair

PAIR_A = TokenPair(access="access-A", refresh="refresh-A")
PAIR_B = TokenPair(access="access-B", refresh="refresh-B")


class FakeKeyring:
    """Trousseau en mémoire ; ``available=False`` simule une machine sans backend."""

    def __init__(self, *, available: bool = True) -> None:
        self.available = available
        self.entries: dict[tuple[str, str], str] = {}

    def _check(self) -> None:
        if not self.available:
            raise NoKeyringError("no recommended backend was available")

    def get_password(self, service_name: str, username: str) -> str | None:
        self._check()
        return self.entries.get((service_name, username))

    def set_password(self, service_name: str, username: str, password: str) -> None:
        self._check()
        self.entries[(service_name, username)] = password

    def delete_password(self, service_name: str, username: str) -> None:
        self._check()
        try:
            del self.entries[(service_name, username)]
        except KeyError as exc:
            raise PasswordDeleteError("password not found") from exc


@pytest.fixture()
def fake_keyring(monkeypatch: pytest.MonkeyPatch) -> FakeKeyring:
    """Remplace les fonctions ``keyring`` par un trousseau en mémoire."""
    fake = FakeKeyring()
    monkeypatch.setattr(keyring, "get_password", fake.get_password)
    monkeypatch.setattr(keyring, "set_password", fake.set_password)
    monkeypatch.setattr(keyring, "delete_password", fake.delete_password)
    return fake


def _file_path() -> Path:
    return paths.data_dir() / INSECURE_TOKENS_FILE


def _last_record(log_file: Path) -> dict[str, Any]:
    lines = log_file.read_text(encoding="utf-8").strip().splitlines()
    assert lines, "aucune ligne de log écrite"
    record = json.loads(lines[-1])
    assert isinstance(record, dict)
    return record


# ---------------------------------------------------------------------------
# Trousseau (simulé en mémoire)
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_save_and_load_roundtrip_keyring(fake_keyring: FakeKeyring) -> None:
    store = TokenStore("http://localhost:8000")
    assert await store.load() is None

    await store.save(PAIR_A)
    assert await store.load() == PAIR_A

    # L'entrée est clé par serveur : service fixe + URL du serveur.
    raw = fake_keyring.entries[(KEYRING_SERVICE, "http://localhost:8000")]
    assert json.loads(raw) == {"access": "access-A", "refresh": "refresh-A"}


@pytest.mark.asyncio
async def test_entries_are_per_server(fake_keyring: FakeKeyring) -> None:
    await TokenStore("http://server-a").save(PAIR_A)
    await TokenStore("http://server-b").save(PAIR_B)

    assert await TokenStore("http://server-a").load() == PAIR_A
    assert await TokenStore("http://server-b").load() == PAIR_B


@pytest.mark.asyncio
async def test_key_normalizes_trailing_slash(fake_keyring: FakeKeyring) -> None:
    await TokenStore("http://localhost:8000/").save(PAIR_A)
    assert await TokenStore("http://localhost:8000").load() == PAIR_A


@pytest.mark.asyncio
async def test_delete_is_idempotent(fake_keyring: FakeKeyring) -> None:
    store = TokenStore("http://localhost:8000")
    await store.save(PAIR_A)

    await store.delete()
    assert await store.load() is None
    # Déjà supprimé : le backend lève PasswordDeleteError, absorbé par idempotence.
    await store.delete()


@pytest.mark.asyncio
async def test_corrupt_keyring_entry_raises(fake_keyring: FakeKeyring) -> None:
    fake_keyring.entries[(KEYRING_SERVICE, "http://localhost:8000")] = "pas du json"
    with pytest.raises(TokenStoreError):
        await TokenStore("http://localhost:8000").load()


@pytest.mark.asyncio
@pytest.mark.parametrize("op", ["save", "load", "delete"])
async def test_no_keyring_raises_clear_error_on_every_op(
    fake_keyring: FakeKeyring, op: str
) -> None:
    fake_keyring.available = False
    store = TokenStore("http://localhost:8000")

    with pytest.raises(NoKeyringAvailableError) as excinfo:
        if op == "save":
            await store.save(PAIR_A)
        elif op == "load":
            await store.load()
        else:
            await store.delete()

    # Le message doit pointer vers la solution (et le drapeau de développement).
    assert "--insecure-file-store" in str(excinfo.value)


# ---------------------------------------------------------------------------
# Fichier 0600 de développement (--insecure-file-store)
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_insecure_file_store_roundtrip_and_mode() -> None:
    store = TokenStore("http://localhost:8000", insecure_file_store=True)

    await store.save(PAIR_A)
    path = _file_path()
    assert path.is_file()
    assert stat.S_IMODE(os.stat(path).st_mode) == 0o600
    assert await store.load() == PAIR_A

    await store.delete()
    # Le fichier subsiste (d'autres serveurs peuvent y vivre) mais l'entrée est partie.
    assert path.is_file()
    assert await store.load() is None


@pytest.mark.asyncio
async def test_insecure_file_store_keeps_servers_separate() -> None:
    await TokenStore("http://server-a", insecure_file_store=True).save(PAIR_A)
    await TokenStore("http://server-b", insecure_file_store=True).save(PAIR_B)

    data = json.loads(_file_path().read_text(encoding="utf-8"))
    assert set(data) == {"http://server-a", "http://server-b"}
    assert await TokenStore("http://server-a", insecure_file_store=True).load() == PAIR_A
    assert await TokenStore("http://server-b", insecure_file_store=True).load() == PAIR_B


@pytest.mark.asyncio
async def test_insecure_file_store_corrupt_raises() -> None:
    _file_path().write_text("{pas du json", encoding="utf-8")
    with pytest.raises(TokenStoreError):
        await TokenStore("http://localhost:8000", insecure_file_store=True).load()


@pytest.mark.asyncio
async def test_insecure_file_store_save_heals_corrupt_file() -> None:
    # L'écriture atomique (os.replace) remplace le fichier corrompu en une fois.
    _file_path().write_text("corrompu", encoding="utf-8")
    store = TokenStore("http://localhost:8000", insecure_file_store=True)

    await store.save(PAIR_A)
    assert await store.load() == PAIR_A


def test_insecure_file_store_logs_visible_warning(tmp_path: Path) -> None:
    log_file = app_logging.setup_logging("DEBUG", log_dir=tmp_path / "log")

    TokenStore("http://localhost:8000", insecure_file_store=True)

    rec = _last_record(log_file)
    assert rec["level"] == "warning"
    assert rec["event"] == "jetons_stockes_fichier_insecurable"


# ---------------------------------------------------------------------------
# Vrai Trousseau macOS (test manuel, auto-skip hors macOS)
# ---------------------------------------------------------------------------


@pytest.mark.macos
@pytest.mark.asyncio
async def test_macos_real_keychain_roundtrip() -> None:
    """Test manuel avec le vrai Trousseau : port fictif pour ne pas écraser une
    session réelle ; l'entrée est nettoyée dans tous les cas."""
    store = TokenStore("http://localhost:19999")
    try:
        await store.save(PAIR_A)
        assert await store.load() == PAIR_A
    finally:
        await store.delete()
