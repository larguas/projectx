"""Tests des modèles pydantic de blocs (P02).

Ces tests couvrent la couche interne (construction ergonomique, invariants
croisés, immutabilité) ; la conformité au contrat fil est couverte par
``test_schema.py`` via ``validate_block``.
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta, timezone
from typing import Any

import pytest
from pydantic import ValidationError

from emg_agent.protocol.models import (
    Block,
    BlockMetadata,
    ChannelData,
    DataType,
    Source,
    iso_z,
    make_block,
)

NOW = datetime(2026, 11, 9, 18, 30, 0, tzinfo=UTC)


def _block(**overrides: object) -> Block:
    # ``dict[str, Any]`` : mypy ne peut pas vérifier un ``**kwargs`` générique,
    # et les tests de ce fichier veulent justement pouvoir passer des valeurs
    # invalides (dates naïves, longueurs incohérentes, etc.).
    kwargs: dict[str, Any] = {
        "session_id": "ses_01JABCDEF",
        "device_id": "dev_emg_01",
        "sequence_number": 42,
        "acquisition_timestamp": NOW,
        "client_sent_at": NOW,
        "sample_rate": 500.0,
        "data_type": DataType.EMG_RAW,
        "channels": [("ch_01", "uV", [1.0, 2.0, 3.0]), ("ch_02", "uV", [4.0, 5.0, 6.0])],
    }
    kwargs.update(overrides)
    return make_block(**kwargs)


def test_valid_block_builds_and_keeps_fields() -> None:
    block = _block()
    assert block.session_id == "ses_01JABCDEF"
    assert block.protocol_version == "1.0"
    assert [channel.channel_id for channel in block.channels] == ["ch_01", "ch_02"]
    assert all(isinstance(channel, ChannelData) for channel in block.channels)


def test_iso_z_serialization() -> None:
    assert iso_z(NOW) == "2026-11-09T18:30:00.000000Z"
    # Un instant non-UTC est converti en UTC avant sérialisation (20:30 +02:00 = 18:30 Z).
    paris = datetime(2026, 11, 9, 20, 30, tzinfo=timezone(timedelta(hours=2)))
    assert iso_z(paris) == "2026-11-09T18:30:00.000000Z"


def test_wire_format_uses_iso_z_strings() -> None:
    wire = _block().to_wire()
    assert wire["acquisition_timestamp"] == "2026-11-09T18:30:00.000000Z"
    assert wire["client_sent_at"] == "2026-11-09T18:30:00.000000Z"
    assert wire["data_type"] == "emg_raw"  # valeur fil de l'enum


def test_wire_omits_absent_optional_fields() -> None:
    # Le schéma strict n'accepte pas de ``null`` : un champ absent est omis.
    wire = _block().to_wire()
    assert "calibration" not in wire
    assert "metadata" not in wire
    assert "sample_timestamps" not in wire
    assert "dropped_samples" not in wire


def test_wire_metadata_omits_unset_fields() -> None:
    # Même règle pour les sous-champs de ``metadata`` (ex. ``source`` est un enum).
    wire = _block(metadata={"source": "pc_agent"}).to_wire()
    assert wire["metadata"] == {"source": "pc_agent"}


def test_naive_datetime_rejected() -> None:
    naive = NOW.replace(tzinfo=None)
    with pytest.raises(ValidationError, match="sans fuseau horaire"):
        _block(acquisition_timestamp=naive)


def test_non_aware_client_sent_at_rejected() -> None:
    with pytest.raises(ValidationError, match="sans fuseau horaire"):
        _block(client_sent_at=NOW.replace(tzinfo=None))


def test_unsupported_protocol_version_rejected() -> None:
    with pytest.raises(ValidationError, match="version de protocole non supportée"):
        Block(
            protocol_version="0.9",
            session_id="s",
            device_id="d",
            sequence_number=0,
            acquisition_timestamp=NOW,
            client_sent_at=NOW,
            sample_rate=100.0,
            data_type=DataType.EMG_RAW,
            channels=[ChannelData(channel_id="c", units="uV", samples=[1.0])],
        )


def test_mismatched_channel_lengths_rejected() -> None:
    with pytest.raises(ValidationError, match="même nombre d'échantillons"):
        _block(channels=[("ch_01", "uV", [1.0, 2.0]), ("ch_02", "uV", [1.0])])


def test_sample_timestamps_length_must_match_samples() -> None:
    with pytest.raises(ValidationError, match="un timestamp par échantillon"):
        _block(sample_timestamps=[0.0, 2.0])  # 3 échantillons par canal


def test_block_is_frozen() -> None:
    block = _block()
    with pytest.raises(ValidationError):
        block.sequence_number = 43


def test_channel_is_frozen_and_forbids_extras() -> None:
    channel = ChannelData(channel_id="ch_01", units="uV", samples=[1.0])
    with pytest.raises(ValidationError):
        channel.units = "raw"
    # ``model_validate`` : contourne la signature statique pour tester le refus
    # d'un champ inconnu (``extra="forbid"``) à l'exécution.
    with pytest.raises(ValidationError, match="Extra inputs"):
        ChannelData.model_validate(
            {"channel_id": "ch_01", "units": "uV", "samples": [1.0], "bogus": 1}
        )


def test_block_forbids_extras_but_metadata_allows_them() -> None:
    # ``model_validate`` : contourne la signature statique pour tester le refus
    # d'un champ inconnu (``extra="forbid"``) à l'exécution.
    data = _block().model_dump()
    data["bogus"] = 1
    with pytest.raises(ValidationError, match="Extra inputs"):
        Block.model_validate(data)
    meta = BlockMetadata.model_validate({"source": "pc_agent", "firmware": "1.2"})
    assert meta.source is Source.PC_AGENT  # str converti en enum
    assert (meta.__pydantic_extra__ or {})["firmware"] == "1.2"  # champ libre accepté


def test_make_block_defaults_client_sent_at_to_now_utc() -> None:
    before = datetime.now(UTC)
    block = make_block(
        session_id="s",
        device_id="d",
        sequence_number=0,
        acquisition_timestamp=NOW,
        sample_rate=100.0,
        data_type="emg_raw",  # str accepté (converti en DataType)
        channels=[("ch_01", "uV", [1.0])],
    )
    after = datetime.now(UTC)
    assert before <= block.client_sent_at <= after
    assert block.data_type is DataType.EMG_RAW
