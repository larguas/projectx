"""Sérialiseurs de la feature 14 (app ``privacy``).

- ``PrivacyAuditEventSerializer`` : élément de la liste du journal d'accès
  (actor imbriqué : id/email/first/last ; metadata rédigée — clés sensibles
  remplacées par « [redacted] ») ;
- ``ExportRequestSerializer`` / ``PrivacyExportAcceptedSerializer`` /
  ``PrivacyExportSerializer`` : création (202) + détail ;
- ``DeleteAccountSerializer`` : corps de ``DELETE /privacy/account/`` ;
- ``ConsentUpsertSerializer`` / ``PrivacyConsentsSerializer`` /
  ``ConsentUpsertResponseSerializer`` : consentements ;
- ``PrivacyExportAcceptedSerializer`` : réponse 202 de la création.
"""

from rest_framework import serializers

from apps.audit.models import AuditEvent
from apps.privacy import services
from apps.privacy.models import Consent, PrivacyExport


class PrivacyActorRefSerializer(serializers.Serializer):
    """Référence de l'acteur d'un événement d'audit (email inclus — spec)."""

    id = serializers.UUIDField(read_only=True)
    email = serializers.EmailField(read_only=True)
    first_name = serializers.CharField(read_only=True)
    last_name = serializers.CharField(read_only=True)


class PrivacyAuditEventSerializer(serializers.Serializer):
    """Événement du journal d'accès (lecture seule).

    ``metadata`` est rédigée à la sérialisation (``services.redact_metadata`` —
    les clés sensibles sont remplacées, jamais renvoyées).
    """

    id = serializers.UUIDField(read_only=True)
    actor = PrivacyActorRefSerializer(read_only=True)
    action = serializers.CharField(read_only=True)
    target_type = serializers.CharField(read_only=True)
    target_id = serializers.UUIDField(read_only=True, allow_null=True)
    athlete_id = serializers.UUIDField(read_only=True, allow_null=True)
    ip = serializers.CharField(read_only=True, allow_null=True)
    user_agent = serializers.CharField(read_only=True)
    metadata = serializers.DictField(read_only=True)
    created_at = serializers.DateTimeField(read_only=True)

    class Meta:
        ref_name = "PrivacyAuditEvent"

    def to_representation(self, instance):
        data = super().to_representation(instance)
        if isinstance(instance, AuditEvent):
            data["metadata"] = services.redact_metadata(instance.metadata)
        return data


class ExportRequestSerializer(serializers.Serializer):
    """Corps de ``POST /privacy/export/`` — vide ou ``{"include_audit": true}``."""

    include_audit = serializers.BooleanField(required=False, default=False)


class PrivacyExportAcceptedSerializer(serializers.Serializer):
    """Réponse de création (202) — identifiant + statut initial (pending)."""

    id = serializers.UUIDField(read_only=True)
    status = serializers.ChoiceField(choices=PrivacyExport.Status.choices, read_only=True)


class PrivacyExportSerializer(serializers.Serializer):
    """Détail d'un job d'export (``GET /privacy/export/{id}/``)."""

    id = serializers.UUIDField(read_only=True)
    status = serializers.ChoiceField(choices=PrivacyExport.Status.choices, read_only=True)
    include_audit = serializers.BooleanField(read_only=True)
    created_at = serializers.DateTimeField(read_only=True)
    started_at = serializers.DateTimeField(read_only=True, allow_null=True)
    finished_at = serializers.DateTimeField(read_only=True, allow_null=True)
    # ``error`` : null tant que l'export n'a pas échoué.
    error = serializers.CharField(read_only=True, allow_null=True)

    def to_representation(self, instance):
        data = super().to_representation(instance)
        data["error"] = instance.error or None
        return data


class DeleteAccountSerializer(serializers.Serializer):
    """Corps de ``DELETE /privacy/account/``."""

    password = serializers.CharField(write_only=True, style={"input_type": "password"})
    confirmation = serializers.CharField()


class ConsentUpsertSerializer(serializers.Serializer):
    """Corps de ``POST /privacy/consents/``."""

    document = serializers.ChoiceField(choices=Consent.Document.choices)
    version = serializers.CharField(max_length=20)


class RequiredConsentItemSerializer(serializers.Serializer):
    """Élément de ``required`` dans la réponse de consultation."""

    document = serializers.CharField(read_only=True)
    version = serializers.CharField(read_only=True)
    title = serializers.CharField(read_only=True)


class ConsentMineItemSerializer(serializers.Serializer):
    """Élément de ``mine`` : consentement existant de l'utilisateur."""

    document = serializers.CharField(read_only=True)
    version = serializers.CharField(read_only=True)
    accepted_at = serializers.DateTimeField(read_only=True)


class PrivacyConsentsSerializer(serializers.Serializer):
    """Réponse de ``GET /privacy/consents/`` (``required`` + ``mine``)."""

    required = RequiredConsentItemSerializer(many=True, read_only=True)
    mine = ConsentMineItemSerializer(many=True, read_only=True)


class ConsentUpsertResponseSerializer(serializers.Serializer):
    """Réponse de ``POST /privacy/consents/`` (200)."""

    document = serializers.CharField(read_only=True)
    version = serializers.CharField(read_only=True)
    accepted_at = serializers.DateTimeField(read_only=True)
