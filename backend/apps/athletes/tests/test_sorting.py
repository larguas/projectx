"""Tests du tri serveur de ``GET /api/v1/athletes/`` (``sort_by`` + ``order``).

Sans paramètre, l'ordre par défaut du modèle (``created_at`` croissant) est
conservé ; un champ valide trie croissant/décroissant — ``display_name`` est
trié sur le compte utilisateur (nom, prénom) ; un champ hors liste blanche ou
un ``order`` invalide → 400 au code stable ``invalid_sort`` (sans événement
d'audit).
"""

from datetime import timedelta

from django.utils import timezone

from apps.accounts.tests.factories import UserFactory
from apps.accounts.tests.helpers import auth_headers
from apps.athletes.models import AthleteProfile
from apps.athletes.tests.factories import AthleteProfileFactory
from apps.audit.models import AuditEvent
from apps.coaches.tests.factories import CoachProfileFactory
from apps.teams.tests.factories import AccessGrantFactory

LIST_URL = "/api/v1/athletes/"


def _backdate(profile: AthleteProfile, delta: timedelta) -> None:
    """``created_at`` est ``auto_now_add`` : un ``update()`` queryset passe outre."""
    AthleteProfile.objects.filter(pk=profile.pk).update(created_at=timezone.now() - delta)


def _coach_with_athletes():
    """Un coach qui voit trois sportifs via des grants actifs.

    Les comptes portent des noms distincts (tri ``display_name``) et les
    profils des sports distincts (tri ``sport``).
    """
    coach_user = UserFactory()
    coach = CoachProfileFactory(user=coach_user)
    profiles = []
    for first, last, sport in (
        ("Chloé", "Bernard", "Rugby"),
        ("Bob", "Dubois", "Tennis"),
        ("Alice", "Martin", "Natation"),
    ):
        user = UserFactory(first_name=first, last_name=last)
        profile = AthleteProfileFactory(user=user, sport=sport)
        AccessGrantFactory(athlete=profile, grantee_coach=coach, scopes=["sessions:read"])
        profiles.append(profile)
    return coach_user, profiles


def _ids(response) -> list[str]:
    return [p["id"] for p in response.json()["results"]]


class TestAthleteListSortingDefault:
    def test_no_params_keeps_default_order(self, client):
        coach_user, (bernard, dubois, martin) = _coach_with_athletes()
        _backdate(bernard, timedelta(days=3))
        _backdate(martin, timedelta(days=1))
        response = client.get(LIST_URL, **auth_headers(coach_user))
        assert response.status_code == 200
        # Ordre par défaut du modèle : ``created_at`` croissant.
        assert _ids(response) == [str(bernard.pk), str(martin.pk), str(dubois.pk)]


class TestAthleteListSorting:
    def test_sort_by_display_name_asc_then_desc(self, client):
        coach_user, (bernard, dubois, martin) = _coach_with_athletes()
        response = client.get(
            LIST_URL, data={"sort_by": "display_name", "order": "asc"}, **auth_headers(coach_user)
        )
        assert response.status_code == 200
        # Tri sur (nom, prénom) : Bernard < Dubois < Martin.
        assert _ids(response) == [str(bernard.pk), str(dubois.pk), str(martin.pk)]
        response = client.get(
            LIST_URL, data={"sort_by": "display_name", "order": "desc"}, **auth_headers(coach_user)
        )
        assert _ids(response) == [str(martin.pk), str(dubois.pk), str(bernard.pk)]

    def test_sort_by_sport_asc_then_desc(self, client):
        coach_user, (rugby, tennis, natation) = _coach_with_athletes()
        response = client.get(LIST_URL, data={"sort_by": "sport"}, **auth_headers(coach_user))
        assert response.status_code == 200
        assert _ids(response) == [str(natation.pk), str(rugby.pk), str(tennis.pk)]
        response = client.get(
            LIST_URL, data={"sort_by": "sport", "order": "desc"}, **auth_headers(coach_user)
        )
        assert _ids(response) == [str(tennis.pk), str(rugby.pk), str(natation.pk)]

    def test_sort_by_created_at_desc(self, client):
        coach_user, (bernard, dubois, martin) = _coach_with_athletes()
        _backdate(bernard, timedelta(days=3))
        _backdate(martin, timedelta(days=1))
        response = client.get(
            LIST_URL, data={"sort_by": "created_at", "order": "desc"}, **auth_headers(coach_user)
        )
        assert response.status_code == 200
        assert _ids(response) == [str(dubois.pk), str(martin.pk), str(bernard.pk)]


class TestAthleteListSortingErrors:
    def test_sort_by_outside_whitelist_refused(self, client):
        coach_user, _profiles = _coach_with_athletes()
        response = client.get(LIST_URL, data={"sort_by": "email"}, **auth_headers(coach_user))
        assert response.status_code == 400
        assert response.json()["error"]["code"] == "invalid_sort"

    def test_invalid_order_refused(self, client):
        coach_user, _profiles = _coach_with_athletes()
        response = client.get(
            LIST_URL, data={"sort_by": "sport", "order": "x"}, **auth_headers(coach_user)
        )
        assert response.status_code == 400
        assert response.json()["error"]["code"] == "invalid_sort"

    def test_invalid_sort_does_not_emit_audit_event(self, client):
        """Le 400 intervient avant le comptage/traçage de la liste."""
        coach_user, _profiles = _coach_with_athletes()
        response = client.get(LIST_URL, data={"sort_by": "bogus"}, **auth_headers(coach_user))
        assert response.status_code == 400
        assert not AuditEvent.objects.filter(action="athlete.listed").exists()
