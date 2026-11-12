"""Fichier d'exécution du daemon (P09) : port réel, PID, horodatage.

Le daemon écrit ce fichier après avoir trouvé un port disponible ; la CLI et
l'UI le lisent pour savoir où se connecter. Réécriture atomique (``tmp`` +
``os.replace``), permissions ``0600``.
"""

from __future__ import annotations

import contextlib
import json
import os
import socket
import tempfile
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path

from emg_agent import paths

RUNTIME_FILE_NAME: str = "daemon.json"


def runtime_file(path: Path | None = None) -> Path:
    """Chemin du fichier d'exécution (dossier de données utilisateur)."""
    return path if path is not None else paths.data_dir() / RUNTIME_FILE_NAME


@dataclass(frozen=True)
class RuntimeInfo:
    port: int
    pid: int
    started_at: str


def write_runtime(port: int, pid: int, path: Path | None = None) -> Path:
    """Écrit le fichier d'exécution de façon atomique (``0600``)."""
    target = runtime_file(path)
    payload = json.dumps(
        {"port": port, "pid": pid, "started_at": datetime.now(UTC).isoformat()},
        ensure_ascii=False,
    )
    fd, tmp_name = tempfile.mkstemp(dir=str(target.parent), prefix=".daemon-", suffix=".tmp")
    try:
        os.fchmod(fd, 0o600)
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            fh.write(payload + "\n")
        os.replace(tmp_name, target)
    except BaseException:
        with contextlib.suppress(OSError):
            os.unlink(tmp_name)
        raise
    return target


def read_runtime(path: Path | None = None) -> RuntimeInfo | None:
    """Lit le fichier d'exécution (``None`` s'il est absent ou invalide)."""
    target = runtime_file(path)
    try:
        raw = json.loads(target.read_text(encoding="utf-8"))
        return RuntimeInfo(
            port=int(raw["port"]), pid=int(raw["pid"]), started_at=str(raw.get("started_at", ""))
        )
    except (OSError, ValueError, KeyError, TypeError):
        return None


def remove_runtime(path: Path | None = None) -> None:
    """Supprime le fichier d'exécution (best effort)."""
    with contextlib.suppress(OSError):
        runtime_file(path).unlink()


def pid_alive(pid: int) -> bool:
    """Le processus ``pid`` existe-t-il ? (signal 0, droits POSIX requis)."""
    if pid <= 0:
        return False
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    except PermissionError:
        return True
    except OSError:
        return False
    return True


def find_free_port(preferred: int) -> int:
    """Retourne ``preferred`` s'il est libre sur 127.0.0.1, sinon un port libre.

    Le port retourné n'est pas réservé : le daemon doit l'écouter juste après
    (la fenêtre de course est acceptée — le jeton protège la ressource).
    """
    for candidate in (preferred, 0):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
            try:
                sock.bind(("127.0.0.1", candidate))
            except OSError:
                continue
            if candidate == 0:
                return int(sock.getsockname()[1])
            return preferred
    raise RuntimeError("Aucun port libre trouvé pour l'API de contrôle locale.")
