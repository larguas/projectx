"""Tests de validation par le schéma JSON embarqué (P02).

``validate_block`` opère sur le **format fil** (dict JSON, ``mode="json"``) :
c'est exactement la forme qui part vers le backend et que décrit le schéma.
Le test de dérive garantit que la copie embarquée reste identique à
``shared/protocol/block.schema.json`` (source de vérité).
"""

from __future__ import annotations

import difflib
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import pytest

from emg_agent.protocol.models import DataType, make_block
from emg_agent.protocol.schema import (
    BlockValidationError,
    load_schema,
    schema_path,
    validate_block,
)

NOW = datetime(2026, 11, 9, 18, 30, 0, tzinfo=UTC)


def _wire(**overrides: Any) -> dict[str, Any]:
    """Bloc valide au format fil, éventuellement modifié pour casser un champ."""
    block = make_block(
        session_id="ses_01JABCDEF",
        device_id="dev_emg_01",
        sequence_number=42,
        acquisition_timestamp=NOW,
        client_sent_at=NOW,
        sample_rate=500.0,
        data_type=DataType.EMG_RAW,
        channels=[("ch_01", "uV", [1.0, 2.0, 3.0])],
    )
    wire = block.to_wire()
    wire.update(overrides)
    return wire


def test_valid_block_passes() -> None:
    validate_block(_wire())  # ne lève pas


def test_missing_sample_rate_rejected() -> None:
    wire = _wire()
    del wire["sample_rate"]
    with pytest.raises(BlockValidationError) as excinfo:
        validate_block(wire)
    assert any("sample_rate" in error for error in excinfo.value.errors)


def test_bad_data_type_rejected() -> None:
    with pytest.raises(BlockValidationError) as excinfo:
        validate_block(_wire(data_type="emg_bogus"))
    assert any("emg_bogus" in error for error in excinfo.value.errors)


def test_empty_channels_rejected() -> None:
    with pytest.raises(BlockValidationError):
        validate_block(_wire(channels=[]))


def test_channel_missing_required_field_rejected() -> None:
    wire = _wire()
    del wire["channels"][0]["units"]  # « canal vide » : champ obligatoire manquant
    with pytest.raises(BlockValidationError) as excinfo:
        validate_block(wire)
    assert any("units" in error for error in excinfo.value.errors)


def test_extra_top_level_field_rejected() -> None:
    with pytest.raises(BlockValidationError):
        validate_block(_wire(bogus=1))  # additionalProperties: false en racine


def test_sequence_number_negative_rejected() -> None:
    with pytest.raises(BlockValidationError):
        validate_block(_wire(sequence_number=-1))


def test_sample_rate_zero_rejected() -> None:
    with pytest.raises(BlockValidationError):
        validate_block(_wire(sample_rate=0))


def test_malformed_timestamp_rejected_by_format_checker() -> None:
    # jsonschema ne vérifie pas les formats par défaut : sans checkeur, cette
    # valeur passerait (elle est bien une string). Le test le prouve.
    with pytest.raises(BlockValidationError) as excinfo:
        validate_block(_wire(acquisition_timestamp="hier à 18h"))
    assert any("date-time" in error for error in excinfo.value.errors)


def test_date_only_timestamp_rejected() -> None:
    # Le format date-time exige la partie temporelle, pas une date seule.
    with pytest.raises(BlockValidationError):
        validate_block(_wire(acquisition_timestamp="2026-11-09"))


def test_error_messages_are_usable() -> None:
    wire = _wire(data_type="emg_bogus", sequence_number=-1)
    with pytest.raises(BlockValidationError) as excinfo:
        validate_block(wire)
    errors = excinfo.value.errors
    assert len(errors) == 2  # une erreur par défaut, localisées
    assert all(error.startswith(("data_type", "sequence_number")) for error in errors)
    assert "bloc non conforme" in str(excinfo.value)


def test_load_schema_is_draft_2020_12() -> None:
    schema = load_schema()
    assert schema["$schema"] == "https://json-schema.org/draft/2020-12/schema"
    assert schema_path().name == "block.schema.json"


def _shared_schema_path() -> Path:
    """``shared/protocol/block.schema.json`` vu depuis le dépôt.

    Recherche ascendante depuis le fichier de test (pas de chemin en dur) :
    tests/ → sensor-relay/ → desktop/ → racine du dépôt (qui contient shared/).
    """
    for parent in Path(__file__).resolve().parents:
        candidate = parent / "shared" / "protocol" / "block.schema.json"
        if candidate.is_file():
            return candidate
    raise AssertionError("shared/protocol/block.schema.json introuvable depuis tests/")


def test_embedded_schema_matches_shared() -> None:
    """Test de dérive : la copie embarquée est identique à celle de ``shared/``."""
    embedded = schema_path()
    assert embedded.is_file(), "copie embarquée absente : lancer `make sync-protocol`"
    left, right = embedded.read_bytes(), _shared_schema_path().read_bytes()
    if left != right:
        diff = "\n".join(
            difflib.unified_diff(
                right.decode("utf-8").splitlines(),
                left.decode("utf-8").splitlines(),
                fromfile="shared/protocol/block.schema.json",
                tofile="src/emg_agent/protocol/block.schema.json",
                lineterm="",
            )
        )
        pytest.fail(f"copie embarquée du schéma dérivée de shared/ :\n{diff}")
