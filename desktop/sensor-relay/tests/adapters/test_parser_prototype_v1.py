"""Tests du parser pur ``prototype_v1`` (P10) : trames valides, bouclage du
compteur, doublons, trames tronquées/corrompues."""

from __future__ import annotations

import os
import struct

import pytest

from emg_agent.adapters.profiles import default_profile_path, load_profile
from emg_agent.adapters.prototype_v1.parser import ParserState, parse

PROFILE = load_profile(default_profile_path())
STEP = PROFILE.samples_per_frame  # 50


def make_payload(counter: int) -> bytes:
    ch1 = list(range(STEP))
    ch2 = [-i for i in range(STEP)]
    return (
        counter.to_bytes(4, "little")
        + struct.pack(f"<{STEP}h", *ch1)
        + struct.pack(f"<{STEP}h", *ch2)
    )


def test_parse_valid_frame() -> None:
    state = ParserState()
    frames = parse(make_payload(0), PROFILE, state)
    assert len(frames) == 1
    frame = frames[0]
    assert frame.device_counter == 0
    assert set(frame.values) == {"ch_01", "ch_02"}
    assert len(frame.values["ch_01"]) == STEP
    # échelle du profil appliquée (raw → µV hypothétiques)
    assert frame.values["ch_01"][3] == pytest.approx(3 * 0.1875)
    assert frame.values["ch_02"][4] == pytest.approx(-4 * 0.1875)
    assert state.lost_samples == 0 and state.duplicates == 0


def test_consecutive_frames_no_loss() -> None:
    state = ParserState()
    for i in range(5):
        frames = parse(make_payload(i * STEP), PROFILE, state)
        assert len(frames) == 1
    assert state.lost_samples == 0
    assert state.invalid_payloads == 0


def test_gap_counts_lost_samples() -> None:
    state = ParserState()
    assert parse(make_payload(0), PROFILE, state)
    # saut de 3 trames (delta = 150, step = 50) → 2 trames perdues = 100 échantillons
    frames = parse(make_payload(3 * STEP), PROFILE, state)
    assert len(frames) == 1
    assert state.lost_samples == 2 * STEP


def test_counter_wraparound() -> None:
    modulus = PROFILE.counter_modulus
    assert modulus is not None
    state = ParserState()
    assert parse(make_payload(modulus - 60), PROFILE, state)
    # boucle à 2^32 : delta = 100 → une trame perdue (50 échantillons)
    frames = parse(make_payload(40), PROFILE, state)
    assert len(frames) == 1
    assert frames[0].device_counter == 40
    assert state.lost_samples == STEP


def test_duplicate_notification_deduplicated() -> None:
    state = ParserState()
    payload = make_payload(100)
    assert parse(payload, PROFILE, state)
    frames = parse(payload, PROFILE, state)  # même compteur → doublon
    assert frames == []
    assert state.duplicates == 1


def test_truncated_payload_is_invalid() -> None:
    state = ParserState()
    payload = make_payload(0)
    assert parse(payload[:-3], PROFILE, state) == []
    assert state.invalid_payloads == 1
    # le flux reste exploitable ensuite (resynchronisation)
    assert len(parse(make_payload(STEP), PROFILE, state)) == 1


def test_garbage_random_size_is_invalid() -> None:
    state = ParserState()
    for size in (0, 1, 200, 500):
        assert parse(os.urandom(size), PROFILE, state) == []
    assert state.invalid_payloads == 4


def test_backward_counter_is_invalid() -> None:
    state = ParserState()
    assert parse(make_payload(100), PROFILE, state)
    # retour en arrière de 30 échantillons : impossible physiquement
    assert parse(make_payload(120), PROFILE, state) == []
    assert state.invalid_payloads == 1
