"""Tests de la finalisation de séance (feature 07 §finalisation).

Couvre ``finalize_session`` (service) et la tâche Celery ``finalize_session_data`` :

- relecture des segments par offset → matrice ``(n_canal, Σ n_samp)``, canaux
  manquants écrits en lignes NaN ;
- consolidation en UN fichier ``.npz`` compact au format du fichier de référence
  (``tests/data/sample_emg_imu.npz``), ligne ``RawFile`` (checksum SHA-256, taille) ;
- vérification des séquences manquantes et scellement définitif des segments
  (marqueur ``*.sealed`` sur disque) ;
- idempotence (re-finalisation = mise à jour, pas de doublon) ;
- recalcul final de ``SessionDevice.clock_offset_ms`` ;
- branchement du hook : ``POST /sessions/{id}/complete/`` déclenche la tâche
  (Celery EAGER en test → exécution synchrone, le fichier existe à la réponse).
"""

import hashlib
from uuid import uuid4

import numpy as np

from apps.accounts.tests.helpers import auth_headers, post_json
from apps.measurements.models import RawFile, RawSegment
from apps.measurements.services import finalize_session
from apps.measurements.tasks import finalize_session_data
from apps.measurements.tests.helpers import BASE_TIME, imu_device, make_block, setup_session
from apps.sessions.models import SessionDevice
from core.storage import get_raw_store


def _expected_samples(seq: int, ch: int, n: int) -> list[float]:
    """Miroir de la formule déterministe de ``helpers.make_block`` (mêmes doubles)."""
    return [round((seq * 7 + ch * 13 + i) % 97 / 10.0, 6) for i in range(n)]


def _post(client, session, payload):
    response = post_json(
        client,
        f"/api/v1/sessions/{session.pk}/data/",
        payload,
        **auth_headers(session.athlete.user),
    )
    assert response.status_code == 200, response.data
    return response


class TestFinalizeConsolidation:
    """Relecture des segments par offset → fichier consolidé ``.npz``."""

    def test_blocks_reassembled_into_npz(self, client, owner):
        user, session = owner
        device = session.devices.first().device
        _post(
            client,
            session,
            [make_block(session, device, sequence_number=seq) for seq in range(3)],
        )

        result = finalize_session(session)

        assert result["missing"] == {}
        assert len(result["files"]) == 1
        file_info = result["files"][0]
        expected_path = f"{session.pk}/{device.pk}__emg_raw.npz"
        assert file_info["storage_path"] == expected_path

        # --- Ligne ``RawFile`` : checksum SHA-256 et taille du fichier réel.
        raw_file = RawFile.objects.get(session=session, device=device, data_type="emg_raw")
        on_disk = get_raw_store().root / expected_path
        assert on_disk.exists()
        assert raw_file.checksum == hashlib.sha256(on_disk.read_bytes()).hexdigest()
        assert raw_file.size_bytes == on_disk.stat().st_size
        assert raw_file.n_samples == 48  # 3 blocs × 16 échantillons
        assert raw_file.sample_rate == 500.0
        assert raw_file.format == RawFile.Format.NPZ
        assert raw_file.finalized_at is not None

        # --- Contenu : matrice (2 canaux, 48 échantillons) au format de référence.
        with np.load(on_disk) as archive:
            matrix = archive["emg_raw"]
            channel_ids = list(archive["emg_raw_channel_ids"])
            units = str(archive["emg_raw_units"])
            sample_rate = float(archive["emg_raw_sample_rate"])
        assert matrix.shape == (2, 48)
        assert matrix.dtype == np.float64
        assert channel_ids == ["ch_01", "ch_02"]
        assert units == "raw"
        assert sample_rate == 500.0
        for row, ch in enumerate((1, 2)):
            expected = np.concatenate([_expected_samples(seq, ch, 16) for seq in range(3)])
            assert np.array_equal(matrix[row], expected), f"ligne du canal {ch} divergente"

    def test_missing_sequences_reported(self, client, owner):
        """Trous dans les séquences : signalés au résultat (la consolidation passe quand même)."""
        user, session = owner
        device = session.devices.first().device
        _post(
            client,
            session,
            [make_block(session, device, sequence_number=seq) for seq in (0, 1, 3)],
        )

        result = finalize_session(session)

        assert result["missing"] == {f"{device.pk}__emg_raw": [2]}
        raw_file = RawFile.objects.get(session=session)
        assert raw_file.n_samples == 48  # les 3 blocs reçus sont consolidés

    def test_missing_channel_rows_nan(self, client, owner):
        """Canaux DÉCLARÉS mais jamais envoyés : lignes NaN (matrice complète)."""
        user, session = owner  # déclare les canaux 1 ET 2
        device = session.devices.first().device
        _post(
            client,
            session,
            [make_block(session, device, sequence_number=seq, channel_ids=[1]) for seq in range(2)],
        )

        finalize_session(session)

        with np.load(get_raw_store().root / f"{session.pk}/{device.pk}__emg_raw.npz") as archive:
            matrix = archive["emg_raw"]
        assert matrix.shape == (2, 32)
        assert np.isfinite(matrix[0]).all()
        assert np.isnan(matrix[1]).all()

    def test_segments_sealed_with_marker(self, client, owner):
        """Scellement définitif : drapeau en base ET marqueur ``*.sealed`` sur disque."""
        user, session = owner
        device = session.devices.first().device
        _post(
            client,
            session,
            [make_block(session, device, sequence_number=seq) for seq in range(3)],
        )

        result = finalize_session(session)

        assert result["sealed_segments"] == 1
        segments = list(RawSegment.objects.filter(session=session))
        assert len(segments) == 1
        assert all(segment.sealed for segment in segments)
        marker = get_raw_store().root / f"{segments[0].storage_path}.sealed"
        assert marker.exists()

    def test_idempotent_refinalize(self, client, owner):
        """Re-finalisation : même fichier, une seule ligne ``RawFile``, pas d'erreur."""
        user, session = owner
        device = session.devices.first().device
        _post(
            client,
            session,
            [make_block(session, device, sequence_number=seq) for seq in range(2)],
        )

        first = finalize_session(session)
        second = finalize_session(session)

        assert RawFile.objects.filter(session=session).count() == 1
        assert first["files"][0]["checksum"] == second["files"][0]["checksum"]
        raw_file = RawFile.objects.get(session=session)
        assert raw_file.n_samples == 32


class TestFinalizeImu:
    """Format de référence IMU : 3 canaux → axes ``x``/``y``/``z`` (ordre de déclaration)."""

    def test_imu_axis_ids(self, client, device):
        imu = imu_device()
        session = setup_session(
            devices_channels={
                device: [(1, "emg_raw")],
                imu: [(1, "imu_accel"), (2, "imu_accel"), (3, "imu_accel")],
            }
        )
        _post(
            client,
            session,
            [
                make_block(
                    session,
                    imu,
                    sequence_number=seq,
                    data_type="imu_accel",
                    channel_ids=[1, 2, 3],
                    sample_rate=100.0,
                    units="m/s^2",
                )
                for seq in range(2)
            ],
        )

        result = finalize_session(session)

        assert len(result["files"]) == 1  # seul le flux IMU a des blocs
        on_disk = get_raw_store().root / f"{session.pk}/{imu.pk}__imu_accel.npz"
        with np.load(on_disk) as archive:
            matrix = archive["imu_accel"]
            axis_ids = list(archive["imu_accel_axis_ids"])
            units = str(archive["imu_accel_units"])
            sample_rate = float(archive["imu_accel_sample_rate"])
        assert matrix.shape == (3, 32)
        assert axis_ids == ["x", "y", "z"]
        assert units == "m/s^2"
        assert sample_rate == 100.0


class TestFinalizeClock:
    """Recalcul final de l'offset d'horloge (tous blocs confondus)."""

    def test_clock_offset_recomputed(self, client, owner):
        from django.utils import timezone

        user, session = owner
        device = session.devices.first().device
        # Blocs horodatés « maintenant » (comme en production) : écart brut borné.
        now_offset_ms = int((timezone.now() - BASE_TIME).total_seconds() * 1000)
        _post(
            client,
            session,
            [
                make_block(session, device, sequence_number=seq, sent_offset_ms=now_offset_ms)
                for seq in range(3)
            ],
        )

        result = finalize_session(session)

        assert str(device.pk) in result["clock_offsets_ms"]
        offset = SessionDevice.objects.get(session=session, device=device).clock_offset_ms
        assert offset is not None
        assert offset == result["clock_offsets_ms"][str(device.pk)]


class TestFinalizeTask:
    """Tâche Celery ``finalize_session_data`` (base ``RequestIDTask``)."""

    def test_missing_session_skipped(self):
        """Séance supprimée entre la transition et l'exécution : saut propre."""
        missing_pk = str(uuid4())
        result = finalize_session_data.apply(args=[missing_pk]).result
        assert result == {"session_id": missing_pk, "skipped": "session_not_found"}

    def test_eager_task_consolidates(self, client, owner):
        """Exécution EAGER (réglage de test) : le résultat est le récapitulatif."""
        user, session = owner
        device = session.devices.first().device
        _post(
            client,
            session,
            [make_block(session, device, sequence_number=seq) for seq in range(2)],
        )

        result = finalize_session_data.apply(args=[str(session.pk)]).result

        assert result["session_id"] == str(session.pk)
        assert len(result["files"]) == 1
        assert RawFile.objects.filter(session=session).count() == 1


class TestCompletionHook:
    """Branchement : ``complete_session`` déclenche la finalisation (EAGER en test)."""

    def test_complete_session_triggers_finalization(self, client, owner):
        user, session = owner
        device = session.devices.first().device
        _post(
            client,
            session,
            [make_block(session, device, sequence_number=seq) for seq in range(2)],
        )

        response = client.post(f"/api/v1/sessions/{session.pk}/complete/", **auth_headers(user))

        assert response.status_code == 200, response.data
        session.refresh_from_db()
        assert session.status == "completed"
        # Tâche EAGER : la consolidation a eu lieu AVANT la réponse du client.
        assert RawFile.objects.filter(session=session).count() == 1
        assert all(segment.sealed for segment in RawSegment.objects.filter(session=session))
