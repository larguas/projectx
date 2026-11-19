"""Tests du tri serveur de ``GET /api/v1/coaches/`` (``sort_by`` + ``order``).

Sans paramètre, l'ordre par défaut du modèle (``created_at`` croissant) est
conservé ; un champ valide trie croissant/décroissant ; un champ hors liste
blanche (ex. ``bio``) ou un ``order`` invalide → 400 au code stable
``invalid_sort``. L'annuaire étant ouvert à tout utilisateur authentifié, le
tri est testé avec un simple compte.
"""

from datetime import timedelta

from django.utils import timezone

from apps.accounts.tests.factories import UserFactory
from apps.accounts.tests.helpers import auth_headers
from apps.coaches.models import CoachProfile
from apps.coaches.tests.factories import CoachProfileFactory

LIST_URL = "/api/v1/coaches/"


def _backdate(profile: CoachProfile, delta: timedelta) -> None:
    """``created_at`` est ``auto_now_add`` : un ``update()`` queryset passe outre."""
    CoachProfile.objects.filter(pk=profile.pk).update(created_at=timezone.now() - delta)


def _directory():
    """Trois coachs avec des organisations distinctes (l'ordre de création est
    l'ordre du tuple renvoyé)."""
    zephyr = CoachProfileFactory(organization_name="Zephyr Club")
    alpha = CoachProfileFactory(organization_name="Alpha Gym")
    delta = CoachProfileFactory(organization_name="Delta Studio")
    return zephyr, alpha, delta


def _ids(response) -> list[str]:
    return [c["id"] for c in response.json()["results"]]


class TestCoachListSortingDefault:
    def test_no_params_keeps_default_order(self, client):
        viewer = UserFactory()
        zephyr, alpha, delta = _directory()
        _backdate(zephyr, timedelta(days=3))
        _backdate(delta, timedelta(days=1))
        response = client.get(LIST_URL, **auth_headers(viewer))
        assert response.status_code == 200
        # Ordre par défaut du modèle : ``created_at`` croissant.
        assert _ids(response) == [str(zephyr.pk), str(delta.pk), str(alpha.pk)]


class TestCoachListSorting:
    def test_sort_by_organization_name_asc_then_desc(self, client):
        viewer = UserFactory()
        zephyr, alpha, delta = _directory()
        response = client.get(
            LIST_URL, data={"sort_by": "organization_name"}, **auth_headers(viewer)
        )
        assert response.status_code == 200
        assert _ids(response) == [str(alpha.pk), str(delta.pk), str(zephyr.pk)]
        response = client.get(
            LIST_URL,
            data={"sort_by": "organization_name", "order": "desc"},
            **auth_headers(viewer),
        )
        assert _ids(response) == [str(zephyr.pk), str(delta.pk), str(alpha.pk)]

    def test_sort_by_created_at_desc(self, client):
        viewer = UserFactory()
        zephyr, alpha, delta = _directory()
        _backdate(zephyr, timedelta(days=3))
        _backdate(delta, timedelta(days=1))
        response = client.get(
            LIST_URL, data={"sort_by": "created_at", "order": "desc"}, **auth_headers(viewer)
        )
        assert response.status_code == 200
        assert _ids(response) == [str(alpha.pk), str(delta.pk), str(zephyr.pk)]


class TestCoachListSortingErrors:
    def test_sort_by_outside_whitelist_refused(self, client):
        viewer = UserFactory()
        _directory()
        # ``bio`` est visible dans la réponse mais n'est pas triable.
        response = client.get(LIST_URL, data={"sort_by": "bio"}, **auth_headers(viewer))
        assert response.status_code == 400
        assert response.json()["error"]["code"] == "invalid_sort"

    def test_invalid_order_refused(self, client):
        viewer = UserFactory()
        _directory()
        response = client.get(
            LIST_URL, data={"sort_by": "created_at", "order": "sideways"}, **auth_headers(viewer)
        )
        assert response.status_code == 400
        assert response.json()["error"]["code"] == "invalid_sort"
