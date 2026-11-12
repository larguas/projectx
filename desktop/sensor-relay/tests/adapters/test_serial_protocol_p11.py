"""Tests du décodage série pur (P11) : trames, corruption, resynchronisation."""

from __future__ import annotations

import os
import struct

from emg_agent.adapters.serial_protocol import (
    _HEADER_SIZE,
    crc16_ccitt,
    feed,
    make_frame,
    make_framer_state,
)


def payload(counter: int = 0, size: int = 404) -> bytes:
    return counter.to_bytes(4, "little") + bytes(size - 4)


def test_roundtrip_single_frame() -> None:
    state = make_framer_state()
    out = feed(make_frame(payload()), state)
    assert out == [payload()]
    assert state.invalid_frames == 0 and state.garbage_bytes == 0


def test_multiple_frames_one_feed() -> None:
    state = make_framer_state()
    data = b"".join(make_frame(payload(i)) for i in range(5))
    assert feed(data, state) == [payload(i) for i in range(5)]


def test_frame_split_byte_by_byte() -> None:
    state = make_framer_state()
    frame = make_frame(payload())
    out: list[bytes] = []
    for i in range(len(frame)):
        out.extend(feed(frame[i : i + 1], state))
    assert out == [payload()]


def test_garbage_before_sync_is_counted() -> None:
    state = make_framer_state()
    noise = b"\x00\x01\x02\xa5"  # inclut un faux premier octet de synchro
    out = feed(noise + make_frame(payload()), state)
    assert out == [payload()]
    assert state.garbage_bytes >= len(noise) - 1  # le A5 final a pu servir de resync


def test_corrupt_crc_resyncs_to_next_frame() -> None:
    state = make_framer_state()
    good = make_frame(payload(7))
    bad = make_frame(payload(1), corrupt_crc=True)
    out = feed(bad + good, state)
    assert out == [payload(7)]
    assert state.invalid_frames == 1


def test_bad_length_resyncs_to_next_frame() -> None:
    state = make_framer_state()
    # Longueur gonflée (corruption) puis trame valide.
    bad = b"\xa5\x5a" + struct.pack("<H", 0xFFFF) + bytes(16)
    good = make_frame(payload(3))
    out = feed(bad + good, state)
    assert out == [payload(3)]
    assert state.invalid_frames >= 1


def test_expected_size_mismatch_rejected() -> None:
    state = make_framer_state()
    out = feed(make_frame(payload(size=10)), state, expected_size=404)
    assert out == []
    assert state.invalid_frames == 1


def test_random_noise_robustness() -> None:
    # Des trames valides noyées dans du bruit aléatoire sont toutes reprises.
    state = make_framer_state()
    rng = os.urandom
    noise1, noise2, noise3 = rng(500), rng(700), rng(300)
    data = noise1 + make_frame(payload(1)) + noise2 + make_frame(payload(2)) + noise3
    out = feed(data, state)
    assert [p[:4] for p in out] == [payload(1)[:4], payload(2)[:4]]
    assert state.garbage_bytes >= len(noise1) + len(noise2) + len(noise3) - 8


def test_high_throughput() -> None:
    state = make_framer_state()
    n = 5000
    data = b"".join(make_frame(payload(i)) for i in range(n))
    # Alimenté par morceaux de taille arbitraire.
    out: list[bytes] = []
    for i in range(0, len(data), 777):
        out.extend(feed(data[i : i + 777], state))
    assert len(out) == n
    assert [p[:4] for p in out] == [i.to_bytes(4, "little") for i in range(n)]
    assert state.invalid_frames == 0


def test_crc_known_vector() -> None:
    # CRC-16/CCITT-FALSE de "123456789" = 0x29B1 (vecteur de référence).
    assert crc16_ccitt(b"123456789") == 0x29B1


def test_header_size_constant() -> None:
    assert _HEADER_SIZE == 4
