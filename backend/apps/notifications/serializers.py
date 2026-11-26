"""Sérialiseurs de la feature 10 (app ``notifications``)."""

from rest_framework import serializers

from apps.notifications.models import Notification


class NotificationSerializer(serializers.ModelSerializer):
    """Notification (lecture seule — la création passe par ``services.notify_*``)."""

    class Meta:
        model = Notification
        fields = (
            "id",
            "type",
            "title",
            "message",
            "object_type",
            "object_id",
            "read_at",
            "created_at",
        )
        read_only_fields = fields


class UnreadCountSerializer(serializers.Serializer):
    """Compteur de notifications non lues."""

    count = serializers.IntegerField()


class MarkAllReadSerializer(serializers.Serializer):
    """Réponse de ``POST /mark-all-read/``."""

    marked = serializers.IntegerField()


class MarkReadSerializer(serializers.ModelSerializer):
    """Réponse de ``POST /{id}/read/`` — la notification mise à jour."""

    class Meta:
        model = Notification
        fields = (
            "id",
            "type",
            "title",
            "message",
            "object_type",
            "object_id",
            "read_at",
            "created_at",
        )
        read_only_fields = fields


class NotificationCreatePayloadSerializer(serializers.Serializer):
    """Corps optionnel de ``POST /{id}/read/`` : aucun (idempotent)."""

    pass
