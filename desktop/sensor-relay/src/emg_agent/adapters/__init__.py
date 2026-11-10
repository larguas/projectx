"""P03/P10/P11 — interface capteur, replay, BLE, série, profils."""

from emg_agent.adapters.base import (
    AdapterConnectionError,
    AdapterDisconnected,
    AdapterError,
    AdapterNotFound,
    SensorAdapter,
)
from emg_agent.adapters.replay import ReplayAdapter, ReplayFaults
from emg_agent.adapters.synthetic import SyntheticAdapter
from emg_agent.adapters.types import (
    AdapterEvent,
    AdapterEventKind,
    ChannelSpec,
    SampleFrame,
    SensorDescriptor,
    SensorInfo,
)

__all__ = [
    "AdapterConnectionError",
    "AdapterDisconnected",
    "AdapterError",
    "AdapterEvent",
    "AdapterEventKind",
    "AdapterNotFound",
    "ChannelSpec",
    "ReplayAdapter",
    "ReplayFaults",
    "SampleFrame",
    "SensorAdapter",
    "SensorDescriptor",
    "SensorInfo",
    "SyntheticAdapter",
]
