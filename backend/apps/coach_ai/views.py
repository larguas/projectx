"""Vues de la feature 16 — Coach IA (préfixe ``/api/v1/coach-ai/``).

Derrière ``AI_COACH_ENABLED`` : désactivé, TOUTES les routes renvoient 404
(la fonctionnalité est absente, pas désactivée — motif feature 12). Les mises
en file sont throttées (scope ``ai_chat``) ; les erreurs métier passent par
``core.exceptions.error_response`` (format d'erreur unique).

Ordre des contrôles côté service : configuration → consentement → sportif
lisible → travail actif unique → quotas → bornes → pré-vérifications kind.
"""

from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import permissions, status
from rest_framework.exceptions import NotFound
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.coach_ai import serializers, services
from apps.coach_ai.errors import CoachAiError
from apps.coach_ai.models import AiJob
from core.exceptions import error_response


def _coach_ai_enabled() -> bool:
    from django.conf import settings

    return bool(getattr(settings, "AI_COACH_ENABLED", False))


def _service_error(exc: CoachAiError) -> Response:
    return error_response(exc.status, code=exc.code, message=exc.message, details=exc.details)


class _CoachAiBaseView(APIView):
    """Socle : authentification + drapeau ``AI_COACH_ENABLED`` (404 sinon)."""

    permission_classes = [permissions.IsAuthenticated]
    http_method_names = ["get", "post", "delete"]

    def _guard(self):
        if not _coach_ai_enabled():
            raise NotFound("Ressource introuvable.")


class CoachAiStatusView(_CoachAiBaseView):
    """Statut Coach IA (``GET status/``)."""

    @extend_schema(
        operation_id="coach_ai_status",
        responses={status.HTTP_200_OK: serializers.CoachAiStatusSerializer},
    )
    def get(self, request):
        self._guard()
        return Response(services.get_status(request.user))


class CoachAiDisclosureView(_CoachAiBaseView):
    """Divulgation des données envoyées au LLM (``GET disclosure/``)."""

    @extend_schema(
        operation_id="coach_ai_disclosure",
        responses={status.HTTP_200_OK: serializers.CoachAiDisclosureSerializer},
    )
    def get(self, request):
        self._guard()
        return Response(services.get_disclosure())


class CoachAiConsentView(_CoachAiBaseView):
    """Enregistrement du consentement versionné (``POST consent/``)."""

    @extend_schema(
        operation_id="coach_ai_consent",
        request=serializers.CoachAiConsentRequestSerializer,
        responses={status.HTTP_201_CREATED: None},
    )
    def post(self, request):
        self._guard()
        payload = serializers.CoachAiConsentRequestSerializer(data=request.data)
        payload.is_valid(raise_exception=True)
        try:
            services.record_consent(request.user, payload.validated_data["version"])
        except CoachAiError as exc:
            return _service_error(exc)
        return Response(status=status.HTTP_201_CREATED)


class CoachAiConversationListView(_CoachAiBaseView):
    """Liste des conversations (filtre ``?athlete=``) + création vide."""

    @extend_schema(
        operation_id="coach_ai_conversation_list",
        parameters=[
            OpenApiParameter(
                "athlete",
                OpenApiTypes.UUID,
                description="Filtre : conversations d'un sportif donné (sinon : toutes les "
                "conversations de l'utilisateur).",
                required=False,
            ),
        ],
        responses={status.HTTP_200_OK: serializers.CoachAiConversationSerializer(many=True)},
    )
    def get(self, request):
        self._guard()
        athlete_id = request.query_params.get("athlete")
        conversations = services.list_conversations(request.user, athlete_id=athlete_id)
        return Response(serializers.CoachAiConversationSerializer(conversations, many=True).data)

    @extend_schema(
        operation_id="coach_ai_conversation_create",
        request=serializers.CoachAiConversationCreateSerializer,
        responses={status.HTTP_201_CREATED: serializers.CoachAiConversationSerializer},
    )
    def post(self, request):
        self._guard()
        payload = serializers.CoachAiConversationCreateSerializer(data=request.data)
        payload.is_valid(raise_exception=True)
        from apps.athletes.models import AthleteProfile
        from core import access, scopes

        athlete = AthleteProfile.objects.filter(pk=payload.validated_data["athlete"]).first()
        if athlete is None or not access.can_access_athlete(
            request.user, athlete, scopes.ANALYTICS_READ.name
        ):
            raise NotFound("Ressource introuvable.")
        conversation = services.create_conversation(request.user, athlete)
        return Response(
            serializers.CoachAiConversationSerializer(conversation).data,
            status=status.HTTP_201_CREATED,
        )


class CoachAiConversationDetailView(_CoachAiBaseView):
    """Détail d'une conversation (messages ascendants bornés) + suppression."""

    #: Garde-fou d'affichage : au plus 200 messages par lecture.
    MAX_MESSAGES = 200

    @extend_schema(
        operation_id="coach_ai_conversation_detail",
        responses={status.HTTP_200_OK: serializers.CoachAiConversationDetailSerializer},
    )
    def get(self, request, pk):
        self._guard()
        try:
            conversation = services.get_conversation(request.user, pk)
        except CoachAiError as exc:
            return _service_error(exc)
        messages = conversation.messages.order_by("created_at")[: self.MAX_MESSAGES]
        data = serializers.CoachAiConversationSerializer(conversation).data
        data["messages"] = serializers.CoachAiMessageSerializer(messages, many=True).data
        return Response(data)

    @extend_schema(
        operation_id="coach_ai_conversation_delete",
        responses={status.HTTP_204_NO_CONTENT: None},
    )
    def delete(self, request, pk):
        self._guard()
        try:
            services.delete_conversation(request.user, pk, request=request)
        except CoachAiError as exc:
            return _service_error(exc)
        return Response(status=status.HTTP_204_NO_CONTENT)


class CoachAiJobDetailView(_CoachAiBaseView):
    """Polling d'un travail (``GET jobs/{id}/``)."""

    @extend_schema(
        operation_id="coach_ai_job_detail",
        responses={status.HTTP_200_OK: serializers.CoachAiJobSerializer},
    )
    def get(self, request, pk):
        self._guard()
        job = AiJob.objects.filter(pk=pk, user=request.user).first()
        if job is None:
            raise NotFound("Ressource introuvable.")
        return Response(serializers.CoachAiJobSerializer(job).data)


class _CoachAiEnqueueView(_CoachAiBaseView):
    """Socle des mises en file : throttle ``ai_chat`` + réponse 202 unique."""

    throttle_scope = "ai_chat"

    def _enqueue(self, request, kind, validated: dict, **extra):
        kwargs = {
            "user": request.user,
            "athlete_pk": validated["athlete"],
            "kind": kind,
            "lang": validated.get("lang", "fr"),
        }
        if validated.get("conversation_id"):
            kwargs["conversation_id"] = validated["conversation_id"]
        kwargs.update(extra)
        try:
            job, conversation = services.enqueue(**kwargs)
        except CoachAiError as exc:
            return _service_error(exc)
        return Response(
            {
                "job": serializers.CoachAiJobSerializer(job).data,
                "conversation_id": str(conversation.pk),
            },
            status=status.HTTP_202_ACCEPTED,
        )


class CoachAiAskView(_CoachAiEnqueueView):
    """Question libre (``POST ask/``) — refus médical avant LLM."""

    @extend_schema(
        operation_id="coach_ai_ask",
        request=serializers.CoachAiAskRequestSerializer,
        responses={status.HTTP_202_ACCEPTED: serializers.CoachAiEnqueuedSerializer},
    )
    def post(self, request):
        self._guard()
        payload = serializers.CoachAiAskRequestSerializer(data=request.data)
        payload.is_valid(raise_exception=True)
        return self._enqueue(
            request, "ask", payload.validated_data, text=payload.validated_data["text"]
        )


class CoachAiDebriefView(_CoachAiEnqueueView):
    """Débrief de séance (``POST debrief/``)."""

    @extend_schema(
        operation_id="coach_ai_debrief",
        request=serializers.CoachAiDebriefRequestSerializer,
        responses={status.HTTP_202_ACCEPTED: serializers.CoachAiEnqueuedSerializer},
    )
    def post(self, request):
        self._guard()
        payload = serializers.CoachAiDebriefRequestSerializer(data=request.data)
        payload.is_valid(raise_exception=True)
        validated = payload.validated_data
        return self._enqueue(
            request,
            "debrief",
            validated,
            session_id=(str(validated["session_id"]) if validated.get("session_id") else None),
        )


class CoachAiPlanView(_CoachAiEnqueueView):
    """Programme (``POST plan/``) : intake OU refine d'une proposition."""

    @extend_schema(
        operation_id="coach_ai_plan",
        request=serializers.CoachAiPlanRequestSerializer,
        responses={status.HTTP_202_ACCEPTED: serializers.CoachAiEnqueuedSerializer},
    )
    def post(self, request):
        self._guard()
        payload = serializers.CoachAiPlanRequestSerializer(data=request.data)
        payload.is_valid(raise_exception=True)
        validated = payload.validated_data
        intake = dict(validated["intake"]) if validated.get("intake") else None
        refine_proposal_id = None
        text = None
        if validated.get("refine"):
            refine_proposal_id = str(validated["refine"]["proposal_id"])
            text = validated["refine"]["text"]
        return self._enqueue(
            request,
            "plan",
            validated,
            intake=intake,
            refine_proposal_id=refine_proposal_id,
            text=text,
        )


class CoachAiReviewView(_CoachAiEnqueueView):
    """Revue de plan (``POST review/``) — note libre optionnelle."""

    @extend_schema(
        operation_id="coach_ai_review",
        request=serializers.CoachAiReviewRequestSerializer,
        responses={status.HTTP_202_ACCEPTED: serializers.CoachAiEnqueuedSerializer},
    )
    def post(self, request):
        self._guard()
        payload = serializers.CoachAiReviewRequestSerializer(data=request.data)
        payload.is_valid(raise_exception=True)
        return self._enqueue(
            request,
            "review",
            payload.validated_data,
            note=payload.validated_data.get("note") or None,
        )


class CoachAiProposalDetailView(_CoachAiBaseView):
    """Détail d'une proposition (péremètre paresseux inclus)."""

    @extend_schema(
        operation_id="coach_ai_proposal_detail",
        responses={status.HTTP_200_OK: serializers.CoachAiProposalSerializer},
    )
    def get(self, request, pk):
        self._guard()
        try:
            proposal = services.get_proposal(request.user, pk)
        except CoachAiError as exc:
            return _service_error(exc)
        return Response(serializers.CoachAiProposalSerializer(proposal).data)


class CoachAiProposalApplyView(_CoachAiBaseView):
    """Application d'une proposition (propriétaire du profil uniquement)."""

    @extend_schema(
        operation_id="coach_ai_proposal_apply",
        request=None,
        responses={status.HTTP_200_OK: serializers.CoachAiProposalSerializer},
    )
    def post(self, request, pk):
        self._guard()
        try:
            proposal = services.apply_proposal(request.user, pk, request=request)
        except CoachAiError as exc:
            return _service_error(exc)
        return Response(serializers.CoachAiProposalSerializer(proposal).data)


class CoachAiProposalUndoView(_CoachAiBaseView):
    """Annulation d'une application (une seule par proposition)."""

    @extend_schema(
        operation_id="coach_ai_proposal_undo",
        request=None,
        responses={status.HTTP_200_OK: serializers.CoachAiProposalSerializer},
    )
    def post(self, request, pk):
        self._guard()
        try:
            proposal = services.undo_proposal(request.user, pk, request=request)
        except CoachAiError as exc:
            return _service_error(exc)
        return Response(serializers.CoachAiProposalSerializer(proposal).data)


class CoachAiProposalDismissView(_CoachAiBaseView):
    """Rejet d'une proposition en attente."""

    @extend_schema(
        operation_id="coach_ai_proposal_dismiss",
        request=None,
        responses={status.HTTP_200_OK: serializers.CoachAiProposalSerializer},
    )
    def post(self, request, pk):
        self._guard()
        try:
            proposal = services.dismiss_proposal(request.user, pk)
        except CoachAiError as exc:
            return _service_error(exc)
        return Response(serializers.CoachAiProposalSerializer(proposal).data)
