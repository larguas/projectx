"""Modèles pydantic des blocs d'acquisition (protocole v1.0).

Deux couches de validation complémentaires :

- ces modèles (représentation interne) : construction ergonomique, invariants
  croisés, erreurs ``pydantic.ValidationError`` localisées ;
- ``schema.validate_block()`` : le contrat fil strict, validé contre la copie
  embarquée de ``shared/protocol/block.schema.json``.

Les timestamps sont des ``datetime`` UTC (aware) en mémoire et sont sérialisés
au format fil ISO-8601 avec suffixe ``Z`` (ex. ``2026-11-09T18:30:00.000000Z``).
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from datetime import UTC, datetime
from enum import StrEnum
from typing import Any

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    field_serializer,
    field_validator,
    model_validator,
)

from emg_agent.protocol.versions import PROTOCOL_VERSION

#: Nombre JSON (entier ou flottant) — le schéma accepte les deux.
Number = int | float


class DataType(StrEnum):
    """Type de signal d'un bloc (un seul par bloc — PROTOCOL.md §2)."""

    EMG_RAW = "emg_raw"
    EMG_RECTIFIED = "emg_rectified"
    EMG_ENVELOPE = "emg_envelope"
    IMU_ACCEL = "imu_accel"
    IMU_GYRO = "imu_gyro"


class Source(StrEnum):
    """Origine du client (``metadata.source``)."""

    PC_AGENT = "pc_agent"
    MOBILE = "mobile"
    IMPORT = "import"


class ConnectionType(StrEnum):
    """Connexion capteur→client (``metadata.connection_type``)."""

    BLE = "ble"
    USB = "usb"
    SERIAL = "serial"
    OTHER = "other"


def _to_utc(value: datetime) -> datetime:
    if value.tzinfo is None:
        raise ValueError(
            "timestamp sans fuseau horaire : fournir un datetime UTC (aware), ex. datetime.now(UTC)"
        )
    return value.astimezone(UTC)


def iso_z(value: datetime) -> str:
    """Sérialisation fil : ISO-8601 UTC, microsecondes, suffixe ``Z``."""
    return value.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%S.%f") + "Z"


class ChannelData(BaseModel):
    """Un canal du bloc (schéma : champs fixes, pas de champ supplémentaire)."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    channel_id: str = Field(min_length=1)
    units: str = Field(min_length=1)
    samples: list[Number]


class BlockMetadata(BaseModel):
    """Métadonnées optionnelles (schéma : champs supplémentaires autorisés)."""

    model_config = ConfigDict(frozen=True, extra="allow")

    source: Source | None = None
    connection_type: ConnectionType | None = None
    device_model: str | None = Field(default=None, min_length=1)
    client_version: str | None = Field(default=None, min_length=1)


class Block(BaseModel):
    """Bloc d'acquisition conforme au protocole v1.0 (schéma embarqué).

    Immuable : un bloc ne change plus une fois construit ; pour mettre à jour
    ``client_sent_at`` à chaque tentative d'envoi (P07), utiliser
    ``block.model_copy(update={...})`` — l'idempotence backend compare le contenu.
    """

    model_config = ConfigDict(frozen=True, extra="forbid")

    protocol_version: str = PROTOCOL_VERSION
    session_id: str = Field(min_length=1)
    device_id: str = Field(min_length=1)
    sequence_number: int = Field(ge=0)
    acquisition_timestamp: datetime
    client_sent_at: datetime
    sample_rate: Number = Field(gt=0)
    data_type: DataType
    channels: list[ChannelData] = Field(min_length=1)
    calibration: dict[str, Any] | None = None
    metadata: BlockMetadata | None = None
    sample_timestamps: list[Number] | None = None
    dropped_samples: int | None = Field(default=None, ge=0)

    @field_validator("acquisition_timestamp", "client_sent_at", mode="after")
    @classmethod
    def _ensure_utc(cls, value: datetime) -> datetime:
        return _to_utc(value)

    @model_validator(mode="after")
    def _check_consistency(self) -> Block:
        if self.protocol_version != PROTOCOL_VERSION:
            raise ValueError(
                f"version de protocole non supportée : {self.protocol_version!r} "
                f"(attendu {PROTOCOL_VERSION!r})"
            )
        lengths = sorted({len(channel.samples) for channel in self.channels})
        if len(lengths) > 1:
            raise ValueError(
                "tous les canaux d'un bloc doivent avoir le même nombre d'échantillons "
                f"(obtenu : {lengths})"
            )
        count = lengths[0]
        if self.sample_timestamps is not None and len(self.sample_timestamps) != count:
            raise ValueError(
                "sample_timestamps doit contenir un timestamp par échantillon "
                f"({len(self.sample_timestamps)} fournis, {count} attendus)"
            )
        return self

    @field_serializer("acquisition_timestamp", "client_sent_at")
    def _serialize_utc(self, value: datetime) -> str:
        return iso_z(value)

    def to_wire(self) -> dict[str, Any]:
        """Format fil (JSON) : la forme exacte envoyée au backend.

        Les champs optionnels sont **omis** quand ils sont absents, jamais
        sérialisés en ``null`` : le schéma strict v1.0 ne tolère pas de null
        sur ``calibration``, ``metadata``, ``sample_timestamps`` ni
        ``dropped_samples`` — et leurs sous-champs non plus (ex.
        ``metadata.source``).
        """
        return self.model_dump(mode="json", exclude_none=True)


def make_block(
    *,
    session_id: str,
    device_id: str,
    sequence_number: int,
    acquisition_timestamp: datetime,
    sample_rate: Number,
    data_type: DataType | str,
    channels: Sequence[tuple[str, str, Sequence[Number]]],
    client_sent_at: datetime | None = None,
    calibration: Mapping[str, Any] | None = None,
    metadata: BlockMetadata | Mapping[str, Any] | None = None,
    sample_timestamps: Sequence[Number] | None = None,
    dropped_samples: int | None = None,
) -> Block:
    """Construit un bloc avec une API ergonomique (canaux en tuples).

    :param channels: un tuple ``(channel_id, units, samples)`` par canal.
    :param client_sent_at: défaut « maintenant » UTC ; l'envoi le met à jour à
        chaque tentative (P07).
    """
    if metadata is None:
        meta = None
    elif isinstance(metadata, BlockMetadata):
        meta = metadata
    else:
        meta = BlockMetadata(**dict(metadata))
    return Block(
        session_id=session_id,
        device_id=device_id,
        sequence_number=sequence_number,
        acquisition_timestamp=acquisition_timestamp,
        client_sent_at=client_sent_at if client_sent_at is not None else datetime.now(UTC),
        sample_rate=sample_rate,
        data_type=DataType(data_type),
        channels=[
            ChannelData(channel_id=channel_id, units=units, samples=list(samples))
            for channel_id, units, samples in channels
        ],
        calibration=dict(calibration) if calibration is not None else None,
        metadata=meta,
        sample_timestamps=list(sample_timestamps) if sample_timestamps is not None else None,
        dropped_samples=dropped_samples,
    )
