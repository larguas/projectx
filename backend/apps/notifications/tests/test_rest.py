"""Tests REST de ``/api/v1/notifications/`` (feature 10)."""

import json

from apps.accounts.tests.factories import UserFactory
from apps.accounts.tests.helpers import auth_headers
from apps.notifications.models import Notification


def _notification(user, **kwargs):
    return Notification.objects.create(
        user=user,
        type=kwargs.pop("type", Notification.Type.GRANT),
        title=kwargs.pop("title", "Notification de test"),
        message=kwargs.pop("message", ""),
        object_type=kwargs.pop("object_type", "grant"),
        object_id=kwargs.pop("object_id", None),
        **kwargs,
    )


class TestNotificationList:
    def test_anonymous_refused(self, client):
        assert client.get("/api/v1/notifications/").status_code == 401

    def test_lists_only_own_notifications(self, client):
        me = UserFactory()
        other = UserFactory()
        _notification(me, title="Ma notification")
        _notification(other, title="Notification d'un autre")

        response = client.get("/api/v1/notifications/", **auth_headers(me))
        assert response.status_code == 200
        titles = [item["title"] for item in response.json()["results"]]
        assert "Ma notification" in titles
        assert "Notification d'un autre" not in titles

    def test_pagination_shape(self, client):
        me = UserFactory()
        for _ in range(3):
            _notification(me)
        response = client.get("/api/v1/notifications/?page=1&page_size=2", **auth_headers(me))
        assert response.status_code == 200
        body = response.json()
        assert body["count"] == 3
        assert len(body["results"]) == 2
        assert body["next"] is not None


class TestUnreadCount:
    def test_counts_only_unread_own(self, client):
        me = UserFactory()
        other = UserFactory()
        _notification(me)
        read = _notification(me)
        _notification(other)
        from django.utils import timezone

        read.read_at = timezone.now()
        read.save(update_fields=("read_at", "updated_at"))

        response = client.get("/api/v1/notifications/unread-count/", **auth_headers(me))
        assert response.status_code == 200
        assert response.json()["count"] == 1

    def test_anonymous_refused(self, client):
        assert client.get("/api/v1/notifications/unread-count/").status_code == 401


class TestMarkRead:
    def test_marks_read_and_is_idempotent(self, client):
        me = UserFactory()
        notification = _notification(me)

        response = client.post(
            f"/api/v1/notifications/{notification.pk}/read/",
            **auth_headers(me),
            data=json.dumps({}),
            content_type="application/json",
        )
        assert response.status_code == 200
        notification.refresh_from_db()
        assert notification.read_at is not None

        again = client.post(
            f"/api/v1/notifications/{notification.pk}/read/",
            **auth_headers(me),
            data=json.dumps({}),
            content_type="application/json",
        )
        assert again.status_code == 200
        assert again.json()["read_at"] == response.json()["read_at"]

    def test_other_users_notification_is_not_revealed(self, client):
        me = UserFactory()
        other = UserFactory()
        notification = _notification(other)

        response = client.post(
            f"/api/v1/notifications/{notification.pk}/read/",
            **auth_headers(me),
            data=json.dumps({}),
            content_type="application/json",
        )
        assert response.status_code == 404
        notification.refresh_from_db()
        assert notification.read_at is None


class TestMarkAllRead:
    def test_marks_all_unread(self, client):
        me = UserFactory()
        _notification(me)
        _notification(me)
        _notification(UserFactory())

        response = client.post(
            "/api/v1/notifications/mark-all-read/",
            **auth_headers(me),
            data=json.dumps({}),
            content_type="application/json",
        )
        assert response.status_code == 200
        assert response.json()["marked"] == 2
        assert Notification.objects.filter(user=me, read_at__isnull=True).count() == 0
