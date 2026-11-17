"""Tests de l'endpoint d'ingestion (feature 07) — cas de la spec §Tests.

Couvre : bloc valide, doublon, doublon à contenu différent (409 + rapport),
séquence manquante, ordre inversé, bloc trop gros, séance non ``recording``,
utilisateur non autorisé, canal inconnu, gzip, et les accusés de réception.
"""

import gzip
import json

import pytest
from django.conf import settings

from apps.accounts.tests.factories import UserFactory
from apps.accounts.tests.helpers import auth_headers, post_json
from apps.devices.tests.factories import DeviceFactory
from apps.measurements.models import DataBlock, IngestionStats, RawSegment
from apps.measurements.services import ingest_block, missing_sequences
from apps.measurements.tests.helpers import imu_device, make_block, setup_session
from apps.sessions.models import Session

DATA_URL = "/api/v1/sessions/{pk}/data/"


@pytest.fixture()
def device():
    return DeviceFactory()


@pytest.fixture()
def owner(device):
    session = setup_session(devices_channels={device: [(1, "emg_raw"), (2, "emg_raw")]})
    return session.athlete.user, session


def _post(client, session, payload, user=None, **extra):
    headers = auth_headers(user or session.athlete.user)
    headers.update(extra)
    return post_json(client, DATA_URL.format(pk=session.pk), payload, **headers)


class TestIngestValidBlock:
    def test_single_block_received(self, client, owner, device):
        user, session = owner
        block = make_block(session, device, sequence_number=0)

        response = _post(client, session, block)

        assert response.status_code == 200, response.data
        body = response.json()
        assert body["received"] == [0]
        assert body["duplicates"] == []
        assert body["rejected"] == []
        assert body["next_expected"] == 1
        assert "server_time" in body

        block_row = DataBlock.objects.get(session=session, sequence_number=0)
        assert block_row.checksum
        assert block_row.n_samples == 16
        assert block_row.channel_ids == ["ch_01", "ch_02"]
        assert block_row.segment is not None
        assert block_row.offset == 0

        stats = IngestionStats.objects.get(session=session)
        assert stats.blocks_received == 1
        assert stats.last_sequence == 0

    def test_batch_of_blocks(self, client, owner, device):
        user, session = owner
        payload = [make_block(session, device, sequence_number=i) for i in range(5)]

        response = _post(client, session, payload)

        assert response.status_code == 200, response.data
        body = response.json()
        assert body["received"] == [0, 1, 2, 3, 4]
        assert body["next_expected"] == 5
        assert DataBlock.objects.filter(session=session).count() == 5

    def test_multi_device_request_next_expected_is_dict(self, client, device):
        """Requête multi-appareils : ``next_expected`` est un objet par flux."""
        device_b = imu_device()
        session = setup_session(
            devices_channels={
                device: [(1, "emg_raw")],
                device_b: [(1, "imu_accel"), (2, "imu_accel"), (3, "imu_accel")],
            }
        )
        payload = [
            make_block(session, device, sequence_number=0, channel_ids=[1]),
            make_block(
                session,
                device_b,
                sequence_number=0,
                data_type="imu_accel",
                channel_ids=[1, 2, 3],
                sample_rate=100.0,
                units="m/s^2",
            ),
        ]

        response = _post(client, session, payload)

        assert response.status_code == 200, response.data
        body = response.json()
        assert body["next_expected"] == {
            f"{device.pk}__emg_raw": 1,
            f"{device_b.pk}__imu_accel": 1,
        }


class TestIdempotency:
    def test_duplicate_block_acknowledged_without_rewrite(self, client, owner, device):
        user, session = owner
        block = make_block(session, device, sequence_number=0)
        _post(client, session, block)
        segment = RawSegment.objects.get(session=session)
        size_before = segment.size_bytes

        response = _post(client, session, block)  # même bloc renvoyé

        assert response.status_code == 200, response.data
        body = response.json()
        assert body["received"] == []
        assert body["duplicates"] == [0]
        assert DataBlock.objects.filter(session=session).count() == 1
        segment.refresh_from_db()
        assert segment.size_bytes == size_before  # pas de réécriture

    def test_same_sequence_different_content_conflict(self, client, owner, device):
        user, session = owner
        block_a = make_block(session, device, sequence_number=0)
        _post(client, session, block_a)

        # Même séquence, contenu différent (un échantillon modifié).
        block_b = make_block(session, device, sequence_number=0)
        block_b["channels"][0]["samples"][-1] = 99.5
        # Un bloc valide dans la même requête : il doit quand même être écrit.
        block_c = make_block(session, device, sequence_number=1)

        response = _post(client, session, [block_b, block_c])

        assert response.status_code == 409
        body = response.json()
        # Le rapport complet est renvoyé : le bloc valide a été persisté…
        assert body["received"] == [1]
        assert body["rejected"] == [{"seq": 0, "reason": "conflict"}]
        assert DataBlock.objects.filter(session=session).count() == 2

    def test_metadata_variation_is_not_a_conflict(self, client, owner, device):
        """``calibration``/``metadata`` exclus du checksum : pas de faux conflit."""
        user, session = owner
        block = make_block(session, device, sequence_number=0)
        _post(client, session, block)

        replay = make_block(session, device, sequence_number=0)
        replay["metadata"] = {"source": "pc_agent", "connection_type": "ble"}

        response = _post(client, session, replay)

        assert response.status_code == 200, response.data
        assert response.json()["duplicates"] == [0]


class TestSequenceGaps:
    def test_missing_sequence_warns_and_is_reported(self, client, owner, device):
        user, session = owner
        _post(client, session, make_block(session, device, sequence_number=0))

        response = _post(client, session, make_block(session, device, sequence_number=2))

        assert response.status_code == 200, response.data
        body = response.json()
        assert body["received"] == [2]
        assert any(w.startswith("gap_detected:") for w in body["warnings"])
        assert missing_sequences(session, str(device.pk), "emg_raw") == [1]

    def test_reversed_order_no_gap_after_backfill(self, client, owner, device):
        user, session = owner
        _post(client, session, make_block(session, device, sequence_number=2))

        response = _post(
            client,
            session,
            [
                make_block(session, device, sequence_number=0),
                make_block(session, device, sequence_number=1),
            ],
        )

        assert response.status_code == 200, response.data
        body = response.json()
        assert sorted(body["received"]) == [0, 1]
        assert not any(w.startswith("gap_detected:") for w in body["warnings"])
        assert missing_sequences(session, str(device.pk), "emg_raw") == []

    def test_gap_visible_on_ingestion_stats_endpoint(self, client, owner, device):
        user, session = owner
        _post(client, session, make_block(session, device, sequence_number=0))
        _post(client, session, make_block(session, device, sequence_number=2))

        response = client.get(f"/api/v1/sessions/{session.pk}/ingestion/", **auth_headers(user))

        assert response.status_code == 200
        body = response.json()
        stream = next(s for s in body["streams"] if s["data_type"] == "emg_raw")
        assert stream["blocks_received"] == 2
        assert stream["last_sequence"] == 2
        assert stream["missing_sequences"] == [1]


class TestLimitsAndValidation:
    def test_too_many_samples_rejected(self, client, owner, device):
        user, session = owner
        block = make_block(
            session, device, sequence_number=0, n_samples=settings.INGEST_MAX_SAMPLES_PER_BLOCK + 1
        )

        response = _post(client, session, block)

        assert response.status_code == 200
        body = response.json()
        assert body["received"] == []
        assert body["rejected"] == [{"seq": 0, "reason": "too_many_samples"}]

    def test_block_too_large_rejected(self, client, device, settings):
        """Un bloc dont le payload encodé dépasse la taille max est rejeté.

        La limite est abaissée (fixture ``settings``) pour que le nombre de
        canaux à DÉCLARER sur la séance reste petit et déterministe — la
        validation des canaux précède celle de la taille.
        """
        settings.INGEST_MAX_BLOCK_BYTES = 10_000
        n_channels = settings.INGEST_MAX_BLOCK_BYTES // (8 * 64) + 2
        session = setup_session(
            devices_channels={device: [(n, "emg_raw") for n in range(1, n_channels + 1)]}
        )
        block = make_block(
            session,
            device,
            sequence_number=0,
            channel_ids=list(range(1, n_channels + 1)),
            n_samples=64,
        )

        response = _post(client, session, block)

        assert response.status_code == 200
        body = response.json()
        assert body["rejected"] and body["rejected"][0]["reason"] == "block_too_large"

    def test_unknown_channel_rejected(self, client, owner, device):
        user, session = owner
        block = make_block(session, device, sequence_number=0, channel_ids=[1, 9])

        response = _post(client, session, block)

        assert response.status_code == 200
        body = response.json()
        assert body["received"] == []
        assert body["rejected"][0]["reason"] == "unknown_channel"

    def test_unknown_device_rejected(self, client, owner):
        user, session = owner
        other = DeviceFactory()
        block = make_block(session, other, sequence_number=0)

        response = _post(client, session, block)

        assert response.status_code == 200
        assert response.json()["rejected"][0]["reason"] == "unknown_device"

    def test_sample_rate_mismatch_rejected(self, client, owner, device):
        user, session = owner
        _post(client, session, make_block(session, device, sequence_number=0))
        block = make_block(session, device, sequence_number=1, sample_rate=250.0)

        response = _post(client, session, block)

        assert response.status_code == 200
        assert response.json()["rejected"][0]["reason"] == "sample_rate_mismatch"

    def test_unknown_fields_rejected_strict_schema(self, client, owner, device):
        user, session = owner
        block = make_block(session, device, sequence_number=0)
        block["extra_field"] = "inattendu"

        response = _post(client, session, block)

        assert response.status_code == 200
        assert response.json()["rejected"][0]["reason"] == "invalid_block"

    def test_too_many_blocks_in_request(self, client, owner, device):
        user, session = owner
        payload = [
            make_block(session, device, sequence_number=i)
            for i in range(settings.INGEST_MAX_BLOCKS_PER_REQUEST + 1)
        ]

        response = _post(client, session, payload)

        assert response.status_code == 400
        assert response.json()["code"] == "too_many_blocks"


class TestSessionState:
    @pytest.mark.parametrize(
        "status",
        [Session.Status.CREATED, Session.Status.COMPLETED, Session.Status.CANCELLED],
    )
    def test_non_recording_session_409(self, client, device, status):
        session = setup_session(devices_channels={device: [(1, "emg_raw")]}, status=status)
        block = make_block(session, device, sequence_number=0)

        response = _post(client, session, block)

        assert response.status_code == 409
        body = response.json()
        assert body["code"] == "not_recording"
        assert "recording" in body["detail"]
        assert DataBlock.objects.filter(session=session).count() == 0


class TestAuthorization:
    def test_unauthenticated_401(self, client, owner, device):
        user, session = owner
        block = make_block(session, device, sequence_number=0)

        response = post_json(client, DATA_URL.format(pk=session.pk), block)

        assert response.status_code == 401

    def test_other_user_404(self, client, owner, device):
        user, session = owner
        stranger = UserFactory()
        block = make_block(session, device, sequence_number=0)

        response = _post(client, session, block, user=stranger)

        assert response.status_code == 404  # existence non révélée

    def test_read_only_grant_403(self, client, owner, device):
        from apps.coaches.tests.factories import CoachProfileFactory
        from apps.teams.tests.factories import AccessGrantFactory

        user, session = owner
        coach_user = UserFactory()
        coach = CoachProfileFactory(user=coach_user)
        AccessGrantFactory(athlete=session.athlete, grantee_coach=coach, scopes=["sessions:read"])
        block = make_block(session, device, sequence_number=0)

        response = _post(client, session, block, user=coach_user)

        assert response.status_code == 403
        assert response.json()["code"] == "forbidden"

    def test_read_only_grant_can_read_stats(self, client, owner, device):
        from apps.coaches.tests.factories import CoachProfileFactory
        from apps.teams.tests.factories import AccessGrantFactory

        user, session = owner
        _post(client, session, make_block(session, device, sequence_number=0))
        coach_user = UserFactory()
        coach = CoachProfileFactory(user=coach_user)
        AccessGrantFactory(athlete=session.athlete, grantee_coach=coach, scopes=["sessions:read"])

        response = client.get(
            f"/api/v1/sessions/{session.pk}/ingestion/", **auth_headers(coach_user)
        )

        assert response.status_code == 200
        assert len(response.json()["streams"]) == 1


class TestGzipTransport:
    def test_gzipped_body_accepted(self, client, owner, device):
        user, session = owner
        block = make_block(session, device, sequence_number=0)
        compressed = gzip.compress(json.dumps(block).encode("utf-8"))

        response = client.post(
            DATA_URL.format(pk=session.pk),
            data=compressed,
            content_type="application/json",
            HTTP_CONTENT_ENCODING="gzip",
            **auth_headers(user),
        )

        assert response.status_code == 200, response.data
        assert response.json()["received"] == [0]

    def test_corrupt_gzip_400(self, client, owner, device):
        user, session = owner

        response = client.post(
            DATA_URL.format(pk=session.pk),
            data=b"\x1f\x8b\x08\x00corrompu",
            content_type="application/json",
            HTTP_CONTENT_ENCODING="gzip",
            **auth_headers(user),
        )

        assert response.status_code == 400


class TestIngestionStatsEndpoint:
    def test_empty_session_no_streams(self, client, owner):
        user, session = owner

        response = client.get(f"/api/v1/sessions/{session.pk}/ingestion/", **auth_headers(user))

        assert response.status_code == 200
        body = response.json()
        assert body["status"] == "recording"
        assert body["streams"] == []

    def test_raw_files_endpoint_empty_then_listed(self, client, owner, device):
        user, session = owner

        response = client.get(f"/api/v1/sessions/{session.pk}/raw-files/", **auth_headers(user))
        assert response.status_code == 200
        assert response.json()["results"] == []


class TestServiceLevel:
    def test_ingest_block_payload_not_dict_or_list(self, owner, device):
        user, session = owner
        from apps.measurements.services import IngestError

        with pytest.raises(IngestError) as exc_info:
            ingest_block(session, "un bloc mal formé", user)
        assert exc_info.value.status == 400
        assert exc_info.value.code == "invalid_payload"

    def test_empty_list_rejected(self, owner, device):
        user, session = owner
        from apps.measurements.services import IngestError

        with pytest.raises(IngestError) as exc_info:
            ingest_block(session, [], user)
        assert exc_info.value.code == "empty_request"
