"""Stockage des jetons d'authentification (P06) : trousseau OS, une entrée par serveur.

Règle absolue (spec §13.2 / AGENTS.md) : pas de secret en clair par défaut — les
jetons vivent dans le trousseau de l'OS via ``keyring`` (Trousseau macOS).

- **Clé par serveur** : entrée ``keyring`` avec service ``emg-agent`` et « user »
  égal à l'URL du serveur (``api_base_url``, barre finale normalisée) — plusieurs
  serveurs peuvent coexister sur la même machine.
- **Sans trousseau disponible** : :class:`NoKeyringAvailableError` avec un message
  clair, jamais de repli silencieux.
- **Développement uniquement** : ``insecure_file_store=True`` (drapeau CLI
  ``--insecure-file-store``) stocke les jetons dans un fichier JSON 0600 du
  dossier de données et journalise un avertissement visible.

Toutes les opérations sont asynchrones : l'I/O trousseau/disque passe par un
exécuteur, jamais bloquant la boucle asyncio. Les écritures sont atomiques
(fichier temporaire + ``os.replace``, ou écriture native du backend) pour que la
rotation du refresh (P06/session) ne laisse jamais de paire à moitié écrite.
"""

from __future__ import annotations

import asyncio
import contextlib
import json
import os
from pathlib import Path

import keyring
from keyring.errors import KeyringError, NoKeyringError, PasswordDeleteError

from emg_agent import paths
from emg_agent.authentication.types import TokenPair
from emg_agent.logging import get_logger

#: Nom de service ``keyring`` : une entrée par serveur (l'URL fait office de « user »).
KEYRING_SERVICE: str = "emg-agent"

#: Nom du fichier de jetons en mode développement, dans le dossier de données.
INSECURE_TOKENS_FILE: str = "insecure-tokens.json"

NO_KEYRING_MESSAGE: str = (
    "Aucun trousseau système n'est disponible pour stocker les jetons d'authentification. "
    "Sous macOS, le Trousseau est utilisé automatiquement ; sur Linux ou en CI, installez "
    "un backend compatible (ex. keyrings.alt). En développement uniquement, passez "
    "--insecure-file-store pour stocker les jetons dans un fichier 0600."
)


class TokenStoreError(Exception):
    """Échec du stockage des jetons (entrée corrompue, erreur d'I/O…)."""


class NoKeyringAvailableError(TokenStoreError):
    """Aucun trousseau OS disponible et pas de fichier de développement demandé."""


def _normalize_server(api_base_url: str) -> str:
    """Clé stable par serveur : URL sans espaces ni barre finale."""
    key = api_base_url.strip().rstrip("/")
    return key or api_base_url


def _encode(pair: TokenPair) -> str:
    return json.dumps({"access": pair.access, "refresh": pair.refresh}, separators=(",", ":"))


def _pair_from_data(data: object, *, source: str) -> TokenPair:
    if not isinstance(data, dict):
        raise TokenStoreError(f"Entrée de jetons invalide ({source}) : structure inattendue.")
    access = data.get("access")
    refresh = data.get("refresh")
    if not isinstance(access, str) or not access:
        raise TokenStoreError(f"Entrée de jetons invalide ({source}) : champ « access » manquant.")
    if not isinstance(refresh, str) or not refresh:
        raise TokenStoreError(f"Entrée de jetons invalide ({source}) : champ « refresh » manquant.")
    return TokenPair(access=access, refresh=refresh)


def _decode(raw: str, *, source: str) -> TokenPair:
    try:
        data = json.loads(raw)
    except ValueError as exc:
        raise TokenStoreError(f"Entrée de jetons illisible ({source}) : JSON corrompu.") from exc
    return _pair_from_data(data, source=source)


class _KeyringBackend:
    """Trousseau OS via ``keyring`` (service + URL du serveur comme clé)."""

    def __init__(self, server_key: str) -> None:
        self._server_key = server_key

    def save(self, pair: TokenPair) -> None:
        try:
            keyring.set_password(KEYRING_SERVICE, self._server_key, _encode(pair))
        except NoKeyringError as exc:
            raise NoKeyringAvailableError(NO_KEYRING_MESSAGE) from exc
        except KeyringError as exc:
            raise TokenStoreError(f"Écriture dans le trousseau impossible : {exc}") from exc

    def load(self) -> TokenPair | None:
        try:
            raw = keyring.get_password(KEYRING_SERVICE, self._server_key)
        except NoKeyringError as exc:
            raise NoKeyringAvailableError(NO_KEYRING_MESSAGE) from exc
        except KeyringError as exc:
            raise TokenStoreError(f"Lecture du trousseau impossible : {exc}") from exc
        if raw is None:
            return None
        return _decode(raw, source="trousseau")

    def delete(self) -> None:
        try:
            keyring.delete_password(KEYRING_SERVICE, self._server_key)
        except NoKeyringError as exc:
            raise NoKeyringAvailableError(NO_KEYRING_MESSAGE) from exc
        except PasswordDeleteError:
            return  # Idempotence : l'entrée était déjà partie.
        except KeyringError as exc:
            raise TokenStoreError(f"Suppression du trousseau impossible : {exc}") from exc


class _FileBackend:
    """Fichier JSON 0600 (développement uniquement) ; une entrée par serveur.

    Écriture atomique : écriture dans un fichier temporaire du même dossier,
    ``chmod 0600`` puis ``os.replace`` — le fichier final n'est jamais partiel.
    """

    def __init__(self, path: Path, server_key: str) -> None:
        self._path = path
        self._server_key = server_key

    def _read_all(self) -> dict[str, object] | None:
        if not self._path.exists():
            return None
        try:
            raw = self._path.read_text(encoding="utf-8")
        except OSError as exc:
            raise TokenStoreError(f"Lecture du fichier de jetons impossible : {exc}") from exc
        try:
            data = json.loads(raw)
        except ValueError as exc:
            raise TokenStoreError(
                f"Fichier de jetons corrompu ({self._path}) : JSON invalide."
            ) from exc
        if not isinstance(data, dict):
            raise TokenStoreError(
                f"Fichier de jetons corrompu ({self._path}) : structure inattendue."
            )
        return data

    def _write_all(self, data: dict[str, object]) -> None:
        tmp = self._path.with_name(self._path.name + ".tmp")
        try:
            with tmp.open("w", encoding="utf-8") as fh:
                fh.write(json.dumps(data, ensure_ascii=False))
                fh.flush()
                os.fsync(fh.fileno())
            os.chmod(tmp, 0o600)
            os.replace(tmp, self._path)
        except OSError as exc:
            with contextlib.suppress(OSError):
                tmp.unlink()
            raise TokenStoreError(f"Écriture du fichier de jetons impossible : {exc}") from exc

    def _read_all_for_write(self) -> dict[str, object]:
        """Lecture tolérante pour ``save`` : un fichier corrompu est réinitialisé.

        Le contenu illisible n'est de toute façon plus récupérable (aucune perte
        silencieuse : la réinitialisation est journalisée en avertissement).
        """
        try:
            data = self._read_all()
        except TokenStoreError as exc:
            get_logger().warning(
                "fichier_jetons_corrompu_reinitialise",
                path=str(self._path),
                detail=str(exc),
            )
            return {}
        return data or {}

    def save(self, pair: TokenPair) -> None:
        data = self._read_all_for_write()
        data[self._server_key] = {"access": pair.access, "refresh": pair.refresh}
        self._write_all(data)

    def load(self) -> TokenPair | None:
        data = self._read_all()
        if data is None:
            return None
        entry = data.get(self._server_key)
        if entry is None:
            return None
        return _pair_from_data(entry, source=f"fichier {self._path}")

    def delete(self) -> None:
        data = self._read_all()
        if data is None or self._server_key not in data:
            return
        del data[self._server_key]
        self._write_all(data)


class TokenStore:
    """Stockage des jetons d'authentification, par serveur (``api_base_url``).

    Par défaut : trousseau de l'OS via ``keyring``. Sans trousseau disponible,
    les opérations lèvent :class:`NoKeyringAvailableError` avec un message clair.
    En développement uniquement : ``insecure_file_store=True`` → fichier JSON 0600
    dans le dossier de données + avertissement visible (le drapeau CLI
    ``--insecure-file-store`` active ce mode, trousseau ou non).

    Utilisation typique (CLI) : ``await store.load()`` en pré-vol — c'est aussi
    la sonde qui révèle l'absence de trousseau avant de lancer le flux device.
    """

    def __init__(self, api_base_url: str, *, insecure_file_store: bool = False) -> None:
        self._server_key = _normalize_server(api_base_url)
        if insecure_file_store:
            file_path = paths.data_dir() / INSECURE_TOKENS_FILE
            get_logger().warning(
                "jetons_stockes_fichier_insecurable",
                path=str(file_path),
                detail="Développement uniquement : jetons en clair dans un fichier 0600.",
            )
            self._backend: _KeyringBackend | _FileBackend = _FileBackend(
                file_path, self._server_key
            )
            self._backend_name = "fichier (insecure)"
        else:
            self._backend = _KeyringBackend(self._server_key)
            self._backend_name = "trousseau"

    async def save(self, pair: TokenPair) -> None:
        """Persiste la paire de jetons (écriture atomique — sûre pour la rotation)."""
        await asyncio.to_thread(self._backend.save, pair)
        get_logger().info("jetons_stockes", backend=self._backend_name, server=self._server_key)

    async def load(self) -> TokenPair | None:
        """Retourne la paire stockée, ou ``None`` s'il n'y a pas de session."""
        return await asyncio.to_thread(self._backend.load)

    async def delete(self) -> None:
        """Supprime les jetons locaux (idempotent)."""
        await asyncio.to_thread(self._backend.delete)
        get_logger().info("jetons_supprimes", backend=self._backend_name, server=self._server_key)
