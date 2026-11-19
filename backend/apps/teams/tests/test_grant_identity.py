"""Tests de l'identité du sportif dans les réponses grant (correction n°06).

``athlete_id`` + ``athlete_display_name`` sont imbriqués dans CHAQUE réponse
grant : le coach destinataire sait QUI l'invite alors que
``GET /athletes/{id}/`` renvoie 404 tant que le grant est ``pending`` (par
conception, cf. ``core.access.can_see_athlete``). JAMAIS l'email du sportif
(donnée personnelle, règle « données privées par défaut »).
"""

import json

from django.utils import timezone

from apps.accounts.tests.factories import UserFactory
from apps.accounts.tests.helpers import auth_headers
from apps.athletes.tests.factories import AthleteProfileFactory
from apps.coaches.tests.factories import CoachProfileFactory
from apps.teams import serializers
from apps.teams.models import AccessGrant
from apps.teams.tests.factories import AccessGrantFactory


def verified_user(**overrides):
    """Utilisateur dont l'email est vérifié (requis pour lire les grants)."""
    user = UserFactory(**overrides)
    user.email_verified_at = timezone.now()
    user.save(update_fields=["email_verified_at"])
    return user


class TestGrantAthleteIdentityApi:
    def test_coach_sees_identity_on_pending_grant(self, client):
        owner = UserFactory(first_name="  Camille ", last_name="Durand")
        athlete = AthleteProfileFactory(user=owner)
        coach_user = verified_user()
        coach = CoachProfileFactory(user=coach_user)
        AccessGrantFactory(athlete=athlete, grantee_coach=coach, status=AccessGrant.Status.PENDING)
        response = client.get("/api/v1/access-grants/", **auth_headers(coach_user))
        assert response.status_code == 200
        results = response.json()["results"]
        assert len(results) == 1
        grant = results[0]
        assert grant["athlete_id"] == str(athlete.pk)
        assert grant["athlete_display_name"] == "Camille Durand"

    def test_athlete_email_never_in_grant_response(self, client):
        owner = UserFactory(first_name="Camille", last_name="Durand")
        athlete = AthleteProfileFactory(user=owner)
        coach_user = verified_user()
        coach = CoachProfileFactory(user=coach_user)
        AccessGrantFactory(athlete=athlete, grantee_coach=coach, status=AccessGrant.Status.PENDING)
        response = client.get("/api/v1/access-grants/", **auth_headers(coach_user))
        assert response.status_code == 200
        body = json.dumps(response.json(), ensure_ascii=False)
        # Assertion explicite : jamais l'email du sportif, ni de champ email.
        assert owner.email not in body
        for grant in response.json()["results"]:
            assert "email" not in grant

    def test_owner_sees_identity_too(self, client):
        owner = verified_user(first_name="Camille", last_name="Durand")
        athlete = AthleteProfileFactory(user=owner)
        coach = CoachProfileFactory()
        AccessGrantFactory(athlete=athlete, grantee_coach=coach)  # actif par défaut
        response = client.get("/api/v1/access-grants/", **auth_headers(owner))
        assert response.status_code == 200
        results = response.json()["results"]
        assert len(results) == 1
        assert results[0]["athlete_id"] == str(athlete.pk)
        assert results[0]["athlete_display_name"] == "Camille Durand"


class TestAthleteDisplayNameRules:
    """Règle « Prénom Nom » : strip, UNE espace ; ``None`` si les deux vides."""

    def _data(self, owner):
        athlete = AthleteProfileFactory(user=owner)
        grant = AccessGrantFactory(athlete=athlete, status=AccessGrant.Status.PENDING)
        return serializers.AccessGrantSerializer(grant).data

    def test_both_empty_is_none(self):
        data = self._data(UserFactory(first_name="", last_name=""))
        assert data["athlete_display_name"] is None

    def test_whitespace_only_is_none(self):
        data = self._data(UserFactory(first_name="   ", last_name="\t"))
        assert data["athlete_display_name"] is None

    def test_strip_and_single_space(self):
        data = self._data(UserFactory(first_name="  Camille  ", last_name="  Durand "))
        assert data["athlete_display_name"] == "Camille Durand"

    def test_only_first_name(self):
        data = self._data(UserFactory(first_name="Jean", last_name=""))
        assert data["athlete_display_name"] == "Jean"

    def test_only_last_name(self):
        data = self._data(UserFactory(first_name="", last_name="Martin"))
        assert data["athlete_display_name"] == "Martin"
