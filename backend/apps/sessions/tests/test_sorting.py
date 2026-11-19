"""Tests du tri serveur de ``GET /api/v1/sessions/`` (``sort_by`` + ``order``).

Sans paramètre, l'ordre par défaut du modèle (``-created_at``) est conservé ;
un champ valide trie croissant/décroissant ; les valeurs NULL (``started_at``)
restent TOUJOURS en fin de liste ; un champ hors liste blanche ou un ``order``
invalide → 400 au code stable ``invalid_sort`` (sans événement d'audit).
"""

from datetime import timedelta

from django.utils import timezone

from apps.accounts.tests.factories import UserFactory
from apps.accounts.tests.helpers import auth_headers
from apps.athletes.tests.factories import AthleteProfileFactory
from apps.audit.models import AuditEvent
from apps.coaches.tests.factories import CoachProfileFactory
from apps.sessions.models import Session
from apps.sessions.tests.factories import make_session
from apps.teams.tests.factories import AccessGrantFactory

LIST_URL = "/api/v1/sessions/"


def _backdate(session: Session, delta: timedelta) -> None:
    """``created_at`` est ``auto_now_add`` : un ``update()`` queryset passe outre."""
    Session.objects.filter(pk=session.pk).update(created_at=timezone.now() - delta)


def _ids(response) -> list[str]:
    return [s["id"] for s in response.json()["results"]]


class TestSessionListSortingDefault:
    def test_no_params_keeps_default_order(self, client):
        superuser = UserFactory(is_superuser=True)
        oldest = make_session()
        middle = make_session()
        newest = make_session()
        _backdate(oldest, timedelta(days=3))
        _backdate(middle, timedelta(days=1))
        response = client.get(LIST_URL, **auth_headers(superuser))
        assert response.status_code == 200
        # Ordre par défaut du modèle : ``-created_at``.
        assert _ids(response) == [str(newest.pk), str(middle.pk), str(oldest.pk)]


class TestSessionListSorting:
    def test_sort_by_created_at_asc_then_desc(self, client):
        superuser = UserFactory(is_superuser=True)
        oldest = make_session()
        middle = make_session()
        newest = make_session()
        _backdate(oldest, timedelta(days=3))
        _backdate(middle, timedelta(days=1))
        response = client.get(
            LIST_URL, data={"sort_by": "created_at", "order": "asc"}, **auth_headers(superuser)
        )
        assert response.status_code == 200
        assert _ids(response) == [str(oldest.pk), str(middle.pk), str(newest.pk)]
        response = client.get(
            LIST_URL, data={"sort_by": "created_at", "order": "desc"}, **auth_headers(superuser)
        )
        assert _ids(response) == [str(newest.pk), str(middle.pk), str(oldest.pk)]

    def test_sort_by_started_at_nulls_always_last(self, client):
        superuser = UserFactory(is_superuser=True)
        now = timezone.now()
        not_started = make_session()  # ``started_at`` NULL (jamais démarrée)
        early = make_session(started_at=now - timedelta(hours=5))
        late = make_session(started_at=now - timedelta(hours=1))
        response = client.get(LIST_URL, data={"sort_by": "started_at"}, **auth_headers(superuser))
        assert response.status_code == 200
        assert _ids(response) == [str(early.pk), str(late.pk), str(not_started.pk)]
        response = client.get(
            LIST_URL, data={"sort_by": "started_at", "order": "desc"}, **auth_headers(superuser)
        )
        # NULL en fin de liste même en décroissant.
        assert _ids(response) == [str(late.pk), str(early.pk), str(not_started.pk)]

    def test_sort_by_status_asc_then_desc(self, client):
        superuser = UserFactory(is_superuser=True)
        recording = make_session(status="recording")
        created = make_session()  # statut ``created`` par défaut
        completed = make_session(status="completed")
        response = client.get(LIST_URL, data={"sort_by": "status"}, **auth_headers(superuser))
        assert response.status_code == 200
        assert _ids(response) == [str(completed.pk), str(created.pk), str(recording.pk)]
        response = client.get(
            LIST_URL, data={"sort_by": "status", "order": "desc"}, **auth_headers(superuser)
        )
        assert _ids(response) == [str(recording.pk), str(created.pk), str(completed.pk)]

    def test_sort_combines_with_filters(self, client):
        superuser = UserFactory(is_superuser=True)
        profile_a = AthleteProfileFactory()
        old = make_session(athlete=profile_a)
        new = make_session(athlete=profile_a)
        _backdate(old, timedelta(days=2))
        make_session()  # d'un autre sportif : exclu par le filtre ``athlete``
        response = client.get(
            LIST_URL,
            data={"athlete": str(profile_a.pk), "sort_by": "created_at", "order": "asc"},
            **auth_headers(superuser),
        )
        assert response.status_code == 200
        assert _ids(response) == [str(old.pk), str(new.pk)]


class TestSessionListSortingErrors:
    def test_sort_by_outside_whitelist_refused(self, client):
        superuser = UserFactory(is_superuser=True)
        make_session()
        response = client.get(LIST_URL, data={"sort_by": "height_cm"}, **auth_headers(superuser))
        assert response.status_code == 400
        assert response.json()["error"]["code"] == "invalid_sort"

    def test_invalid_order_refused(self, client):
        superuser = UserFactory(is_superuser=True)
        make_session()
        response = client.get(
            LIST_URL, data={"sort_by": "created_at", "order": "up"}, **auth_headers(superuser)
        )
        assert response.status_code == 400
        assert response.json()["error"]["code"] == "invalid_sort"

    def test_invalid_sort_does_not_emit_audit_event(self, client):
        """Le 400 intervient avant le comptage/traçage de la liste."""
        coach_user = UserFactory()
        coach = CoachProfileFactory(user=coach_user)
        profile = AthleteProfileFactory()
        make_session(athlete=profile)
        AccessGrantFactory(athlete=profile, grantee_coach=coach, scopes=["sessions:read"])
        response = client.get(LIST_URL, data={"sort_by": "bogus"}, **auth_headers(coach_user))
        assert response.status_code == 400
        assert not AuditEvent.objects.filter(action="session.listed").exists()
