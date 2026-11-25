"""Tests de ``DELETE /api/v1/sessions/{id}/`` : suppression d'une séance.

Matrice de droits : anonyme (401), propriétaire, coach avec grant lecture seule
(403 — la séance est visible mais pas l'écriture), sans grant (404 — l'existence
n'est pas révélée), membre actif d'équipe bénéficiaire d'un grant d'équipe,
superutilisateur. Contrats métier : 204 + cascade (canaux / appareils /
annotations) + nettoyage des signaux bruts ; refus 409 ``has_analysis_runs`` si
la séance porte au moins un run d'analyse (séance conservée) ; défige du setup
rattaché si plus AUCUNE autre séance ne le référence (sinon il reste figé) ;
traçage ``session.deleted`` pour TOUS les acteurs.
"""

from datetime import UTC, datetime

from apps.accounts.tests.factories import UserFactory
from apps.accounts.tests.helpers import auth_headers
from apps.analytics.models import AnalysisRun
from apps.athletes.tests.factories import AthleteProfileFactory
from apps.audit.models import AuditEvent
from apps.coaches.tests.factories import CoachProfileFactory
from apps.devices.tests.factories import DeviceFactory
from apps.measurements.models import DataBlock, IngestionStats, RawFile, RawSegment
from apps.sessions.models import Session, SessionAnnotation, SessionChannel, SessionDevice
from apps.sessions.tests.factories import SessionAnnotationFactory, make_session
from apps.setups.tests.factories import SensorSetupFactory, mark_used
from apps.teams.tests.factories import (
    AccessGrantFactory,
    TeamAccessGrantFactory,
    TeamFactory,
    TeamMembershipFactory,
)
from core.storage import get_raw_store

SCOPE_READ = "sessions:read"
SCOPE_WRITE = "sessions:write"


def _url(session):
    return f"/api/v1/sessions/{session.pk}/"


def _make_run(session) -> AnalysisRun:
    """Run d'analyse minimal rattaché à ``session`` (PROTECT sur la séance)."""
    return AnalysisRun.objects.create(
        session=session,
        status=AnalysisRun.Status.PENDING,
        algorithm_version="1.0",
        params={},
        triggered_by=AnalysisRun.TriggeredBy.USER,
    )


class TestSessionDeletePermissions:
    """``DELETE /api/v1/sessions/{id}/`` : écriture selon ``sessions:write``."""

    def test_anonymous_refused(self, client):
        session = make_session()
        assert client.delete(_url(session)).status_code == 401
        assert Session.objects.filter(pk=session.pk).exists()

    def test_owner_deletes_with_audit(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        session = make_session(athlete=profile)
        response = client.delete(_url(session), **auth_headers(owner))
        assert response.status_code == 204
        assert not Session.objects.filter(pk=session.pk).exists()
        event = AuditEvent.objects.get(action="session.deleted")
        assert event.actor_id == owner.pk
        assert event.athlete_id == profile.pk
        assert event.target_type == "Session"
        assert str(event.target_id) == str(session.pk)

    def test_read_only_grant_cannot_delete(self, client):
        """Un grant ``sessions:read`` n'ouvre pas la suppression : 403 (visible)."""
        coach_user = UserFactory()
        coach = CoachProfileFactory(user=coach_user)
        profile = AthleteProfileFactory()
        session = make_session(athlete=profile)
        AccessGrantFactory(athlete=profile, grantee_coach=coach, scopes=[SCOPE_READ])
        response = client.delete(_url(session), **auth_headers(coach_user))
        assert response.status_code == 403
        assert Session.objects.filter(pk=session.pk).exists()
        assert not AuditEvent.objects.filter(action="session.deleted").exists()

    def test_no_grant_gets_404(self, client):
        """Sans grant : 404 — l'existence de la séance n'est pas révélée."""
        coach_user = UserFactory()
        CoachProfileFactory(user=coach_user)
        session = make_session()
        response = client.delete(_url(session), **auth_headers(coach_user))
        assert response.status_code == 404
        assert Session.objects.filter(pk=session.pk).exists()

    def test_write_grant_can_delete_with_audit(self, client):
        coach_user = UserFactory()
        coach = CoachProfileFactory(user=coach_user)
        profile = AthleteProfileFactory()
        session = make_session(athlete=profile)
        AccessGrantFactory(athlete=profile, grantee_coach=coach, scopes=[SCOPE_READ, SCOPE_WRITE])
        response = client.delete(_url(session), **auth_headers(coach_user))
        assert response.status_code == 204
        assert not Session.objects.filter(pk=session.pk).exists()
        event = AuditEvent.objects.get(action="session.deleted")
        assert event.actor_id == coach_user.pk

    def test_team_member_deletes_with_team_grant(self, client):
        team = TeamFactory()
        member_user = UserFactory()
        TeamMembershipFactory(team=team, user=member_user)
        profile = AthleteProfileFactory()
        session = make_session(athlete=profile)
        TeamAccessGrantFactory(athlete=profile, grantee_team=team, scopes=[SCOPE_READ, SCOPE_WRITE])
        response = client.delete(_url(session), **auth_headers(member_user))
        assert response.status_code == 204
        assert not Session.objects.filter(pk=session.pk).exists()

    def test_superuser_deletes(self, client):
        superuser = UserFactory(is_superuser=True)
        session = make_session()
        response = client.delete(_url(session), **auth_headers(superuser))
        assert response.status_code == 204
        assert not Session.objects.filter(pk=session.pk).exists()


class TestSessionDeleteCascade:
    """Effets de la suppression : lignes liées (CASCADE) et signaux bruts."""

    def test_owner_delete_cascades_related_rows(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        session = make_session(athlete=profile, channels=[(DeviceFactory(owner=owner), 1)])
        SessionAnnotationFactory(session=session)
        response = client.delete(_url(session), **auth_headers(owner))
        assert response.status_code == 204
        assert not Session.objects.filter(pk=session.pk).exists()
        assert not SessionChannel.objects.filter(session_id=session.pk).exists()
        assert not SessionDevice.objects.filter(session_id=session.pk).exists()
        assert not SessionAnnotation.objects.filter(session_id=session.pk).exists()

    def test_owner_delete_removes_raw_signals(self, client):
        """Les segments bruts de la séance disparaissent du store."""
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        device = DeviceFactory(owner=owner)
        session = make_session(athlete=profile, channels=[(device, 1)])
        store = get_raw_store()
        path = store.segment_path(str(session.pk), str(device.pk), "emg_raw", 0)
        store.append(path, b"\x00" * 64)
        assert (store.root / str(session.pk)).exists()
        response = client.delete(_url(session), **auth_headers(owner))
        assert response.status_code == 204
        assert not (store.root / str(session.pk)).exists()

    def test_delete_without_raw_data_still_succeeds(self, client):
        """Pas de signaux bruts : la suppression passe quand même."""
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        session = make_session(athlete=profile)
        response = client.delete(_url(session), **auth_headers(owner))
        assert response.status_code == 204


class TestSessionDeleteWithAnalysisRuns:
    """Refus propre (409 ``has_analysis_runs``) si des runs sont rattachés."""

    def test_delete_refused_409_when_run_exists(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        session = make_session(athlete=profile)
        run = _make_run(session)
        response = client.delete(_url(session), **auth_headers(owner))
        assert response.status_code == 409
        assert response.json()["error"]["code"] == "has_analysis_runs"
        # Rien n'est supprimé : séance ET run conservés.
        assert Session.objects.filter(pk=session.pk).exists()
        assert AnalysisRun.objects.filter(pk=run.pk).exists()
        assert not AuditEvent.objects.filter(action="session.deleted").exists()

    def test_delete_allowed_when_no_run(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        session = make_session(athlete=profile)
        # Un run sur UNE AUTRE séance ne bloque pas celle-ci.
        _make_run(make_session(athlete=profile))
        response = client.delete(_url(session), **auth_headers(owner))
        assert response.status_code == 204
        assert not Session.objects.filter(pk=session.pk).exists()

    def test_read_only_grant_cannot_delete_around_runs(self, client):
        """Le contrôle d'accès précède le garde-fou métier : 403 avant 409."""
        coach_user = UserFactory()
        coach = CoachProfileFactory(user=coach_user)
        profile = AthleteProfileFactory()
        session = make_session(athlete=profile)
        _make_run(session)
        AccessGrantFactory(athlete=profile, grantee_coach=coach, scopes=[SCOPE_READ])
        response = client.delete(_url(session), **auth_headers(coach_user))
        assert response.status_code == 403


class TestSessionDeleteUnfreezesSetup:
    """Défige du setup rattaché — seulement si plus aucune séance ne le référence."""

    def test_unfreezes_setup_when_last_session_removed(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        setup = mark_used(SensorSetupFactory(athlete=profile))
        assert setup.used_at is not None and setup.is_used
        session = make_session(athlete=profile, setup=setup)
        response = client.delete(_url(session), **auth_headers(owner))
        assert response.status_code == 204
        setup.refresh_from_db()
        assert setup.used_at is None
        assert setup.is_used is False

    def test_keeps_setup_frozen_when_other_session_references_it(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        setup = mark_used(SensorSetupFactory(athlete=profile))
        first = make_session(athlete=profile, setup=setup)
        second = make_session(athlete=profile, setup=setup)
        response = client.delete(_url(first), **auth_headers(owner))
        assert response.status_code == 204
        setup.refresh_from_db()
        # La seconde séance référence encore le setup : il reste figé.
        assert setup.used_at is not None
        assert setup.is_used is True
        assert Session.objects.filter(pk=second.pk).exists()

    def test_session_without_setup_deletes_fine(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        session = make_session(athlete=profile)  # ``setup`` vide
        response = client.delete(_url(session), **auth_headers(owner))
        assert response.status_code == 204


class TestSessionDeleteWithRawData:
    """Suppression d'une séance portant des lignes de données brutes (feature 07).

    Le CASCADE de ``Session`` ne sait pas les supprimer (``DataBlock.segment``
    est en PROTECT) : le service doit les supprimer manuellement, dans l'ordre
    des dépendances, pour délivrer un 204 propre.
    """

    def test_owner_delete_removes_raw_data_rows(self, client):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        device = DeviceFactory(owner=owner)
        session = make_session(athlete=profile, channels=[(device, 1)])
        moment = datetime(2026, 11, 9, 10, 0, 0, tzinfo=UTC)

        segment = RawSegment.objects.create(
            session=session,
            device=device,
            data_type="emg_raw",
            index=0,
            storage_path="test.seg",
        )
        block = DataBlock.objects.create(
            session=session,
            device=device,
            sequence_number=0,
            data_type="emg_raw",
            sample_rate=500.0,
            acquired_at=moment,
            client_sent_at=moment,
            received_at=moment,
            n_samples=16,
            channel_ids=["ch_01"],
            checksum="test",
            segment=segment,
            offset=0,
            length=100,
        )
        raw_file = RawFile.objects.create(
            session=session,
            device=device,
            data_type="emg_raw",
            storage_path="test.npz",
            size_bytes=100,
            checksum="abc",
            n_samples=16,
            sample_rate=500.0,
            format="npz",
            finalized_at=moment,
        )
        stats = IngestionStats.objects.create(
            session=session,
            device=device,
            data_type="emg_raw",
            blocks_received=1,
            last_sequence=0,
            last_received_at=moment,
        )

        response = client.delete(_url(session), **auth_headers(owner))

        assert response.status_code == 204
        assert not Session.objects.filter(pk=session.pk).exists()
        assert not DataBlock.objects.filter(pk=block.pk).exists()
        assert not RawSegment.objects.filter(pk=segment.pk).exists()
        assert not RawFile.objects.filter(pk=raw_file.pk).exists()
        assert not IngestionStats.objects.filter(pk=stats.pk).exists()
