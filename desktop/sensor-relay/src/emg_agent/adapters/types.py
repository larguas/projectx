from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from datetime import datetime
from enum import StrEnum

from emg_agent.protocol.models import ConnectionType, DataType


class AdapterEventKind(StrEnum):
    CONNECTED = "connected"
    DISCONNECTED = "disconnected"
    ERROR = "error"
    BATTERY = "battery"
    RECONNECTING = "reconnecting"


@dataclass(frozen=True, slots=True)
class SensorDescriptor:
    """Identifiant de découverte d'un capteur."""

    identifier: str
    name: str
    transport: ConnectionType


@dataclass(frozen=True, slots=True)
class ChannelSpec:
    """Spécification d'un canal exposé par le capteur."""

    id: str
    data_type: DataType
    units: str
    sample_rate: float
    resolution: int | None = None
    scale: float | None = None


@dataclass(frozen=True, slots=True)
class SensorInfo:
    """Informations d'un capteur connecté."""

    model_code: str
    serial_number: str | None
    firmware: str | None
    channels: tuple[ChannelSpec, ...]


@dataclass(frozen=True, slots=True)
class SampleFrame:
    """Une trame d'échantillons produite par l'adaptateur."""

    values: Mapping[str, tuple[float, ...]]
    host_monotonic_ns: int
    device_counter: int | None = None
    device_timestamp: datetime | None = None


@dataclass(frozen=True, slots=True)
class AdapterEvent:
    """Événement émis par un adaptateur ou le gestionnaire."""

    kind: AdapterEventKind
    descriptor: SensorDescriptor | None = None
    info: SensorInfo | None = None
    error: str | None = None
    battery_level: float | None = None
    attempt: int | None = None
    detail: str | None = None
