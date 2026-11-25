"""Tests de ``DELETE /api/v1/analytics/{id}/`` : suppression d'un run d'analyse.

Matrice de droits : anonyme (401), propriétaire (204), coach avec grant
``analytics:read`` seul (403 — visible mais sans écriture), sans grant (404 —
l'existence n'est pas révélée), superutilisateur (204). Contrats métier :
204 + cascade (résultats / fichiers traités) + retrait des fichiers du store
+ traçage ``analysis_run.deleted`` (acteur et cible) ; un run épinglé est
supprimé tel quel.
"""

import uuid

from apps.accounts.tests.factories import UserFactory
from apps.accounts.tests.helpers import auth_headers
from apps.analytics.models import AnalysisRun, AnalyticsResult, ProcessedFile
from apps.athletes.tests.factories import AthleteProfileFactory
from apps.audit.models import AuditEvent
from apps.coaches.tests.factories import CoachProfileFactory
from apps.devices.tests.factories import DeviceFactory
from apps.sessions.tests.factories import make_session
from apps.teams.tests.factories import AccessGrantFactory
from core.storage import get_raw_store

SCOPE_READ = "analytics:read"
SCOPE_WRITE = "sessions:write"


def _url(run) -> str:
    pk = getattr(run, "pk", run)
    return f"/api/v1/analytics/{pk}/"


def _setup(*, pinned=False, with_file=False):
    """Propriétaire + profil + appareil + séance + run (OK pour l'API).

    Pas de pipeline complet : un simple ``AnalysisRun`` suffit (comme les autres
    tests d'API). Avec ``with_file``, un ``ProcessedFile`` + le fichier réel
    sont créés sous la racine du store brut.
    """
    owner = UserFactory()
    profile = AthleteProfileFactory(user=owner)
    device = DeviceFactory(owner=owner)
    session = make_session(athlete=profile, channels=[(device, 1)])
    run = AnalysisRun.objects.create(
        session=session,
        status=AnalysisRun.Status.SUCCEEDED,
        algorithm_version="1.0",
        params={},
        triggered_by=AnalysisRun.TriggeredBy.USER,
        is_pinned=pinned,
    )
    if with_file:
        key = f"processed/{session.pk}/{run.pk}/filtered.npz"
        store = get_raw_store()
        path = store.root / key
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(b"\x00" * 100)
        processed = ProcessedFile.objects.create(
            run=run, kind="filtered", storage_path=key, size_bytes=100
        )
    else:
        processed = None
    return owner, profile, session, run, processed


class TestRunDeletePermissions:
    """``DELETE /api/v1/analytics/{id}/`` — contrôle d'accès."""

    def test_anonymous_refused(self, client):
        owner, profile, session, run, _ = _setup()
        assert client.delete(_url(run)).status_code == 401
        assert AnalysisRun.objects.filter(pk=run.pk).exists()

    def test_unknown_run_id_404(self, client):
        owner = UserFactory()
        response = client.delete(_url(uuid.uuid4()), **auth_headers(owner))
        assert response.status_code == 404

    def test_no_grant_gets_404(self, client):
        """Sans grant : 404 — l'existence du run n'est pas révélée."""
        owner, profile, session, run, _ = _setup()
        coach_user = UserFactory()
        CoachProfileFactory(user=coach_user)
        response = client.delete(_url(run), **auth_headers(coach_user))
        assert response.status_code == 404
        assert AnalysisRun.objects.filter(pk=run.pk).exists()

    def test_write_grant_without_read_gets_404(self, client):
        """Grant ``sessions:write`` sans ``analytics:read`` : 404 (visibilité d'abord)."""
        owner, profile, session, run, _ = _setup()
        coach_user = UserFactory()
        coach = CoachProfileFactory(user=coach_user)
        AccessGrantFactory(athlete=profile, grantee_coach=coach, scopes=[SCOPE_WRITE])
        response = client.delete(_url(run), **auth_headers(coach_user))
        assert response.status_code == 404
        assert AnalysisRun.objects.filter(pk=run.pk).exists()

    def test_read_only_grant_forbidden(self, client):
        """Grant ``analytics:read`` seul : visible mais sans écriture → 403."""
        owner, profile, session, run, _ = _setup()
        coach_user = UserFactory()
        coach = CoachProfileFactory(user=coach_user)
        AccessGrantFactory(athlete=profile, grantee_coach=coach, scopes=[SCOPE_READ])
        response = client.delete(_url(run), **auth_headers(coach_user))
        assert response.status_code == 403
        assert AnalysisRun.objects.filter(pk=run.pk).exists()
        assert not AuditEvent.objects.filter(action="analysis_run.deleted").exists()

    def test_read_grant_without_write_forbidden(self, client):
        """Grant lecture (``analytics:read`` + ``sessions:read``) : 403, rien n'est touché."""
        owner, profile, session, run, _ = _setup()
        coach_user = UserFactory()
        coach = CoachProfileFactory(user=coach_user)
        AccessGrantFactory(
            athlete=profile, grantee_coach=coach, scopes=[SCOPE_READ, "sessions:read"]
        )
        response = client.delete(_url(run), **auth_headers(coach_user))
        assert response.status_code == 403
        assert AnalysisRun.objects.filter(pk=run.pk).exists()
        assert not AuditEvent.objects.filter(action="analysis_run.deleted").exists()

    def test_superuser_deletes(self, client):
        superuser = UserFactory(is_superuser=True)
        owner, profile, session, run, _ = _setup()
        response = client.delete(_url(run), **auth_headers(superuser))
        assert response.status_code == 204
        assert not AnalysisRun.objects.filter(pk=run.pk).exists()


class TestRunDeleteCascade:
    """Effets de la suppression : lignes liées (CASCADE) et fichiers du store."""

    def test_owner_deletes_run_with_file_and_audit(self, client):
        owner, profile, session, run, processed = _setup(with_file=True)
        result = AnalyticsResult.objects.create(
            run=run,
            metric="rms",
            scope=AnalyticsResult.Scope.SESSION,
            value=1.0,
            result={},
        )
        store = get_raw_store()
        file_path = store.root / processed.storage_path
        run_dir = store.root / f"processed/{session.pk}/{run.pk}"
        assert file_path.exists()

        response = client.delete(_url(run), **auth_headers(owner))

        assert response.status_code == 204
        # Lignes liées : run, résultats, fichiers traités — tout est parti.
        assert not AnalysisRun.objects.filter(pk=run.pk).exists()
        assert not AnalyticsResult.objects.filter(pk=result.pk).exists()
        assert not ProcessedFile.objects.filter(pk=processed.pk).exists()
        # Fichiers du store : nettoyés, répertoire du run retiré.
        assert not file_path.exists()
        assert not run_dir.exists()
        # Traçage : événement ``analysis_run.deleted`` avec acteur et cible.
        event = AuditEvent.objects.get(action="analysis_run.deleted")
        assert event.actor_id == owner.pk
        assert event.target_type == "AnalysisRun"
        assert str(event.target_id) == str(run.pk)
        assert event.athlete_id == profile.pk

    def test_owner_deletes_pinned_run(self, client):
        """Un run épinglé est supprimé tel quel (``is_pinned`` sans effet)."""
        owner, profile, session, run, _ = _setup(pinned=True)
        response = client.delete(_url(run), **auth_headers(owner))
        assert response.status_code == 204
        assert not AnalysisRun.objects.filter(pk=run.pk).exists()
        # Le run épinglé était le seul : rien d'autre n'a été touché.
        assert AuditEvent.objects.filter(action="analysis_run.deleted").count() == 1
