"""Tests de l'API coachs : annuaire, création à la demande, ``/me/``, détail/mise à jour.

L'annuaire est ouvert à tout utilisateur authentifié (pas de grant requis) ;
l'email n'est jamais exposé. Le champ ``is_owner`` permet de repérer « soi »
dans l'annuaire et le détail sans stocker d'identifiant côté client.

Seules la création, la lecture de ``me/`` et la mise à jour exigent un abonnement
Coach actif (entitlement ``coach`` de l'offre effective) : l'espace coach
appartient aux utilisateurs qui ont payé l'offre Coach.
"""

import json

from apps.accounts.tests.factories import UserFactory
from apps.accounts.tests.helpers import auth_headers, post_json
from apps.coaches.models import CoachProfile
from apps.coaches.tests.factories import CoachProfileFactory, coach_subscription_for
from apps.subscriptions.models import Subscription


def patch_json(client, url: str, payload: dict, **extra):
    return client.patch(url, data=json.dumps(payload), content_type="application/json", **extra)


class TestCoachDirectory:
    def test_anonymous_refused(self, client):
        response = client.get("/api/v1/coaches/")
        assert response.status_code == 401

    def test_any_authenticated_user_can_browse(self, client):
        user = UserFactory()
        CoachProfileFactory(organization_name="Club Alpin")
        response = client.get("/api/v1/coaches/", **auth_headers(user))
        assert response.status_code == 200
        results = response.json()["results"]
        assert len(results) == 1
        assert "email" not in results[0]

    def test_filter_by_organization_case_insensitive(self, client):
        user = UserFactory()
        matching = CoachProfileFactory(organization_name="Club Alpin")
        CoachProfileFactory(organization_name="Élite Paris")
        response = client.get("/api/v1/coaches/?organization_name=alpin", **auth_headers(user))
        assert [c["id"] for c in response.json()["results"]] == [str(matching.pk)]


class TestCreateCoachProfile:
    def test_creates_own_profile(self, client):
        user = UserFactory()
        coach_subscription_for(user)  # abonnement Coach actif requis
        payload = {"organization_name": "Club Alpin", "bio": "10 ans d'expérience"}
        response = post_json(client, "/api/v1/coaches/", payload, **auth_headers(user))
        assert response.status_code == 201, response.data
        body = response.json()
        assert body["organization_name"] == "Club Alpin"
        assert "email" not in body
        assert CoachProfile.objects.filter(user=user).exists()

    def test_second_creation_conflict(self, client):
        user = UserFactory()
        coach_subscription_for(user)
        post_json(client, "/api/v1/coaches/", {}, **auth_headers(user))
        response = post_json(client, "/api/v1/coaches/", {}, **auth_headers(user))
        assert response.status_code == 409
        assert response.json()["error"]["code"] == "conflict"

    def test_anonymous_cannot_create(self, client):
        response = post_json(client, "/api/v1/coaches/", {})
        assert response.status_code == 401

    def test_without_coach_subscription_refused(self, client):
        user = UserFactory()  # aucun abonnement
        response = post_json(client, "/api/v1/coaches/", {}, **auth_headers(user))
        assert response.status_code == 403
        assert response.json()["error"]["code"] == "subscription_required"
        assert not CoachProfile.objects.filter(user=user).exists()

    def test_without_coach_profile_refused_even_with_essential_plan(self, client):
        # L'offre gratuite (essential) ne donne accès ni au profil coach ni à l'espace coach.
        from apps.subscriptions.models import Plan
        from apps.subscriptions.tests.factories import SubscriptionFactory

        user = UserFactory()
        SubscriptionFactory(user=user, plan=Plan.objects.get(slug="essential"))
        response = post_json(client, "/api/v1/coaches/", {}, **auth_headers(user))
        assert response.status_code == 403
        assert response.json()["error"]["code"] == "subscription_required"


class TestCoachMe:
    """``GET /api/v1/coaches/me/`` : propre profil coach de l'utilisateur."""

    def test_returns_own_profile(self, client):
        owner = UserFactory()
        coach_subscription_for(owner)
        profile = CoachProfileFactory(user=owner, organization_name="Club Alpin", bio="10 ans")
        response = client.get("/api/v1/coaches/me/", **auth_headers(owner))
        assert response.status_code == 200
        body = response.json()
        assert body["id"] == str(profile.pk)
        assert body["organization_name"] == "Club Alpin"
        assert body["bio"] == "10 ans"
        assert body["is_owner"] is True
        assert "email" not in body

    def test_without_profile_404(self, client):
        user = UserFactory()
        coach_subscription_for(user)
        response = client.get("/api/v1/coaches/me/", **auth_headers(user))
        assert response.status_code == 404
        assert response.json()["error"]["code"] == "not_found"

    def test_without_coach_subscription_403(self, client):
        user = UserFactory()
        CoachProfileFactory(user=user)
        Subscription.objects.filter(user=user).delete()  # abonnement expiré : repli essentiel
        response = client.get("/api/v1/coaches/me/", **auth_headers(user))
        assert response.status_code == 403
        assert response.json()["error"]["code"] == "subscription_required"

    def test_without_subscription_and_no_profile_also_403(self, client):
        # La règle de l'espace coach prime sur la présence du profil : un abonné
        # absent reçoit la même 403, quelle que soit son histoire.
        user = UserFactory()
        response = client.get("/api/v1/coaches/me/", **auth_headers(user))
        assert response.status_code == 403
        assert response.json()["error"]["code"] == "subscription_required"

    def test_anonymous_refused(self, client):
        response = client.get("/api/v1/coaches/me/")
        assert response.status_code == 401


class TestIsOwner:
    """Champ ``is_owner`` : vrai sur son propre profil, faux ailleurs."""

    def test_directory_flags_own_profile(self, client):
        owner = UserFactory()
        own = CoachProfileFactory(user=owner)
        other = CoachProfileFactory()
        response = client.get("/api/v1/coaches/", **auth_headers(owner))
        assert response.status_code == 200
        by_id = {c["id"]: c for c in response.json()["results"]}
        assert by_id[str(own.pk)]["is_owner"] is True
        assert by_id[str(other.pk)]["is_owner"] is False

    def test_own_detail_is_owner_true(self, client):
        owner = UserFactory()
        own = CoachProfileFactory(user=owner)
        response = client.get(f"/api/v1/coaches/{own.pk}/", **auth_headers(owner))
        assert response.status_code == 200
        assert response.json()["is_owner"] is True

    def test_other_detail_is_owner_false(self, client):
        profile = CoachProfileFactory()
        stranger = UserFactory()
        response = client.get(f"/api/v1/coaches/{profile.pk}/", **auth_headers(stranger))
        assert response.status_code == 200
        assert response.json()["is_owner"] is False


class TestCoachDetail:
    def test_any_authenticated_user_can_read(self, client):
        user = UserFactory()
        profile = CoachProfileFactory(organization_name="Club Alpin")
        response = client.get(f"/api/v1/coaches/{profile.pk}/", **auth_headers(user))
        assert response.status_code == 200
        assert response.json()["organization_name"] == "Club Alpin"

    def test_unknown_id_404(self, client):
        user = UserFactory()
        response = client.get(f"/api/v1/coaches/{UserFactory().pk}/", **auth_headers(user))
        assert response.status_code == 404

    def test_owner_updates_own_profile(self, client):
        owner = UserFactory()
        profile = CoachProfileFactory(user=owner)
        response = patch_json(
            client, f"/api/v1/coaches/{profile.pk}/", {"bio": "nouveau bio"}, **auth_headers(owner)
        )
        assert response.status_code == 200, response.data
        profile.refresh_from_db()
        assert profile.bio == "nouveau bio"

    def test_non_owner_cannot_update(self, client):
        profile = CoachProfileFactory()
        stranger = UserFactory()
        response = patch_json(
            client, f"/api/v1/coaches/{profile.pk}/", {"bio": "piratage"}, **auth_headers(stranger)
        )
        assert response.status_code == 403
        assert response.json()["error"]["code"] == "forbidden"

    def test_owner_without_coach_subscription_cannot_update(self, client):
        owner = UserFactory()
        profile = CoachProfileFactory(user=owner)
        Subscription.objects.filter(user=owner).delete()
        response = patch_json(
            client, f"/api/v1/coaches/{profile.pk}/", {"bio": "x"}, **auth_headers(owner)
        )
        assert response.status_code == 403
        assert response.json()["error"]["code"] == "subscription_required"
        profile.refresh_from_db()
        assert profile.bio == ""

    def test_anonymous_cannot_update(self, client):
        profile = CoachProfileFactory()
        response = patch_json(client, f"/api/v1/coaches/{profile.pk}/", {"bio": "x"})
        assert response.status_code == 401
