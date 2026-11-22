"""Permissions (scope ``analytics:read``) et signaux décimés (min/max par bucket)."""

from apps.accounts.tests.factories import UserFactory
from apps.accounts.tests.helpers import auth_headers
from apps.analytics.tests.helpers import complete, completed_emg_session, ingest
from apps.audit.models import AuditEvent
from apps.devices.tests.factories import DeviceFactory
from apps.measurements.tests.helpers import imu_device, make_block, setup_session
from apps.sessions.models import Session
from apps.teams.tests.factories import AccessGrantFactory


class TestPermissions:
    def test_grant_without_analytics_scope_gets_404(self, client):
        """Grant ``sessions:read`` seul : 404 (l'existence n'est pas révélée)."""
        user, session = completed_emg_session(client)
        grant = AccessGrantFactory(athlete=session.athlete, scopes=["sessions:read"])
        coach_user = grant.grantee_coach.user

        response = client.get(
            f"/api/v1/sessions/{session.pk}/analytics/", **auth_headers(coach_user)
        )

        assert response.status_code == 404

    def test_grant_with_analytics_scope_reads_and_is_audited(self, client):
        """Grant portant ``analytics:read`` : 200 + événement d'audit (non propriétaire)."""
        user, session = completed_emg_session(client)
        grant = AccessGrantFactory(
            athlete=session.athlete, scopes=["sessions:read", "analytics:read"]
        )
        coach_user = grant.grantee_coach.user

        response = client.get(
            f"/api/v1/sessions/{session.pk}/analytics/", **auth_headers(coach_user)
        )

        assert response.status_code == 200, response.data
        assert AuditEvent.objects.filter(
            action="session.analytics_viewed", actor=coach_user
        ).exists()

    def test_anonymous_rejected(self, client):
        user, session = completed_emg_session(client)

        response = client.get(f"/api/v1/sessions/{session.pk}/analytics/")

        assert response.status_code in (401, 403)

    def test_run_detail_route_respects_scope(self, client):
        """``GET /api/v1/analytics/{id}/`` : même règle de visibilité par scope."""
        user, session = completed_emg_session(client)
        run = session.analysis_runs.get()
        grant = AccessGrantFactory(athlete=session.athlete, scopes=["sessions:read"])
        coach_user = grant.grantee_coach.user

        response = client.get(f"/api/v1/analytics/{run.pk}/", **auth_headers(coach_user))

        assert response.status_code == 404


class TestSignalsDecimated:
    def test_minmax_buckets(self, client):
        """Min/max par bucket : ``n_points`` ≤ ``max_points``, enveloppe cohérente."""
        user, session = completed_emg_session(client)  # 2 canaux × 1000 points

        response = client.get(
            f"/api/v1/sessions/{session.pk}/signals/?max_points=10", **auth_headers(user)
        )

        assert response.status_code == 200, response.data
        streams = response.data["streams"]
        assert len(streams) == 1
        stream = streams[0]
        assert stream["data_type"] == "emg_raw"
        assert stream["sample_rate"] == 500.0
        assert len(stream["channels"]) == 2
        for channel in stream["channels"]:
            n = channel["n_points"]
            assert n <= 10
            assert len(channel["times"]) == n
            assert len(channel["min"]) == n
            assert len(channel["max"]) == n
            for low, high in zip(channel["min"], channel["max"], strict=True):
                if low is not None and high is not None:
                    assert low <= high

    def test_channel_filter(self, client):
        user, session = completed_emg_session(client)

        response = client.get(
            f"/api/v1/sessions/{session.pk}/signals/?channel=1", **auth_headers(user)
        )

        assert response.status_code == 200
        channels = response.data["streams"][0]["channels"]
        assert [c["channel"] for c in channels] == [1]

    def test_start_end_bounds(self, client):
        user, session = completed_emg_session(client)

        response = client.get(
            f"/api/v1/sessions/{session.pk}/signals/?start=0.5&end=1.0", **auth_headers(user)
        )

        assert response.status_code == 200
        for channel in response.data["streams"][0]["channels"]:
            assert channel["start_s"] >= 0.5 - 1e-9
            assert channel["end_s"] <= 1.0 + 1e-9

    def test_max_points_clamped_to_limit(self, client):
        """``max_points`` au-delà du plafond : borné (pas d'erreur)."""
        user, session = completed_emg_session(client)

        response = client.get(
            f"/api/v1/sessions/{session.pk}/signals/?max_points=999999", **auth_headers(user)
        )

        assert response.status_code == 200
        # 1000 points ≤ plafond : aucune décimation, série complète.
        for channel in response.data["streams"][0]["channels"]:
            assert channel["n_points"] == 1000

    def test_uncompleted_session_rejected(self, client):
        """Statut sans données lisibles (``created``) : 409 ``session_not_completed``."""
        session = setup_session(
            devices_channels={DeviceFactory(): [(1, "emg_raw")]},
            status=Session.Status.CREATED,
        )
        user = session.athlete.user

        response = client.get(f"/api/v1/sessions/{session.pk}/signals/", **auth_headers(user))

        assert response.status_code == 409


class TestSignalsLiveSession:
    """Aperçu des signaux d'une séance EN COURS (relecture des segments d'ingestion)."""

    def test_recording_without_blocks_returns_empty_streams(self, client):
        """Séance ``recording`` encore vierge : 200 avec ``streams: []`` (pas d'erreur)."""
        session = setup_session(devices_channels={DeviceFactory(): [(1, "emg_raw")]})
        user = session.athlete.user

        response = client.get(f"/api/v1/sessions/{session.pk}/signals/", **auth_headers(user))

        assert response.status_code == 200, response.data
        assert response.data["streams"] == []

    def test_recording_matches_completed(self, client):
        """Mêmes blocs : l'aperçu en cours et la séance terminée renvoient le MÊME payload."""
        user = UserFactory()
        device = DeviceFactory()
        session = setup_session(
            devices_channels={device: [(1, "emg_raw"), (2, "emg_raw")]}, user=user
        )
        blocks = [
            make_block(session, device, sequence_number=seq, n_samples=64) for seq in range(3)
        ]
        ingest(client, user, session, blocks)

        live = client.get(f"/api/v1/sessions/{session.pk}/signals/", **auth_headers(user))
        assert live.status_code == 200, live.data
        complete(client, user, session)

        final = client.get(f"/api/v1/sessions/{session.pk}/signals/", **auth_headers(user))
        assert final.status_code == 200, final.data
        assert live.data == final.data

    def test_recording_channel_filter_and_bounds(self, client):
        """``channel`` et ``start``/``end`` s'appliquent aussi à l'aperçu en cours."""
        user = UserFactory()
        device = DeviceFactory()
        session = setup_session(
            devices_channels={device: [(1, "emg_raw"), (2, "emg_raw")]}, user=user
        )
        blocks = [
            make_block(session, device, sequence_number=seq, n_samples=64) for seq in range(3)
        ]
        ingest(client, user, session, blocks)

        response = client.get(
            f"/api/v1/sessions/{session.pk}/signals/?channel=2&start=0.05&end=0.1",
            **auth_headers(user),
        )

        assert response.status_code == 200, response.data
        channels = response.data["streams"][0]["channels"]
        assert [c["channel"] for c in channels] == [2]
        for channel in channels:
            assert channel["start_s"] >= 0.05 - 1e-9
            assert channel["end_s"] <= 0.1 + 1e-9

    def test_recording_imu_axis_labels(self, client):
        """Flux IMU en cours : mêmes libellés d'axes que le fichier consolidé (x/y/z)."""
        user = UserFactory()
        imu = imu_device()
        session = setup_session(
            devices_channels={imu: [(1, "imu_accel"), (2, "imu_accel"), (3, "imu_accel")]},
            user=user,
        )
        ingest(
            client,
            user,
            session,
            [make_block(session, imu, data_type="imu_accel", channel_ids=[1, 2, 3], n_samples=32)],
        )

        response = client.get(f"/api/v1/sessions/{session.pk}/signals/", **auth_headers(user))

        assert response.status_code == 200, response.data
        stream = response.data["streams"][0]
        assert stream["data_type"] == "imu_accel"
        assert [c["channel"] for c in stream["channels"]] == [1, 2, 3]
        assert [c["label"] for c in stream["channels"]] == ["x", "y", "z"]
