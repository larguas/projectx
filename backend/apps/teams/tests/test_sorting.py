"""Tests du tri serveur des listes de la feature 03 (``sort_by`` + ``order``) :

- ``GET /api/v1/teams/{team_id}/members/`` : membres d'une équipe ;
- ``GET /api/v1/access-grants/`` : autorisations de partage.

Sans paramètre, l'ordre par défaut des modèles (``created_at`` croissant) est
conservé ; un champ valide trie croissant/décroissant — les valeurs NULL
(``granted_at``, ``expires_at``) restent TOUJOURS en fin de liste ; un champ
hors liste blanche ou un ``order`` invalide → 400 au code stable
``invalid_sort``.
"""

from datetime import timedelta

from django.utils import timezone

from apps.accounts.tests.factories import UserFactory
from apps.accounts.tests.helpers import auth_headers
from apps.athletes.tests.factories import AthleteProfileFactory
from apps.coaches.tests.factories import CoachProfileFactory
from apps.teams.models import AccessGrant, TeamMembership
from apps.teams.tests.factories import (
    AccessGrantFactory,
    TeamAccessGrantFactory,
    TeamFactory,
    TeamMembershipFactory,
)

GRANTS_URL = "/api/v1/access-grants/"


def verified_user():
    """Utilisateur dont l'email est vérifié (requis pour lister les grants)."""
    user = UserFactory()
    user.email_verified_at = timezone.now()
    user.save(update_fields=["email_verified_at"])
    return user


def _backdate_membership(membership: TeamMembership, delta: timedelta) -> None:
    """``created_at`` est ``auto_now_add`` : un ``update()`` queryset passe outre."""
    TeamMembership.objects.filter(pk=membership.pk).update(created_at=timezone.now() - delta)


def _backdate_grant(grant: AccessGrant, delta: timedelta) -> None:
    """``created_at`` est ``auto_now_add`` : un ``update()`` queryset passe outre."""
    AccessGrant.objects.filter(pk=grant.pk).update(created_at=timezone.now() - delta)


def _owner_membership(team) -> TeamMembership:
    return TeamMembership.objects.get(team=team, user=team.owner)


def _ids(response) -> list[str]:
    return [item["id"] for item in response.json()["results"]]


class TestMemberListSortingDefault:
    def test_no_params_keeps_default_order(self, client):
        team = TeamFactory()
        owner_membership = _owner_membership(team)
        coach = TeamMembershipFactory(team=team, role=TeamMembership.Role.COACH)
        athlete = TeamMembershipFactory(team=team)  # rôle ``athlete`` par défaut
        _backdate_membership(coach, timedelta(days=3))
        _backdate_membership(owner_membership, timedelta(days=1))
        response = client.get(f"/api/v1/teams/{team.pk}/members/", **auth_headers(team.owner))
        assert response.status_code == 200
        # Ordre par défaut du modèle : ``created_at`` croissant.
        assert _ids(response) == [str(coach.pk), str(owner_membership.pk), str(athlete.pk)]


class TestMemberListSorting:
    def test_sort_by_role_asc_then_desc(self, client):
        team = TeamFactory()
        owner_membership = _owner_membership(team)
        coach = TeamMembershipFactory(team=team, role=TeamMembership.Role.COACH)
        athlete = TeamMembershipFactory(team=team)
        response = client.get(
            f"/api/v1/teams/{team.pk}/members/",
            data={"sort_by": "role"},
            **auth_headers(team.owner),
        )
        assert response.status_code == 200
        # Tri alphabétique : ``athlete`` < ``coach`` < ``owner``.
        assert _ids(response) == [str(athlete.pk), str(coach.pk), str(owner_membership.pk)]
        response = client.get(
            f"/api/v1/teams/{team.pk}/members/",
            data={"sort_by": "role", "order": "desc"},
            **auth_headers(team.owner),
        )
        assert _ids(response) == [str(owner_membership.pk), str(coach.pk), str(athlete.pk)]

    def test_sort_by_status_asc_then_desc(self, client):
        team = TeamFactory()
        owner_membership = _owner_membership(team)  # statut ``active``
        pending = TeamMembershipFactory(team=team, status=TeamMembership.Status.PENDING)
        response = client.get(
            f"/api/v1/teams/{team.pk}/members/",
            data={"sort_by": "status"},
            **auth_headers(team.owner),
        )
        assert response.status_code == 200
        # Tri alphabétique : ``active`` < ``pending``.
        assert _ids(response) == [str(owner_membership.pk), str(pending.pk)]
        response = client.get(
            f"/api/v1/teams/{team.pk}/members/",
            data={"sort_by": "status", "order": "desc"},
            **auth_headers(team.owner),
        )
        assert _ids(response) == [str(pending.pk), str(owner_membership.pk)]

    def test_sort_by_created_at_desc(self, client):
        team = TeamFactory()
        owner_membership = _owner_membership(team)
        coach = TeamMembershipFactory(team=team, role=TeamMembership.Role.COACH)
        athlete = TeamMembershipFactory(team=team)
        _backdate_membership(coach, timedelta(days=3))
        _backdate_membership(owner_membership, timedelta(days=1))
        response = client.get(
            f"/api/v1/teams/{team.pk}/members/",
            data={"sort_by": "created_at", "order": "desc"},
            **auth_headers(team.owner),
        )
        assert response.status_code == 200
        assert _ids(response) == [str(athlete.pk), str(owner_membership.pk), str(coach.pk)]

    def test_sort_combines_with_role_filter(self, client):
        team = TeamFactory()
        old_coach = TeamMembershipFactory(team=team, role=TeamMembership.Role.COACH)
        new_coach = TeamMembershipFactory(team=team, role=TeamMembership.Role.COACH)
        TeamMembershipFactory(team=team)  # exclu par le filtre ``role``
        _backdate_membership(old_coach, timedelta(days=2))
        response = client.get(
            f"/api/v1/teams/{team.pk}/members/",
            data={"role": "coach", "sort_by": "created_at", "order": "asc"},
            **auth_headers(team.owner),
        )
        assert response.status_code == 200
        assert _ids(response) == [str(old_coach.pk), str(new_coach.pk)]


class TestMemberListSortingErrors:
    def test_sort_by_email_refused(self, client):
        """``email`` est visible dans la réponse mais pas triable (dérivé du compte)."""
        team = TeamFactory()
        response = client.get(
            f"/api/v1/teams/{team.pk}/members/",
            data={"sort_by": "email"},
            **auth_headers(team.owner),
        )
        assert response.status_code == 400
        assert response.json()["error"]["code"] == "invalid_sort"

    def test_invalid_order_refused(self, client):
        team = TeamFactory()
        response = client.get(
            f"/api/v1/teams/{team.pk}/members/",
            data={"sort_by": "role", "order": "up"},
            **auth_headers(team.owner),
        )
        assert response.status_code == 400
        assert response.json()["error"]["code"] == "invalid_sort"

    def test_non_member_gets_404_with_sort_params(self, client):
        """Le tri n'ouvre pas l'accès : un non-membre ne voit rien (404)."""
        team = TeamFactory()
        stranger = UserFactory()
        response = client.get(
            f"/api/v1/teams/{team.pk}/members/",
            data={"sort_by": "role"},
            **auth_headers(stranger),
        )
        assert response.status_code == 404


def _owner_with_grants():
    """Un propriétaire de profil (email vérifié) qui a accordé trois grants.

    Bénéficiaires distincts pour éviter les égalités sur ``grantee_type`` :
    deux coachs puis une équipe.
    """
    owner = verified_user()
    athlete = AthleteProfileFactory(user=owner)
    first = AccessGrantFactory(athlete=athlete, granted_by=owner)
    second = AccessGrantFactory(
        athlete=athlete, granted_by=owner, grantee_coach=CoachProfileFactory()
    )
    third = TeamAccessGrantFactory(athlete=athlete, granted_by=owner)
    return owner, (first, second, third)


class TestAccessGrantListSortingDefault:
    def test_no_params_keeps_default_order(self, client):
        owner, (first, second, third) = _owner_with_grants()
        _backdate_grant(first, timedelta(days=3))
        _backdate_grant(second, timedelta(days=1))
        response = client.get(GRANTS_URL, **auth_headers(owner))
        assert response.status_code == 200
        # Ordre par défaut du modèle : ``created_at`` croissant.
        assert _ids(response) == [str(first.pk), str(second.pk), str(third.pk)]


class TestAccessGrantListSorting:
    def test_sort_by_status_asc_then_desc(self, client):
        owner = verified_user()
        athlete = AthleteProfileFactory(user=owner)
        active = AccessGrantFactory(athlete=athlete, granted_by=owner)  # ``active`` par défaut
        denied = AccessGrantFactory(
            athlete=athlete,
            granted_by=owner,
            grantee_coach=CoachProfileFactory(),
            status=AccessGrant.Status.DENIED,
        )
        pending = TeamAccessGrantFactory(
            athlete=athlete, granted_by=owner, status=AccessGrant.Status.PENDING
        )
        response = client.get(GRANTS_URL, data={"sort_by": "status"}, **auth_headers(owner))
        assert response.status_code == 200
        # Tri alphabétique : ``active`` < ``denied`` < ``pending``.
        assert _ids(response) == [str(active.pk), str(denied.pk), str(pending.pk)]
        response = client.get(
            GRANTS_URL, data={"sort_by": "status", "order": "desc"}, **auth_headers(owner)
        )
        assert _ids(response) == [str(pending.pk), str(denied.pk), str(active.pk)]

    def test_sort_by_grantee_type_asc_then_desc(self, client):
        owner = verified_user()
        athlete = AthleteProfileFactory(user=owner)
        to_coach = AccessGrantFactory(athlete=athlete, granted_by=owner)  # bénéficiaire coach
        to_team = TeamAccessGrantFactory(athlete=athlete, granted_by=owner)
        response = client.get(GRANTS_URL, data={"sort_by": "grantee_type"}, **auth_headers(owner))
        assert response.status_code == 200
        # Tri alphabétique : ``coach`` < ``team``.
        assert _ids(response) == [str(to_coach.pk), str(to_team.pk)]
        response = client.get(
            GRANTS_URL, data={"sort_by": "grantee_type", "order": "desc"}, **auth_headers(owner)
        )
        assert _ids(response) == [str(to_team.pk), str(to_coach.pk)]

    def test_sort_by_granted_at_nulls_always_last(self, client):
        owner = verified_user()
        athlete = AthleteProfileFactory(user=owner)
        now = timezone.now()
        early = AccessGrantFactory(
            athlete=athlete, granted_by=owner, granted_at=now - timedelta(hours=5)
        )
        late = AccessGrantFactory(
            athlete=athlete,
            granted_by=owner,
            grantee_coach=CoachProfileFactory(),
            granted_at=now - timedelta(hours=1),
        )
        never = TeamAccessGrantFactory(athlete=athlete, granted_by=owner, granted_at=None)
        response = client.get(GRANTS_URL, data={"sort_by": "granted_at"}, **auth_headers(owner))
        assert response.status_code == 200
        assert _ids(response) == [str(early.pk), str(late.pk), str(never.pk)]
        response = client.get(
            GRANTS_URL, data={"sort_by": "granted_at", "order": "desc"}, **auth_headers(owner)
        )
        # NULL en fin de liste même en décroissant.
        assert _ids(response) == [str(late.pk), str(early.pk), str(never.pk)]

    def test_sort_by_expires_at_nulls_always_last(self, client):
        owner = verified_user()
        athlete = AthleteProfileFactory(user=owner)
        now = timezone.now()
        soon = AccessGrantFactory(
            athlete=athlete, granted_by=owner, expires_at=now + timedelta(days=1)
        )
        later = AccessGrantFactory(
            athlete=athlete,
            granted_by=owner,
            grantee_coach=CoachProfileFactory(),
            expires_at=now + timedelta(days=30),
        )
        no_expiry = TeamAccessGrantFactory(athlete=athlete, granted_by=owner)  # NULL par défaut
        response = client.get(GRANTS_URL, data={"sort_by": "expires_at"}, **auth_headers(owner))
        assert response.status_code == 200
        assert _ids(response) == [str(soon.pk), str(later.pk), str(no_expiry.pk)]
        response = client.get(
            GRANTS_URL, data={"sort_by": "expires_at", "order": "desc"}, **auth_headers(owner)
        )
        # NULL en fin de liste même en décroissant.
        assert _ids(response) == [str(later.pk), str(soon.pk), str(no_expiry.pk)]

    def test_sort_by_created_at_desc(self, client):
        owner, (first, second, third) = _owner_with_grants()
        _backdate_grant(first, timedelta(days=3))
        _backdate_grant(second, timedelta(days=1))
        response = client.get(
            GRANTS_URL, data={"sort_by": "created_at", "order": "desc"}, **auth_headers(owner)
        )
        assert response.status_code == 200
        assert _ids(response) == [str(third.pk), str(second.pk), str(first.pk)]


class TestAccessGrantListSortingErrors:
    def test_sort_by_outside_whitelist_refused(self, client):
        owner = verified_user()
        athlete = AthleteProfileFactory(user=owner)
        AccessGrantFactory(athlete=athlete, granted_by=owner)
        # ``athlete_display_name`` est visible mais pas triable (dérivé du compte).
        response = client.get(
            GRANTS_URL, data={"sort_by": "athlete_display_name"}, **auth_headers(owner)
        )
        assert response.status_code == 400
        assert response.json()["error"]["code"] == "invalid_sort"

    def test_invalid_order_refused(self, client):
        owner = verified_user()
        athlete = AthleteProfileFactory(user=owner)
        AccessGrantFactory(athlete=athlete, granted_by=owner)
        response = client.get(
            GRANTS_URL, data={"sort_by": "status", "order": "up"}, **auth_headers(owner)
        )
        assert response.status_code == 400
        assert response.json()["error"]["code"] == "invalid_sort"
