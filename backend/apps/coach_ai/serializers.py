"""Sérialiseurs de la feature 16 — contrat OpenAPI (client frontend généré).

Enveloppes typées (statut, travail, conversation, message, proposition) ; les
charges dynamiques (``payload`` de proposition, ``result`` de travail,
``meta`` de message) sont des JSON bornés par les validateurs backend.
"""

from rest_framework import serializers

LANG_CHOICES = (("fr", "Français"), ("en", "Anglais"))


class CoachAiIntakeSerializer(serializers.Serializer):
    """Questionnaire d'objectifs (tâche ``plan``)."""

    goal = serializers.CharField(max_length=500)
    experience = serializers.ChoiceField(choices=("beginner", "intermediate", "advanced"))
    days_per_week = serializers.IntegerField(min_value=1, max_value=7)
    session_minutes = serializers.IntegerField(min_value=15, max_value=240)
    limits = serializers.CharField(max_length=500, required=False, allow_blank=True)
    notes = serializers.CharField(max_length=500, required=False, allow_blank=True)


class CoachAiConsentRequestSerializer(serializers.Serializer):
    version = serializers.CharField(max_length=32)


class CoachAiConversationCreateSerializer(serializers.Serializer):
    athlete = serializers.UUIDField()


class CoachAiAskRequestSerializer(serializers.Serializer):
    athlete = serializers.UUIDField()
    conversation_id = serializers.UUIDField(required=False, allow_null=True)
    text = serializers.CharField(max_length=8000)
    lang = serializers.ChoiceField(choices=LANG_CHOICES, default="fr")


class CoachAiDebriefRequestSerializer(serializers.Serializer):
    athlete = serializers.UUIDField()
    session_id = serializers.UUIDField(required=False, allow_null=True)
    lang = serializers.ChoiceField(choices=LANG_CHOICES, default="fr")


class CoachAiRefineSerializer(serializers.Serializer):
    proposal_id = serializers.UUIDField()
    text = serializers.CharField(max_length=8000)


class CoachAiPlanRequestSerializer(serializers.Serializer):
    athlete = serializers.UUIDField()
    conversation_id = serializers.UUIDField(required=False, allow_null=True)
    intake = CoachAiIntakeSerializer(required=False)
    refine = CoachAiRefineSerializer(required=False)
    lang = serializers.ChoiceField(choices=LANG_CHOICES, default="fr")

    def validate(self, attrs):
        if bool(attrs.get("intake")) == bool(attrs.get("refine")):
            raise serializers.ValidationError(
                {"detail": "Exactly one of intake or refine is required."}
            )
        return attrs


class CoachAiReviewRequestSerializer(serializers.Serializer):
    athlete = serializers.UUIDField()
    note = serializers.CharField(max_length=8000, required=False, allow_blank=True)
    lang = serializers.ChoiceField(choices=LANG_CHOICES, default="fr")


class CoachAiJobSerializer(serializers.Serializer):
    id = serializers.UUIDField()
    kind = serializers.CharField()
    state = serializers.CharField()
    result = serializers.JSONField(allow_null=True)
    error = serializers.JSONField(allow_null=True)
    created_at = serializers.DateTimeField()
    started_at = serializers.DateTimeField(allow_null=True)
    finished_at = serializers.DateTimeField(allow_null=True)


class CoachAiStatusSerializer(serializers.Serializer):
    configured = serializers.BooleanField()
    fixture = serializers.BooleanField()
    disclosure_version = serializers.CharField()
    consent_required = serializers.BooleanField()
    job = serializers.DictField(allow_null=True)
    pending_proposal = serializers.DictField(allow_null=True)
    cap = serializers.DictField()
    last_outcome = serializers.DictField(allow_null=True)
    max_message_len = serializers.IntegerField()
    kinds = serializers.ListField(child=serializers.CharField())


class CoachAiDisclosureSerializer(serializers.Serializer):
    version = serializers.CharField()
    provider = serializers.DictField()
    categories = serializers.ListField(child=serializers.DictField())


class CoachAiMessageSerializer(serializers.Serializer):
    id = serializers.UUIDField()
    role = serializers.CharField()
    kind = serializers.CharField(allow_blank=True)
    content = serializers.CharField()
    meta = serializers.DictField()
    sources = serializers.ListField(child=serializers.CharField())
    created_at = serializers.DateTimeField()


class CoachAiConversationSerializer(serializers.Serializer):
    id = serializers.UUIDField()
    title = serializers.CharField(allow_blank=True)
    athlete = serializers.UUIDField()
    created_at = serializers.DateTimeField()
    updated_at = serializers.DateTimeField()


class CoachAiConversationDetailSerializer(CoachAiConversationSerializer):
    messages = CoachAiMessageSerializer(many=True)


class CoachAiProposalSerializer(serializers.Serializer):
    id = serializers.UUIDField()
    kind = serializers.CharField()
    status = serializers.CharField()
    payload = serializers.DictField()
    applied_at = serializers.DateTimeField(allow_null=True)
    undone_at = serializers.DateTimeField(allow_null=True)
    expires_at = serializers.DateTimeField(allow_null=True)
    created_at = serializers.DateTimeField()


class CoachAiEnqueuedSerializer(serializers.Serializer):
    """Réponse 202 d'une mise en file (ask/debrief/plan/review)."""

    job = CoachAiJobSerializer()
    conversation_id = serializers.UUIDField()
