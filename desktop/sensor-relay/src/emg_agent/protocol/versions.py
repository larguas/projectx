"""Versions et en-têtes de requête (protocole + client).

Contrat backend : chaque requête porte ``X-Protocol-Version``,
``X-Client-Version`` et ``X-Client-Type: pc_agent`` ; sous la version minimale
supportée, le backend répond ``426 Upgrade Required`` (décision d'architecture n°11).
"""

from __future__ import annotations

import importlib.metadata

#: Version du protocole d'acquisition parlée par le module (= const du schéma v1.0).
PROTOCOL_VERSION: str = "1.0"

#: Type de client envoyé dans ``X-Client-Type`` (contrat backend).
CLIENT_TYPE: str = "pc_agent"


def client_version() -> str:
    """Version du package ``emg-agent`` (métadonnées d'installation)."""
    try:
        return importlib.metadata.version("emg-agent")
    except importlib.metadata.PackageNotFoundError:  # exécution sans installation (dev)
        return "0.0.0+dev"


def headers() -> dict[str, str]:
    """En-têtes de version envoyés avec chaque requête au backend."""
    return {
        "X-Protocol-Version": PROTOCOL_VERSION,
        "X-Client-Version": client_version(),
        "X-Client-Type": CLIENT_TYPE,
    }
