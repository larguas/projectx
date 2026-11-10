"""P02 — blocs, encodage, séquences, horloge d'acquisition (protocole v1.0).

API publique du cœur de protocole :

- modèles ``Block`` / ``ChannelData`` / ``BlockMetadata`` + enums ;
- validation par le schéma JSON embarqué (:func:`validate_block`) ;
- encodage JSON+gzip (:class:`JsonGzipEncoder`) — le binaire reste un stub ;
- compteurs de séquence par flux (:class:`SequenceCounter`) ;
- horloge d'acquisition sans dérive cumulée (:class:`AcquisitionClock`) ;
- en-têtes de version (:func:`headers`).
"""

from emg_agent.protocol.clock import AcquisitionClock
from emg_agent.protocol.encoding import (
    BinaryEncoder,
    BlockEncoder,
    JsonGzipEncoder,
    decode_json_gzip,
)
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
from emg_agent.protocol.schema import (
    SCHEMA_FILE_NAME,
    BlockValidationError,
    load_schema,
    schema_path,
    validate_block,
)
from emg_agent.protocol.sequence import (
    InMemorySequenceStore,
    SequenceCounter,
    SequenceStore,
    StreamKey,
)
from emg_agent.protocol.versions import CLIENT_TYPE, PROTOCOL_VERSION, client_version, headers

__all__ = [
    "CLIENT_TYPE",
    "PROTOCOL_VERSION",
    "SCHEMA_FILE_NAME",
    "AcquisitionClock",
    "BinaryEncoder",
    "Block",
    "BlockEncoder",
    "BlockMetadata",
    "BlockValidationError",
    "ChannelData",
    "ConnectionType",
    "DataType",
    "InMemorySequenceStore",
    "JsonGzipEncoder",
    "SequenceCounter",
    "SequenceStore",
    "Source",
    "StreamKey",
    "client_version",
    "decode_json_gzip",
    "headers",
    "iso_z",
    "load_schema",
    "make_block",
    "schema_path",
    "validate_block",
]
