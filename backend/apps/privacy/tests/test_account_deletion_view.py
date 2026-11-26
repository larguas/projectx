"""Tests de ``DELETE /api/v1/privacy/account/`` — suppression/anonymisation.

Contrôles : confirmation exacte (champ requis, constante du service), mot de
passe réel, suppression atomique (grants révoqués, profils anonymisés,
consentements/notifications supprimés, audit ``account.deleted`` créé) et
blocage du login ensuite (is_active=False). Intégrité : séances et lignes
d'audit inchangées (hors l'event ``account.deleted``).
"""

import re

from django.utils import timezone

from apps.accounts.tests.factories import UserFactory
from apps.accounts.tests.helpers import auth_headers
from apps.athletes.tests.factories import AthleteProfileFactory
from apps.audit.models import AuditEvent
from apps.coaches.tests.factories import CoachProfileFactory
from apps.notifications.models import Notification
from apps.privacy.models import Consent
from apps.privacy.services import ACCOUNT_DELETION_CONFIRMATION, delete_account
from apps.privacy.tests.factories import ConsentFactory
from apps.sessions.tests.factories import SessionFactory
from apps.teams.models import AccessGrant
from apps.teams.tests.factories import AccessGrantFactory


def _payload(user, **overrides):
    payload = {
        "password": "S3cure-Passw0rd!-EMG",  # DEFAULT_TEST_PASSWORD
        "confirmation": ACCOUNT_DELETION_CONFIRMATION,
    }
    payload.update(overrides)
    return payload


class TestDeletePreconditions:
    def test_anonymous_refused(self, client):
        response = client.delete(
            "/api/v1/privacy/account/",
            data='{"password": "x", "confirmation": "SUPPRIMER"}',
            content_type="application/json",
        )
        assert response.status_code == 401

    def test_wrong_password_400_invalid_password(self, client):
        user = UserFactory()
        response = client.delete(
            "/api/v1/privacy/account/",
            data=__import__("json").dumps(_payload(user, password="wrong-password-123")),
            content_type="application/json",
            **auth_headers(user),
        )
        assert response.status_code == 400
        assert response.json()["error"]["code"] == "invalid_password"

    def test_wrong_confirmation_400_invalid_confirmation(self, client):
        user = UserFactory()
        response = client.delete(
            "/api/v1/privacy/account/",
            data=__import__("json").dumps(_payload(user, confirmation="supprimer")),
            content_type="application/json",
            **auth_headers(user),
        )
        assert response.status_code == 400
        assert response.json()["error"]["code"] == "invalid_confirmation"

    def test_atomic_failure_keeps_account_intact(self, client):
        """Si l'audit / toute étape métier échoue plus tard, tout est annulé."""
        user = UserFactory()
        athlete = AthleteProfileFactory(user=user)
        initial_email = user.email

        # Simule une erreur au second appel (idempotente : l'event d'audit
        # est enregistré ici — ce test vérifie que la suppression échoue).
        def boom(*args, **kwargs):
            raise RuntimeError("test: échec post-anonymisation")

        # record_event est importé locallement dans delete_account : patcher
        # audit.services plutôt que privacy.services.
        from apps.audit import services as audit_services

        real = audit_services.record_event
        audit_services.record_event = boom
        try:
            from apps.privacy.services import delete_account as _delete

            try:
                _delete(
                    user,
                    password=_payload(user)["password"],
                    confirmation=ACCOUNT_DELETION_CONFIRMATION,
                    request=None,
                )
            except RuntimeError:
                pass
        finally:
            audit_services.record_event = real

        user.refresh_from_db()
        # L'échec au moment de la suppression (transaction) annule TOUT :
        assert user.is_active is True
        assert user.email == initial_email
        athlete.refresh_from_db()
        assert athlete.sex != "" or athlete.sport != "" or athlete.notes != ""


class TestDeleteAccountSuccess:
    def test_204_and_effects(self, client):
        user = UserFactory()
        athlete = AthleteProfileFactory(
            user=user, sport="Rugby", notes="note privé", sex="male", height_cm=182, weight_kg=90
        )
        coach = CoachProfileFactory(user=user, organization_name="Club X")
        session = SessionFactory(athlete=athlete)
        Notification.objects.create(user=user, type=Notification.Type.GRANT, title="t", message="m")
        ConsentFactory(user=user, document=Consent.Document.TERMS)
        # Grants : (a) user est granté_by ; (b) user est coach bénéficiaire.
        other_user = UserFactory()
        grant_by_user = AccessGrantFactory(
            athlete=AthleteProfileFactory(user=other_user),
            granted_by=user,
            status=AccessGrant.Status.ACTIVE,
        )
        grant_to_coach = AccessGrantFactory(
            athlete=AthleteProfileFactory(user=UserFactory()),
            grantee_type=AccessGrant.GranteeType.COACH,
            grantee_coach=coach,
            status=AccessGrant.Status.ACTIVE,
            granted_by=UserFactory(),
        )
        # Grant terminal (déjà révoqué) : reste inchangé.
        terminal_grant = AccessGrantFactory(
            athlete=AthleteProfileFactory(user=UserFactory()),
            granted_by=user,
            status=AccessGrant.Status.REVOKED,
            revoked_at=timezone.now(),
        )
        stats = {
            "sessions": session.__class__.objects.filter(pk=session.pk).count(),
            "notifications": Notification.objects.filter(user=user).count(),
            "consents": Consent.objects.filter(user=user).count(),
            "audit": AuditEvent.objects.count(),
            "date_joined": user.date_joined,
            "email": user.email,
        }

        response = client.delete(
            "/api/v1/privacy/account/",
            data=__import__("json").dumps(_payload(user)),
            content_type="application/json",
            **auth_headers(user),
        )
        assert response.status_code == 204

        user.refresh_from_db()
        # Désactivation + anonymisation.
        assert user.is_active is False
        assert user.email_verified_at is None
        assert user.email != stats["email"]
        assert re.fullmatch(r"deleted-[0-9a-f-]{36}@deleted\.invalid", user.email)
        assert user.first_name == ""
        assert user.last_name == ""
        assert user.locale == "fr"
        assert user.timezone == "UTC"
        assert user.date_joined == stats["date_joined"]
        assert not user.check_password("S3cure-Passw0rd!-EMG")

        # Profils anonymisés.
        athlete.refresh_from_db()
        assert athlete.sex == ""
        assert athlete.height_cm is None
        assert athlete.weight_kg is None
        assert athlete.sport == ""
        assert athlete.notes == ""
        # date_of_birth EST conservée (écart documenté).
        assert athlete.date_of_birth is not None

        coach.refresh_from_db()
        assert coach.organization_name == ""

        # Grants : non terminaux révoqués, terminal inchangé.
        grant_by_user.refresh_from_db()
        assert grant_by_user.status == AccessGrant.Status.REVOKED
        assert grant_by_user.revoked_at is not None
        grant_to_coach.refresh_from_db()
        assert grant_to_coach.status == AccessGrant.Status.REVOKED
        terminal_grant.refresh_from_db()
        assert terminal_grant.status == AccessGrant.Status.REVOKED

        # Consentements/notifications supprimés.
        assert Consent.objects.filter(user=user).count() == 0
        assert Notification.objects.filter(user=user).count() == 0

        # Séance INTACTE — compter les lignes.
        assert session.__class__.objects.filter(pk=session.pk).count() == 1

        # Audit : event account.deleted créé (acteur anonymisé).
        assert AuditEvent.objects.count() == stats["audit"] + 1
        event = AuditEvent.objects.filter(action="account.deleted").latest("created_at")
        assert event.actor_id == user.pk
        assert event.metadata == {"confirmation": "ok"}

    def test_login_blocked_after_deletion(self, client):
        user = UserFactory()
        response = client.delete(
            "/api/v1/privacy/account/",
            data=__import__("json").dumps(_payload(user)),
            content_type="application/json",
            **auth_headers(user),
        )
        assert response.status_code == 204
        login = client.post(
            "/api/v1/auth/login/",
            {"email": user.email, "password": "S3cure-Passw0rd!-EMG"},
            format="json",
        )
        # Le compte étant inactif + email anonymisé, la connexion échoue.
        assert login.status_code == 401


class TestAccountDeletionConstants:
    def test_confirmation_constant_is_not_empty_string(self):
        from apps.privacy.services import ACCOUNT_DELETION_CONFIRMATION

        assert ACCOUNT_DELETION_CONFIRMATION == "SUPPRIMER"

    def test_direct_service_call_matches_view(self):
        """Le service est appelé avec les mêmes arguments que la vue."""
        user = UserFactory()
        result = delete_account(
            user, password="S3cure-Passw0rd!-EMG", confirmation=ACCOUNT_DELETION_CONFIRMATION
        )
        assert result.is_active is False
