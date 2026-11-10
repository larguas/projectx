"""Tests d'encodage des blocs (P02) : JSON+gzip par défaut, stub binaire.

Le test de taille mesure le gain de gzip sur un exemple réaliste
(8 canaux EMG, 256 échantillons, soit ~512 ms à 500 Hz) et l'affiche pour le
compte rendu de la feature.
"""

from __future__ import annotations

import gzip
import json
import random
from datetime import UTC, datetime

import pytest

from emg_agent.protocol.encoding import BinaryEncoder, JsonGzipEncoder, decode_json_gzip
from emg_agent.protocol.models import Block, DataType, make_block
from emg_agent.protocol.schema import validate_block

NOW = datetime(2026, 11, 9, 18, 30, 0, tzinfo=UTC)


def _realistic_block() -> Block:
    """Bloc réaliste : 8 canaux, 256 échantillons (~512 ms à 500 Hz)."""
    rng = random.Random(42)  # déterministe : taille mesurable et reproductible
    channels = [
        (f"ch_{i:02d}", "uV", [round(rng.uniform(-300.0, 300.0), 1) for _ in range(256)])
        for i in range(8)
    ]
    return make_block(
        session_id="ses_01JABCDEF",
        device_id="dev_emg_01",
        sequence_number=42,
        acquisition_timestamp=NOW,
        client_sent_at=NOW,
        sample_rate=500.0,
        data_type=DataType.EMG_RAW,
        channels=channels,
        calibration={"gain": 1000, "offset_uV": 0},
        metadata={
            "source": "pc_agent",
            "connection_type": "ble",
            "device_model": "prototype_v1",
            "client_version": "0.1.0",
        },
    )


def test_round_trip_identity() -> None:
    block = _realistic_block()
    payload = JsonGzipEncoder().encode(block)
    decoded = decode_json_gzip(payload)
    assert decoded == block.to_wire()  # identité au format fil
    validate_block(decoded)  # le décodé est encore conforme au schéma


def test_payload_is_gzip() -> None:
    payload = JsonGzipEncoder().encode(_realistic_block())
    assert payload[:2] == b"\x1f\x8b"  # magique gzip
    json.loads(gzip.decompress(payload).decode("utf-8"))  # décompressible


def test_output_is_deterministic() -> None:
    # mtime=0 dans l'en-tête gzip : même bloc → mêmes octets (idempotence, tests).
    block = _realistic_block()
    encoder = JsonGzipEncoder()
    assert encoder.encode(block) == encoder.encode(block)


def test_gzip_reduces_size_on_realistic_block() -> None:
    block = _realistic_block()
    raw = json.dumps(block.to_wire(), separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    payload = JsonGzipEncoder().encode(block)
    print(
        f"\n[bloc réaliste] JSON brut : {len(raw)} octets ; gzip : {len(payload)} "
        f"octets (ratio x{len(raw) / len(payload):.1f})"
    )
    assert len(payload) < len(raw) / 2, "gzip doit au moins diviser la taille par deux"


def test_content_headers_follow_protocol() -> None:
    # PROTOCOL.md §2 : JSON avec Content-Encoding: gzip (pas de media type binaire).
    assert JsonGzipEncoder.content_type == "application/json"
    assert JsonGzipEncoder.content_encoding == "gzip"


def test_invalid_compresslevel_rejected() -> None:
    with pytest.raises(ValueError, match="compresslevel"):
        JsonGzipEncoder(compresslevel=0)


def test_binary_encoder_is_a_documented_stub() -> None:
    with pytest.raises(NotImplementedError, match="SENSOR_FINDINGS"):
        BinaryEncoder().encode(_realistic_block())
    assert BinaryEncoder.content_type == "application/x-emg-block"
