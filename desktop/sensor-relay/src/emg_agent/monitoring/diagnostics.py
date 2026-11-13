"""P13 — paquet de diagnostic : archive ZIP sans jetons ni échantillons.

L'archive est assemblée à partir de données sûres par construction :

- ``manifest.json`` : version, date, plateforme ;
- ``config.json``   : vue des réglages **sans secrets** (jamais le fichier TOML brut) ;
- ``status.json`` / ``events.json`` : instantanés de l'API locale si le daemon tourne ;
- ``doctor.txt``    : sortie de ``emg-agent doctor`` (sous-processus) ;
- ``logs/``         : derniers fichiers de logs, tronqués (les logs sont déjà
  masqués par la couche logging — P06).

L'outbox n'est **jamais** copiée (statistiques seulement, dans ``status.json``).
Le test ``tests/test_diagnostics_p13.py`` prouve l'absence de secrets et
d'échantillons dans le contenu final.
"""

from __future__ import annotations

import datetime as dt
import platform
import subprocess
import sys
import zipfile
from pathlib import Path
from typing import Any

#: Nombre maximal de fichiers de logs inclus (les plus récents).
MAX_LOG_FILES: int = 4
#: Taille maximale conservée par fichier de log (derniers octets).
MAX_LOG_BYTES: int = 256 * 1024


def capture_doctor(timeout_s: float = 30.0) -> tuple[str, int]:
    """Sortie textuelle de ``emg-agent doctor`` et son code de retour.

    Tout échec (binaire absent, timeout) est consigné dans le texte avec un
    code de retour négatif : le paquet reste exploitable.
    """
    try:
        proc = subprocess.run(
            [sys.executable, "-m", "emg_agent", "doctor"],
            capture_output=True,
            text=True,
            timeout=timeout_s,
            check=False,
        )
        return f"{proc.stdout}\n{proc.stderr}".strip(), proc.returncode
    except (OSError, subprocess.SubprocessError) as exc:
        return f"(doctor indisponible : {exc.__class__.__name__} : {exc})", -1


def recent_log_files(limit: int = MAX_LOG_FILES) -> list[Path]:
    """Les ``limit`` fichiers de logs les plus récents (tri par horodatage)."""
    from emg_agent import paths

    try:
        files = [p for p in paths.log_dir().iterdir() if p.is_file()]
    except OSError:
        return []
    files.sort(key=lambda p: p.stat().st_mtime, reverse=True)
    return files[:limit]


def build_diagnostics_archive(
    *,
    version: str,
    config_view: dict[str, Any],
    status: dict[str, Any] | None = None,
    events: list[dict[str, Any]] | None = None,
    out_dir: Path | None = None,
) -> Path:
    """Crée l'archive ZIP de diagnostic et renvoie son chemin."""
    target_dir = out_dir if out_dir is not None else _default_out_dir()
    target_dir.mkdir(parents=True, exist_ok=True)
    stamp = dt.datetime.now(dt.UTC).strftime("%Y%m%dT%H%M%SZ")
    archive = target_dir / f"emg-agent-diagnostics-{stamp}.zip"

    manifest = {
        "version": version,
        "generated_at": dt.datetime.now(dt.UTC).isoformat(),
        "platform": platform.platform(),
        "python": sys.version.split()[0],
    }
    doctor_text, doctor_rc = capture_doctor()
    with zipfile.ZipFile(archive, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("manifest.json", _json(manifest))
        zf.writestr("config.json", _json(config_view))
        zf.writestr("status.json", _json(status if status is not None else {"daemon": "absent"}))
        zf.writestr("events.json", _json(events if events is not None else []))
        zf.writestr("doctor.txt", f"code_retour={doctor_rc}\n{doctor_text}")
        for log_file in recent_log_files():
            tail = log_file.read_bytes()[-MAX_LOG_BYTES:]
            zf.writestr(f"logs/{log_file.name}", tail)
    return archive


def _default_out_dir() -> Path:
    from emg_agent import paths

    return paths.data_dir() / "diagnostics"


def _json(data: Any) -> str:
    import json

    return json.dumps(data, ensure_ascii=False, indent=2, default=str) + "\n"
