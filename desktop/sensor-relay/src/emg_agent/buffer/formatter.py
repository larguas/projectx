"""Formatter : construit les blocs protocole à partir des segments bufferisés."""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from datetime import datetime
from typing import Any

from emg_agent.adapters.types import ChannelSpec, SensorInfo
from emg_agent.collector.events import QualityReport
from emg_agent.protocol.models import Block, BlockMetadata, DataType, Source, make_block
from emg_agent.protocol.schema import validate_block
from emg_agent.protocol.sequence import SequenceCounter
from emg_agent.protocol.versions import client_version


@dataclass(frozen=True, slots=True)
class ChannelMapping:
    """Mappage capteur -> backend."""

    backend_channel_id: str
    units: str | None = None


@dataclass(frozen=True, slots=True)
class Segment:
    """Segment prêt à formater en un bloc."""

    session_id: str
    device_id: str
    data_type: DataType
    sample_rate: float
    acquisition_timestamp: datetime
    channels: dict[str, list[float]]  # key = sensor channel id
    sample_timestamps: list[float] | None = None
    dropped_samples: int = 0
    connection_type: Any = None  # protocol.models.ConnectionType
    device_model: str | None = None


class Formatter:
    """Construit et valide les blocs protocole."""

    def __init__(
        self,
        *,
        sequence: SequenceCounter,
        sensor_info: SensorInfo | None = None,
        channel_mappings: Mapping[str, ChannelMapping] | None = None,
        metadata_base: BlockMetadata | None = None,
        quality: QualityReport | None = None,
    ) -> None:
        self.sequence = sequence
        self.sensor_info = sensor_info
        self.channel_mappings: dict[str, ChannelMapping] = dict(channel_mappings or {})
        self.metadata_base = metadata_base
        self.quality = quality

    def _spec_for(self, sensor_channel_id: str) -> ChannelSpec | None:
        if self.sensor_info is None:
            return None
        for ch in self.sensor_info.channels:
            if ch.id == sensor_channel_id:
                return ch
        return None

    def format(self, segment: Segment) -> Block:
        channel_tuples: list[tuple[str, str, list[float]]] = []
        for sensor_cid, samples in segment.channels.items():
            mapping = self.channel_mappings.get(sensor_cid)
            spec = self._spec_for(sensor_cid)
            backend_id = mapping.backend_channel_id if mapping else sensor_cid
            if mapping and mapping.units:
                units = mapping.units
            elif spec:
                units = spec.units
            else:
                units = "unknown"
            channel_tuples.append((backend_id, units, list(samples)))

        meta = BlockMetadata(
            source=Source.PC_AGENT,
            connection_type=segment.connection_type,
            device_model=segment.device_model
            or (self.sensor_info.model_code if self.sensor_info else None),
            client_version=client_version(),
        )
        # merge with base metadata if provided (base wins for non-None?)
        if self.metadata_base is not None:
            meta = BlockMetadata(
                source=self.metadata_base.source or meta.source,
                connection_type=self.metadata_base.connection_type or meta.connection_type,
                device_model=self.metadata_base.device_model or meta.device_model,
                client_version=self.metadata_base.client_version or meta.client_version,
            )

        seq = self.sequence.next(segment.session_id, segment.device_id, segment.data_type)
        # client_sent_at laissé "vide" fonctionnellement: placeholder = acquisition_timestamp,
        # P07 le mettra à jour à chaque tentative via model_copy.
        block = make_block(
            session_id=segment.session_id,
            device_id=segment.device_id,
            sequence_number=seq,
            acquisition_timestamp=segment.acquisition_timestamp,
            client_sent_at=segment.acquisition_timestamp,
            sample_rate=segment.sample_rate,
            data_type=segment.data_type,
            channels=channel_tuples,
            metadata=meta,
            sample_timestamps=segment.sample_timestamps,
            dropped_samples=segment.dropped_samples if segment.dropped_samples else None,
        )
        # validation contre le schéma partagé (format fil)
        validate_block(block.to_wire())
        if self.quality is not None:
            sample_count = len(next(iter(segment.channels.values()))) if segment.channels else 0
            self.quality.inc_blocks(sample_count)
        return block
