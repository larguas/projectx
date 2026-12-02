"""Sécurité de l'API de contrôle locale (P09).

Trois barrières, dans l'ordre :

1. **Jeton** : valeur aléatoire générée à la première installation, conservée
   dans un fichier ``0600`` du dossier de données ; exigé dans l'en-tête
   ``Authorization: Bearer`` (comparaison en temps constant).
2. **Host** : seul le loopback est accepté (``127.0.0.1``, ``localhost``,
   ``::1``) — refuse les rebonds DNS qui pointerait ailleurs.
3. **Origin** : si présent (requête navigateur), doit être une origine
   http sur le loopback — c'est l'origine de l'UI embarquée (P12) — ou
   ``tauri://localhost``, l'origine du webview de la coque native (P17).

Aucun CORS : sans en-tête ``Access-Control-Allow-Origin``, aucun site web ne
peut lire les réponses.
"""

from __future__ import annotations

import hmac
import os
import secrets
from pathlib import Path

import httpx

from emg_agent import paths

#: Nom du fichier de jeton dans le dossier de données (permissions 0600).
TOKEN_FILE_NAME: str = "control-token"

#: Noms d'hôtes autorisés (loopback uniquement).
ALLOWED_HOSTS: frozenset[str] = frozenset({"127.0.0.1", "localhost", "::1"})

#: Origine du webview de la coque Tauri (P17) — celle que ``plugin-http``
#: ajoute automatiquement à chaque requête sortante de la fenêtre native.
#: Seuls les clients locaux peuvent la forger ; elle identifie l'app elle-même,
#: pas un navigateur externe (un page web ne peut jamais la produire).
TAURI_ORIGIN: str = "tauri://localhost"


def token_path() -> Path:
    """Chemin du jeton de contrôle (dossier de données, ``0600``)."""
    return paths.data_dir() / TOKEN_FILE_NAME


def load_or_create_token(path: Path | None = None) -> str:
    """Lit le jeton existant ou en crée un aléatoire (64 hexadécimaux).

    Le fichier est créé ``0600`` dès l'ouverture (pas d'état intermédiaire
    lisible par les autres utilisateurs).
    """
    target = path if path is not None else token_path()
    if target.is_file():
        existing = target.read_text(encoding="utf-8").strip()
        if existing:
            return existing
    token = secrets.token_hex(32)
    fd = os.open(target, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as fh:
        fh.write(token + "\n")
    return token


def verify_token(provided: str | None, expected: str) -> bool:
    """Vérifie le jeton ``Bearer`` (temps constant)."""
    if not provided or not expected:
        return False
    return hmac.compare_digest(provided.strip(), expected)


def bearer_from_header(value: str | None) -> str | None:
    """Extrait le jeton d'un en-tête ``Authorization`` (``None`` si absent/malformé)."""
    if not value:
        return None
    scheme, _, token = value.partition(" ")
    if scheme.strip().lower() != "bearer" or not token.strip():
        return None
    return token.strip()


def _split_host_port(value: str) -> tuple[str, int | None]:
    """Découpe ``host[:port]`` (gère l'IPv6 entre crochets)."""
    v = value.strip()
    if v.startswith("["):
        close = v.find("]")
        host = v[1:close] if close > 0 else v
        rest = v[close + 1 :] if close > 0 else ""
        port: int | None = None
        if rest.startswith(":") and rest[1:].isdigit():
            port = int(rest[1:])
        return host.lower(), port
    if ":" in v:
        host, _, port_s = v.rpartition(":")
        port = int(port_s) if port_s.isdigit() else None
        return host.lower(), port
    return v.lower(), None


def host_allowed(host_header: str | None) -> bool:
    """Le ``Host`` est-il du loopback ? (le port n'est pas vérifié : le jeton
    reste exigé, et une requête portant un Host loopback arrive bien ici)."""
    if not host_header:
        return False
    host, _ = _split_host_port(host_header)
    return host in ALLOWED_HOSTS


def origin_allowed(origin_header: str | None) -> bool:
    """L'``Origin`` (requête navigateur) est-il une origine autorisée ?

    Une origine absente (requête non navigateur, CLI) est acceptée : le jeton
    fait le travail. ``null`` (page ``file://``) est refusé. L'origine de la
    coque Tauri (``tauri://localhost``) est acceptée — c'est celle que
    ``plugin-http`` ajoute à chaque requête sortante de l'app native (P17).
    Les origines http du loopback restent acceptées (UI embarquée P12).
    """
    if origin_header is None:
        return True  # requête non navigateur (CLI) : le jeton fait le travail
    value = origin_header.strip()
    if not value or value.lower() == "null":
        return False  # origine absente ou page file:// : refusé
    if value.lower() == TAURI_ORIGIN:
        return True  # webview de la coque native (P17)
    try:
        url = httpx.URL(value)
    except httpx.InvalidURL:
        return False
    if url.scheme != "http":
        return False
    return (url.host or "").lower() in ALLOWED_HOSTS
