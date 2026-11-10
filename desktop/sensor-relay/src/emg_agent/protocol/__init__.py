"""P02 — cœur du protocole d'acquisition (protocole v1.0).

API publique : en-têtes de version (:func:`headers`).
"""

from emg_agent.protocol.versions import CLIENT_TYPE, PROTOCOL_VERSION, client_version, headers

__all__ = [
    "CLIENT_TYPE",
    "PROTOCOL_VERSION",
    "client_version",
    "headers",
]
