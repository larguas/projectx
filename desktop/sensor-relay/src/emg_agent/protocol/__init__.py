"""P02 — cœur du protocole d'acquisition (protocole v1.0).

API publique :

- modèles ``Block`` / ``ChannelData`` / ``BlockMetadata`` + enums ;
- en-têtes de version (:func:`headers`).
"""

from emg_agent.protocol.models import (
    Block,
    BlockMetadata,
    ChannelData,
    ConnectionType,
    DataType,
    Source,
    iso_z,
    make_block,
)
from emg_agent.protocol.versions import CLIENT_TYPE, PROTOCOL_VERSION, client_version, headers

__all__ = [
    "CLIENT_TYPE",
    "PROTOCOL_VERSION",
    "Block",
    "BlockMetadata",
    "ChannelData",
    "ConnectionType",
    "DataType",
    "Source",
    "client_version",
    "headers",
    "iso_z",
    "make_block",
]
