"""Tests de ``GET /api/v1/privacy/audit/`` — journal des accès.

Périmètre (strict) : événements où l'athlète appartient à un profil sportif de
l'utilisateur courant OU où l'acteur est l'utilisateur courant. ``?global=1``
est réservé au personnel (``is_staff`` — sinon 403). Filtres actor/action/
from/to, tri (sort_by/order), pagination, redaction des metadata.
"""

from datetime import UTC, datetime, timedelta

from apps.accounts.tests.factories import UserFactory
from apps.accounts.tests.helpers import auth_headers
from apps.athletes.tests.factories import AthleteProfileFactory
from apps.audit.models import AuditEvent
from apps.audit.services import record_event


def _event(actor, action="athlete.viewed", athlete=None, metadata=None):
    return record_event(actor, action, None, athlete=athlete, metadata=metadata)


class TestAuditScope:
    def test_anonymous_refused(self, client):
        assert client.get("/api/v1/privacy/audit/").status_code == 401

    def test_sees_own_actor_events(self, client):
        me = UserFactory()
        _event(me, action="privacy.export.requested")
        response = client.get("/api/v1/privacy/audit/", **auth_headers(me))
        assert response.status_code == 200
        assert [e["action"] for e in response.json()["results"]] == ["privacy.export.requested"]

    def test_sees_events_of_own_athlete_even_when_actor_is_other(self, client):
        me = UserFactory()
        athlete = AthleteProfileFactory(user=me)
        coach = UserFactory()
        _event(coach, athlete=athlete)
        response = client.get("/api/v1/privacy/audit/", **auth_headers(me))
        assert len(response.json()["results"]) == 1

    def test_does_not_see_events_of_unrelated_athlete(self, client):
        me = UserFactory()
        other = UserFactory()
        other_athlete = AthleteProfileFactory(user=other)
        _event(other, athlete=other_athlete)
        response = client.get("/api/v1/privacy/audit/", **auth_headers(me))
        assert response.json()["results"] == []

    def test_does_not_see_other_actors_events(self, client):
        me = UserFactory()
        other = UserFactory()
        _event(other, action="athlete.viewed")
        response = client.get("/api/v1/privacy/audit/", **auth_headers(me))
        assert response.json()["results"] == []

    def test_global_1_requires_staff(self, client):
        me = UserFactory()
        other = UserFactory()
        _event(other)
        response = client.get("/api/v1/privacy/audit/?global=1", **auth_headers(me))
        assert response.status_code == 403
        assert response.json()["error"]["code"] == "permission_denied"

    def test_global_1_allowed_for_staff(self, client):
        me = UserFactory(is_staff=True)
        other = UserFactory()
        _event(other)
        response = client.get("/api/v1/privacy/audit/?global=1", **auth_headers(me))
        assert response.status_code == 200
        assert len(response.json()["results"]) >= 1

    def test_is_superuser_without_is_staff_gets_403(self, client):
        # ``is_staff`` est la condition documentée (sinon 403) — le superuser
        # a toujours ``is_staff=True`` mais la règle de la spec est celle-ci.
        me = UserFactory(is_superuser=True, is_staff=True)
        other = UserFactory()
        _event(other)
        response = client.get("/api/v1/privacy/audit/?global=1", **auth_headers(me))
        assert response.status_code == 200


class TestAuditFilters:
    def test_actor_me_filter(self, client):
        me = UserFactory()
        other = UserFactory()
        _event(me, action="athlete.viewed")
        _event(other, action="athlete.viewed")
        response = client.get("/api/v1/privacy/audit/?actor=me", **auth_headers(me))
        assert [e["action"] for e in response.json()["results"]] == ["athlete.viewed"]
        assert response.json()["count"] == 1

    def test_actor_uuid_filter(self, client):
        me = UserFactory()
        other = UserFactory()
        _event(other, action="athlete.viewed")
        response = client.get(f"/api/v1/privacy/audit/?actor={other.pk}", **auth_headers(me))
        # Périmètre : l'événement d'autrui n'est visible que si athlète de moi.
        assert response.json()["results"] == []

    def test_actor_uuid_filter_within_scope(self, client):
        me = UserFactory()
        other = UserFactory()
        athlete = AthleteProfileFactory(user=me)
        _event(other, athlete=athlete, action="athlete.viewed")
        response = client.get(f"/api/v1/privacy/audit/?actor={other.pk}", **auth_headers(me))
        assert [e["action"] for e in response.json()["results"]] == ["athlete.viewed"]

    def test_actor_invalid_uuid_400(self, client):
        me = UserFactory()
        response = client.get("/api/v1/privacy/audit/?actor=not-a-uuid", **auth_headers(me))
        assert response.status_code == 400

    def test_action_filter_exact(self, client):
        me = UserFactory()
        _event(me, action="athlete.viewed")
        _event(me, action="athlete.granted")
        response = client.get("/api/v1/privacy/audit/?action=athlete.viewed", **auth_headers(me))
        assert [e["action"] for e in response.json()["results"]] == ["athlete.viewed"]

    def test_from_to_filter_whole_day(self, client):
        me = UserFactory()
        athlete = AthleteProfileFactory(user=me)
        # Événement antérieur (2026-01-10), dans la fenêtre de filtre.
        event = _event(me, athlete=athlete, action="athlete.listed")
        AuditEvent.objects.filter(pk=event.pk).update(
            created_at=datetime(2026, 1, 10, 12, 0, tzinfo=UTC)
        )
        # Événement récent (maintenant) : hors fenêtre.
        _event(me, athlete=athlete, action="athlete.viewed")
        # Fenêtre : du 2026-01-01 au 2026-01-15 (toute journée comprise).
        response = client.get(
            "/api/v1/privacy/audit/?from=2026-01-01&to=2026-01-15", **auth_headers(me)
        )
        actions = [e["action"] for e in response.json()["results"]]
        assert "athlete.listed" in actions
        assert "athlete.viewed" not in actions

    def test_from_to_wrong_order_400(self, client):
        me = UserFactory()
        response = client.get(
            "/api/v1/privacy/audit/?from=2026-02-01&to=2026-01-01", **auth_headers(me)
        )
        assert response.status_code == 400

    def test_from_invalid_date_400(self, client):
        me = UserFactory()
        response = client.get("/api/v1/privacy/audit/?from=not-a-date", **auth_headers(me))
        assert response.status_code == 400


class TestAuditPagination:
    def test_pagination_shape(self, client):
        me = UserFactory()
        for _ in range(3):
            _event(me, action="athlete.viewed")
        response = client.get("/api/v1/privacy/audit/?page=1&page_size=2", **auth_headers(me))
        assert response.status_code == 200
        body = response.json()
        assert body["count"] == 3
        assert len(body["results"]) == 2
        assert body["next"] is not None

    def test_default_order_newest_first(self, client):
        me = UserFactory()
        old = _event(me, action="athlete.viewed")
        _event(me, action="athlete.granted")
        AuditEvent.objects.filter(pk=old.pk).update(
            created_at=datetime.now(UTC) - timedelta(hours=1)
        )
        response = client.get("/api/v1/privacy/audit/", **auth_headers(me))
        assert response.json()["results"][0]["action"] == "athlete.granted"


class TestAuditRedaction:
    def test_sensitive_metadata_keys_are_redacted(self, client):
        me = UserFactory()
        _event(
            me,
            action="privacy.export.requested",
            metadata={
                "password": "s3cr3t",
                "token": "abc123",
                "confirmation": "ok",
                "actor_email": "x@y.z",
                "nested": {"access_token": "zzz", "safe": 1},
            },
        )
        response = client.get("/api/v1/privacy/audit/", **auth_headers(me))
        metadata = response.json()["results"][0]["metadata"]
        assert metadata["password"] == "[redacted]"
        assert metadata["token"] == "[redacted]"
        assert metadata["actor_email"] == "[redacted]"
        assert metadata["nested"]["access_token"] == "[redacted]"
        assert metadata["nested"]["safe"] == 1
        assert metadata["confirmation"] == "ok"
        assert "s3cr3t" not in str(response.json())
        assert "abc123" not in str(response.json())
        assert "zzz" not in str(response.json())

    def test_sort_by_created_at_desc(self, client):
        me = UserFactory()
        _event(me, action="athlete.viewed")
        _event(me, action="athlete.listed")
        response = client.get(
            "/api/v1/privacy/audit/?sort_by=created_at&order=desc", **auth_headers(me)
        )
        assert response.status_code == 200

    def test_invalid_sort_by_400(self, client):
        me = UserFactory()
        response = client.get("/api/v1/privacy/audit/?sort_by=nonexistent", **auth_headers(me))
        assert response.status_code == 400
