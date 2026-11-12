"""P12 — UI locale statique embarquée dans le package.

Le build React+Vite du projet ``desktop/sensor-relay-ui/`` est copié dans
``src/emg_agent/ui/static/`` par ``make build-ui`` ; l'API locale la sert sur
``http://127.0.0.1:<port>/ui`` (barrières Host loopback, pas de CORS).
"""

from __future__ import annotations

from pathlib import Path


def static_dir() -> Path | None:
    """Dossier des assets construits, ou ``None`` si l'UI n'a pas été buildée."""
    candidate = Path(__file__).resolve().parent / "static"
    return candidate if (candidate / "index.html").is_file() else None
