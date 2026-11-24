"""Tests de l'API grants : ``/api/v1/access-grants/`` (+ accept/revoke).

Règles d'entrée : authentification (401) et email vérifié (403) pour créer ou
accepter un grant ; la révocation n'exige pas l'email vérifié. Chaque mutation
émet son événement d'audit.
"""

from django.utils import timezone

from apps.accounts.tests.factories import UserFactory
from apps.accounts.tests.helpers import auth_headers, post_json
from apps.athletes.tests.factories import AthleteProfileFactory
from apps.audit.models import AuditEvent
from apps.coaches.tests.factories import CoachProfileFactory
from apps.teams.models import AccessGrant, TeamMembership
from apps.teams.tests.factories import (
    AccessGrantFactory,
    TeamAccessGrantFactory,
    TeamFactory,
    TeamMembershipFactory,
)

SCOPE = "sessions:read"


def verified_user():
    """Utilisateur dont l'email est vérifié (requis pour créer/accepter)."""
    user = UserFactory()
    user.email_verified_at = timezone.now()
    user.save(update_fields=["email_verified_at"])
    return user


class TestGrantList:
    def test_anonymous_refused(self, client):
        assert client.get("/api/v1/access-grants/").status_code == 401

    def test_owner_sees_grants_given(self, client):
        owner = verified_user()
        athlete = AthleteProfileFactory(user=owner)
        coach = CoachProfileFactory()
        AccessGrantFactory(athlete=athlete, granted_by=owner, grantee_coach=coach)
        response = client.get("/api/v1/access-grants/", **auth_headers(owner))
        assert response.status_code == 200
        results = response.json()["results"]
        assert len(results) == 1
        assert results[0]["granted_by_id"] == str(owner.pk)

    def test_coach_sees_grants_addressed_to_him(self, client):
        coach_user = verified_user()
        coach = CoachProfileFactory(user=coach_user)
        athlete = AthleteProfileFactory()
        AccessGrantFactory(athlete=athlete, grantee_coach=coach)
        response = client.get("/api/v1/access-grants/", **auth_headers(coach_user))
        assert response.status_code == 200
        results = response.json()["results"]
        assert len(results) == 1
        assert results[0]["grantee_coach_id"] == str(coach.pk)

    def test_unrelated_user_sees_nothing(self, client):
        stranger = verified_user()
        AccessGrantFactory()
        response = client.get("/api/v1/access-grants/", **auth_headers(stranger))
        assert response.json()["results"] == []

    def test_active_team_member_sees_team_grants(self, client):
        member = verified_user()
        team = TeamFactory()
        TeamMembershipFactory(team=team, user=member)  # active par défaut
        athlete = AthleteProfileFactory()
        TeamAccessGrantFactory(athlete=athlete, grantee_team=team)
        response = client.get("/api/v1/access-grants/", **auth_headers(member))
        assert response.status_code == 200
        results = response.json()["results"]
        assert len(results) == 1
        assert results[0]["grantee_type"] == "team"
        assert results[0]["athlete_display_name"] is not None

    def test_pending_team_member_does_not_see_team_grants(self, client):
        member = verified_user()
        team = TeamFactory()
        TeamMembershipFactory(
            team=team, user=member, status=TeamMembership.Status.PENDING
        )
        athlete = AthleteProfileFactory()
        TeamAccessGrantFactory(athlete=athlete, grantee_team=team)
        response = client.get("/api/v1/access-grants/", **auth_headers(member))
        assert response.json()["results"] == []


class TestGrantCreate:
    URL = "/api/v1/access-grants/"

    def test_anonymous_refused(self, client):
        athlete = AthleteProfileFactory()
        coach = CoachProfileFactory()
        payload = {
            "athlete": str(athlete.pk),
            "grantee_type": "coach",
            "grantee_id": str(coach.pk),
            "scopes": [SCOPE],
        }
        assert post_json(client, self.URL, payload).status_code == 401

    def test_unverified_email_refused(self, client):
        owner = UserFactory()  # email non vérifié
        athlete = AthleteProfileFactory(user=owner)
        coach = CoachProfileFactory()
        payload = {
            "athlete": str(athlete.pk),
            "grantee_type": "coach",
            "grantee_id": str(coach.pk),
            "scopes": [SCOPE],
        }
        response = post_json(client, self.URL, payload, **auth_headers(owner))
        assert response.status_code == 403

    def test_owner_creates_pending_coach_grant(self, client):
        owner = verified_user()
        athlete = AthleteProfileFactory(user=owner)
        coach = CoachProfileFactory()
        payload = {
            "athlete": str(athlete.pk),
            "grantee_type": "coach",
            "grantee_id": str(coach.pk),
            "scopes": [SCOPE, "reports:read"],
        }
        response = post_json(client, self.URL, payload, **auth_headers(owner))
        assert response.status_code == 201, response.data
        body = response.json()
        assert body["status"] == AccessGrant.Status.PENDING
        assert body["scopes"] == [SCOPE, "reports:read"]
        event = AuditEvent.objects.get(action="access_grant.created")
        assert event.actor_id == owner.pk

    def test_non_owner_cannot_grant(self, client):
        athlete = AthleteProfileFactory()
        stranger = verified_user()
        coach = CoachProfileFactory()
        payload = {
            "athlete": str(athlete.pk),
            "grantee_type": "coach",
            "grantee_id": str(coach.pk),
            "scopes": [SCOPE],
        }
        response = post_json(client, self.URL, payload, **auth_headers(stranger))
        assert response.status_code == 403

    def test_unknown_scope_refused(self, client):
        owner = verified_user()
        athlete = AthleteProfileFactory(user=owner)
        coach = CoachProfileFactory()
        payload = {
            "athlete": str(athlete.pk),
            "grantee_type": "coach",
            "grantee_id": str(coach.pk),
            "scopes": ["banane:read"],
        }
        response = post_json(client, self.URL, payload, **auth_headers(owner))
        assert response.status_code == 400
        assert response.json()["error"]["code"] == "invalid_scope"

    def test_empty_scopes_refused(self, client):
        owner = verified_user()
        athlete = AthleteProfileFactory(user=owner)
        coach = CoachProfileFactory()
        payload = {
            "athlete": str(athlete.pk),
            "grantee_type": "coach",
            "grantee_id": str(coach.pk),
            "scopes": [],
        }
        response = post_json(client, self.URL, payload, **auth_headers(owner))
        assert response.status_code == 400

    def test_unknown_athlete_404(self, client):
        owner = verified_user()
        coach = CoachProfileFactory()
        payload = {
            "athlete": str(UserFactory().pk),
            "grantee_type": "coach",
            "grantee_id": str(coach.pk),
            "scopes": [SCOPE],
        }
        response = post_json(client, self.URL, payload, **auth_headers(owner))
        assert response.status_code == 404

    def test_team_grant_created_active(self, client):
        owner = verified_user()
        athlete = AthleteProfileFactory(user=owner)
        team = TeamFactory()
        payload = {
            "athlete": str(athlete.pk),
            "grantee_type": "team",
            "grantee_id": str(team.pk),
            "scopes": [SCOPE],
        }
        response = post_json(client, self.URL, payload, **auth_headers(owner))
        assert response.status_code == 201, response.data
        assert response.json()["status"] == AccessGrant.Status.ACTIVE

    def test_duplicate_grant_conflict(self, client):
        owner = verified_user()
        athlete = AthleteProfileFactory(user=owner)
        coach = CoachProfileFactory()
        payload = {
            "athlete": str(athlete.pk),
            "grantee_type": "coach",
            "grantee_id": str(coach.pk),
            "scopes": [SCOPE],
        }
        assert post_json(client, self.URL, payload, **auth_headers(owner)).status_code == 201
        response = post_json(client, self.URL, payload, **auth_headers(owner))
        assert response.status_code == 409
        assert response.json()["error"]["code"] == "conflict"

    def test_reinvite_after_denial_allowed(self, client):
        """Un refus du coach n'empêche pas le propriétaire de réinviter."""
        owner = verified_user()
        athlete = AthleteProfileFactory(user=owner)
        coach_user = verified_user()
        coach = CoachProfileFactory(user=coach_user)
        payload = {
            "athlete": str(athlete.pk),
            "grantee_type": "coach",
            "grantee_id": str(coach.pk),
            "scopes": [SCOPE],
        }
        first_body = post_json(client, self.URL, payload, **auth_headers(owner)).json()
        # Le coach refuse la première invitation.
        response = post_json(
            client,
            f"/api/v1/access-grants/{first_body['id']}/deny/",
            {},
            **auth_headers(coach_user),
        )
        assert response.status_code == 200
        # Le propriétaire réinvite le même coach : nouveau grant ``pending``.
        payload["scopes"] = [SCOPE, "reports:read"]
        response = post_json(client, self.URL, payload, **auth_headers(owner))
        assert response.status_code == 201, response.data
        body = response.json()
        assert body["status"] == AccessGrant.Status.PENDING
        assert body["scopes"] == [SCOPE, "reports:read"]
        # L'ancien grant refusé est conservé comme historique.
        first = AccessGrant.objects.get(pk=first_body["id"])
        assert first.status == AccessGrant.Status.DENIED


class TestGrantAccept:
    def test_anonymous_refused(self, client):
        grant = AccessGrantFactory()
        assert post_json(client, f"/api/v1/access-grants/{grant.pk}/accept/", {}).status_code == 401

    def test_unverified_email_refused(self, client):
        coach_user = UserFactory()  # non vérifié
        coach = CoachProfileFactory(user=coach_user)
        grant = AccessGrantFactory(grantee_coach=coach)
        response = post_json(
            client, f"/api/v1/access-grants/{grant.pk}/accept/", {}, **auth_headers(coach_user)
        )
        assert response.status_code == 403

    def test_beneficiary_accepts(self, client):
        coach_user = verified_user()
        coach = CoachProfileFactory(user=coach_user)
        grant = AccessGrantFactory(grantee_coach=coach, status=AccessGrant.Status.PENDING)
        response = post_json(
            client, f"/api/v1/access-grants/{grant.pk}/accept/", {}, **auth_headers(coach_user)
        )
        assert response.status_code == 200, response.data
        assert response.json()["status"] == AccessGrant.Status.ACTIVE
        event = AuditEvent.objects.get(action="access_grant.accepted")
        assert event.actor_id == coach_user.pk

    def test_non_beneficiary_404(self, client):
        grant = AccessGrantFactory()
        stranger = verified_user()
        response = post_json(
            client, f"/api/v1/access-grants/{grant.pk}/accept/", {}, **auth_headers(stranger)
        )
        assert response.status_code == 404

    def test_expired_grant_410(self, client):
        coach_user = verified_user()
        coach = CoachProfileFactory(user=coach_user)
        grant = AccessGrantFactory(
            grantee_coach=coach,
            status=AccessGrant.Status.PENDING,
            expires_at=timezone.now() - timezone.timedelta(days=1),
        )
        response = post_json(
            client, f"/api/v1/access-grants/{grant.pk}/accept/", {}, **auth_headers(coach_user)
        )
        assert response.status_code == 410
        assert response.json()["error"]["code"] == "grant_expired"


class TestGrantDeny:
    def test_anonymous_refused(self, client):
        grant = AccessGrantFactory(status=AccessGrant.Status.PENDING)
        assert post_json(client, f"/api/v1/access-grants/{grant.pk}/deny/", {}).status_code == 401

    def test_unverified_email_refused(self, client):
        coach_user = UserFactory()  # non vérifié
        coach = CoachProfileFactory(user=coach_user)
        grant = AccessGrantFactory(grantee_coach=coach, status=AccessGrant.Status.PENDING)
        response = post_json(
            client, f"/api/v1/access-grants/{grant.pk}/deny/", {}, **auth_headers(coach_user)
        )
        assert response.status_code == 403

    def test_beneficiary_denies(self, client):
        coach_user = verified_user()
        coach = CoachProfileFactory(user=coach_user)
        athlete = AthleteProfileFactory()
        grant = AccessGrantFactory(
            athlete=athlete, grantee_coach=coach, status=AccessGrant.Status.PENDING
        )
        response = post_json(
            client, f"/api/v1/access-grants/{grant.pk}/deny/", {}, **auth_headers(coach_user)
        )
        assert response.status_code == 200, response.data
        body = response.json()
        assert body["status"] == AccessGrant.Status.DENIED
        # L'identité du sportif reste imbriquée dans la réponse de refus.
        assert body["athlete_id"] == str(athlete.pk)
        assert body["athlete_display_name"] is not None
        event = AuditEvent.objects.get(action="access_grant.denied")
        assert event.actor_id == coach_user.pk

    def test_double_deny_conflict(self, client):
        coach_user = verified_user()
        coach = CoachProfileFactory(user=coach_user)
        grant = AccessGrantFactory(grantee_coach=coach, status=AccessGrant.Status.PENDING)
        assert (
            post_json(
                client, f"/api/v1/access-grants/{grant.pk}/deny/", {}, **auth_headers(coach_user)
            ).status_code
            == 200
        )
        response = post_json(
            client, f"/api/v1/access-grants/{grant.pk}/deny/", {}, **auth_headers(coach_user)
        )
        assert response.status_code == 409
        assert response.json()["error"]["code"] == "conflict"

    def test_deny_active_grant_conflict(self, client):
        coach_user = verified_user()
        coach = CoachProfileFactory(user=coach_user)
        grant = AccessGrantFactory(grantee_coach=coach, status=AccessGrant.Status.ACTIVE)
        response = post_json(
            client, f"/api/v1/access-grants/{grant.pk}/deny/", {}, **auth_headers(coach_user)
        )
        assert response.status_code == 409
        assert response.json()["error"]["code"] == "conflict"

    def test_non_beneficiary_404(self, client):
        grant = AccessGrantFactory(status=AccessGrant.Status.PENDING)
        stranger = verified_user()
        response = post_json(
            client, f"/api/v1/access-grants/{grant.pk}/deny/", {}, **auth_headers(stranger)
        )
        assert response.status_code == 404
        assert response.json()["error"]["code"] == "not_found"

    def test_owner_cannot_deny(self, client):
        """Le refus est l'action du BÉNÉFICIAIRE : le propriétaire n'y a pas droit."""
        owner = verified_user()  # email vérifié pour passer la permission de vue
        athlete = AthleteProfileFactory(user=owner)
        coach = CoachProfileFactory()
        grant = AccessGrantFactory(
            athlete=athlete,
            granted_by=owner,
            grantee_coach=coach,
            status=AccessGrant.Status.PENDING,
        )
        response = post_json(
            client, f"/api/v1/access-grants/{grant.pk}/deny/", {}, **auth_headers(owner)
        )
        assert response.status_code == 404

    def test_expired_grant_410_and_status_persisted(self, client):
        coach_user = verified_user()
        coach = CoachProfileFactory(user=coach_user)
        grant = AccessGrantFactory(
            grantee_coach=coach,
            status=AccessGrant.Status.PENDING,
            expires_at=timezone.now() - timezone.timedelta(days=1),
        )
        response = post_json(
            client, f"/api/v1/access-grants/{grant.pk}/deny/", {}, **auth_headers(coach_user)
        )
        assert response.status_code == 410
        assert response.json()["error"]["code"] == "grant_expired"
        grant.refresh_from_db()
        assert grant.status == AccessGrant.Status.EXPIRED

    def test_denied_grant_opens_no_access(self, client):
        """Un grant ``denied`` n'ouvre aucun accès (sélecteur central)."""
        from core import access

        coach_user = verified_user()
        coach = CoachProfileFactory(user=coach_user)
        athlete = AthleteProfileFactory()
        grant = AccessGrantFactory(
            athlete=athlete, grantee_coach=coach, status=AccessGrant.Status.PENDING
        )
        assert (
            post_json(
                client, f"/api/v1/access-grants/{grant.pk}/deny/", {}, **auth_headers(coach_user)
            ).status_code
            == 200
        )
        # Le coach refusant ne voit plus le sportif dans sa liste autorisée.
        response = client.get("/api/v1/athletes/", **auth_headers(coach_user))
        assert response.status_code == 200
        athlete_ids = [result["id"] for result in response.json()["results"]]
        assert str(athlete.pk) not in athlete_ids
        assert access.can_see_athlete(coach_user, athlete) is False


class TestGrantRevoke:
    def test_anonymous_refused(self, client):
        grant = AccessGrantFactory()
        assert post_json(client, f"/api/v1/access-grants/{grant.pk}/revoke/", {}).status_code == 401

    def test_owner_revokes(self, client):
        owner = UserFactory()  # révocation : email vérifié non requis
        athlete = AthleteProfileFactory(user=owner)
        grant = AccessGrantFactory(athlete=athlete, granted_by=owner)
        response = post_json(
            client, f"/api/v1/access-grants/{grant.pk}/revoke/", {}, **auth_headers(owner)
        )
        assert response.status_code == 200, response.data
        body = response.json()
        assert body["status"] == AccessGrant.Status.REVOKED
        assert body["revoked_at"] is not None
        event = AuditEvent.objects.get(action="access_grant.revoked")
        assert event.actor_id == owner.pk

    def test_non_owner_cannot_revoke(self, client):
        grant = AccessGrantFactory()
        stranger = verified_user()
        response = post_json(
            client, f"/api/v1/access-grants/{grant.pk}/revoke/", {}, **auth_headers(stranger)
        )
        assert response.status_code == 403

    def test_team_grant_revoked_by_owner(self, client):
        owner = UserFactory()
        athlete = AthleteProfileFactory(user=owner)
        team = TeamFactory()
        grant = TeamAccessGrantFactory(athlete=athlete, granted_by=owner, grantee_team=team)
        response = post_json(
            client, f"/api/v1/access-grants/{grant.pk}/revoke/", {}, **auth_headers(owner)
        )
        assert response.status_code == 200
