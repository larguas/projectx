"""Tests du chargement des profils capteur TOML (P10)."""

from __future__ import annotations

from pathlib import Path

import pytest

from emg_agent.adapters.profiles import (
    default_profile_path,
    list_profiles,
    load_profile,
)
from emg_agent.protocol.models import ConnectionType, DataType


def test_default_profile_is_hypothetical_prototype_v1() -> None:
    profile = load_profile(default_profile_path())
    assert profile.code == "prototype_v1"
    assert profile.connection_type is ConnectionType.BLE
    assert profile.sample_rate == 1000.0
    assert profile.samples_per_frame == 50
    assert profile.counter_bit_width == 32
    assert profile.counter_modulus == 2**32
    assert not profile.has_device_timestamp
    assert len(profile.channels) == 2
    assert all(ch.data_type is DataType.EMG_RAW for ch in profile.channels)
    assert all(ch.scale == 0.1875 for ch in profile.channels)


def test_frame_payload_size_matches_layout() -> None:
    # [compteur u32] + 2 canaux × 50 échantillons i16
    profile = load_profile(default_profile_path())
    assert profile.frame_payload_size == 4 + 2 * 50 * 2


def test_list_profiles_contains_default() -> None:
    profiles = list_profiles()
    assert default_profile_path() in profiles


def test_invalid_profile_raises_value_error(tmp_path: Path) -> None:
    bad = tmp_path / "bad.toml"
    bad.write_text("[model]\ncode = \"x\"\n", encoding="utf-8")  # pas de sampling
    with pytest.raises(ValueError, match="sample_rate"):
        load_profile(bad)

    bad2 = tmp_path / "bad2.toml"
    bad2.write_text("not toml at all {{{", encoding="utf-8")
    with pytest.raises(ValueError, match="illisible"):
        load_profile(bad2)


def test_missing_channels_rejected(tmp_path: Path) -> None:
    no_ch = tmp_path / "nochannels.toml"
    no_ch.write_text(
        "[model]\ncode = \"x\"\n[sampling]\nsample_rate = 100\nsamples_per_frame = 10\n",
        encoding="utf-8",
    )
    with pytest.raises(ValueError, match="canal"):
        load_profile(no_ch)
