"""Vues de la feature 14 (app ``privacy``) — sous-ensemble RGPD.

Routes montées dans ``config.urls`` sous ``/api/v1/privacy/`` :

- ``GET /audit/`` : journal des accès au compte courant (périmètre strict,
  ``?global=1`` réservé au personnel) ;
- ``POST /export/`` : crée le job PENDING + task Celery (202 ``{id, status}``) ;
- ``GET /export/{id}/`` : détail du job (propriétaire seul) ;
- ``GET /export/{id}/download/`` : téléchargement du zip (propriétaire seul) ;
- ``DELETE /account/`` : suppression/anonymisation du compte (204) ;
- ``GET /consents/`` + ``POST /consents/`` : consentements.

Les erreurs métier des services se traduisent en réponses via
``core.exceptions.error_response`` (statut et code stable).
"""

import os

from django.http import FileResponse
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import exceptions, generics, permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.audit.models import AuditEvent
from apps.privacy import serializers, services
from apps.privacy.models import PrivacyExport
from core.exceptions import error_response
from core.pagination import apply_sorting, sorting_query_parameters

_SERVICE_ERROR_STATUS = {
    "invalid_actor": status.HTTP_400_BAD_REQUEST,
    "invalid_date": status.HTTP_400_BAD_REQUEST,
    "invalid_confirmation": status.HTTP_400_BAD_REQUEST,
    "invalid_password": status.HTTP_400_BAD_REQUEST,
}


def _bool_param(raw):
    return raw is not None and str(raw).strip().lower() in ("1", "true", "yes", "on")


class PrivacyAuditListView(generics.ListAPIView):
    """Journal des accès au compte courant (lecture seule, paginé).

    Périmètre par défaut : événements où ``athlete`` est un profil sportif de
    l'utilisateur courant OU ``actor`` est l'utilisateur courant. ``?global=1``
    (personnel uniquement — sinon 403) retourne tous les événements. Filtres :
    ``actor`` (``me`` ou UUID), ``action`` (code exact), ``from``/``to`` (dates
    ISO). Tri : ``sort_by``/``order`` (convention des listes de la plateforme).
    """

    permission_classes = [permissions.IsAuthenticated]
    serializer_class = serializers.PrivacyAuditEventSerializer
    queryset = AuditEvent.objects.none()  # pour drf-spectacular
    SORTABLE_FIELDS = {
        "created_at": "created_at",
        "action": "action",
        "target_type": "target_type",
    }

    @extend_schema(
        operation_id="privacy_audit_list",
        summary="Journal des accès au compte courant",
        parameters=sorting_query_parameters(SORTABLE_FIELDS)
        + [
            OpenApiParameter(
                "actor",
                OpenApiTypes.STR,
                location=OpenApiParameter.QUERY,
                description="Filtre par acteur : « me » (utilisateur courant) ou UUID.",
            ),
            OpenApiParameter(
                "action",
                OpenApiTypes.STR,
                location=OpenApiParameter.QUERY,
                description="Code d'action exact à filtrer (ex. « access_grant.created »).",
            ),
            OpenApiParameter(
                "from",
                OpenApiTypes.STR,
                location=OpenApiParameter.QUERY,
                description="Date ISO de début (ex. « 2026-01-01 »), incluse.",
            ),
            OpenApiParameter(
                "to",
                OpenApiTypes.STR,
                location=OpenApiParameter.QUERY,
                description="Date ISO de fin (ex. « 2026-12-31 »), incluse.",
            ),
            OpenApiParameter(
                "global",
                OpenApiTypes.STR,
                location=OpenApiParameter.QUERY,
                description="« 1 » pour inclure tous les événements — personnel uniquement.",
            ),
        ],
    )
    def get(self, request, *args, **kwargs):
        return super().get(request, *args, **kwargs)

    def get_queryset(self):
        request = self.request
        global_requested = _bool_param(request.query_params.get("global"))
        if global_requested and not request.user.is_staff:
            raise exceptions.PermissionDenied(
                "Accès global au journal réservé au personnel (is_staff)."
            )
        try:
            actor = services.parse_actor_param(request.query_params.get("actor"), request.user)
            from_dt, to_dt = services.parse_date_bounds(
                request.query_params.get("from"), request.query_params.get("to")
            )
        except services.PrivacyServiceError as exc:
            raise exceptions.ValidationError({"detail": [exc.message]}) from None

        qs = services.audit_queryset(
            request.user,
            actor=actor,
            action=(request.query_params.get("action") or "").strip() or None,
            from_dt=from_dt,
            to_dt=to_dt,
            global_access=global_requested,
        )
        return apply_sorting(qs, request, self.SORTABLE_FIELDS)


class PrivacyExportCreateView(APIView):
    """Création d'un job d'export (``POST /privacy/export/``, 202).

    Le traitement est asynchrone (task Celery ``privacy.generate_export`` —
    synchrone en test). Un event d'audit ``privacy.export.requested`` est
    enregistré (action sensible).
    """

    permission_classes = [permissions.IsAuthenticated]

    @extend_schema(
        operation_id="privacy_export_create",
        summary="Demande un export des données personnelles",
        request=serializers.ExportRequestSerializer,
        responses={status.HTTP_202_ACCEPTED: serializers.PrivacyExportAcceptedSerializer},
    )
    def post(self, request, *args, **kwargs):
        payload = serializers.ExportRequestSerializer(data=request.data)
        payload.is_valid(raise_exception=True)
        job = services.create_export_job(
            request.user,
            include_audit=payload.validated_data["include_audit"],
            request=request,
        )
        return Response(
            {"id": str(job.pk), "status": job.status},
            status=status.HTTP_202_ACCEPTED,
        )


class PrivacyExportDetailView(generics.RetrieveAPIView):
    """Détail d'un job d'export (``GET /privacy/export/{id}/``).

    Propriétaire seul — job inconnu ou d'un autre utilisateur → 404 indistinct
    (l'existence n'est jamais révélée).
    """

    permission_classes = [permissions.IsAuthenticated]
    serializer_class = serializers.PrivacyExportSerializer
    queryset = PrivacyExport.objects.none()  # pour drf-spectacular (inférence modèle)
    http_method_names = ["get"]

    @extend_schema(
        operation_id="privacy_export_detail",
        summary="Détail d'un job d'export",
        responses={status.HTTP_200_OK: serializers.PrivacyExportSerializer},
    )
    def get(self, request, *args, **kwargs):
        return super().get(request, *args, **kwargs)

    def get_object(self):
        job = PrivacyExport.objects.filter(pk=self.kwargs["pk"], user=self.request.user).first()
        if job is None:
            raise exceptions.NotFound("Ressource introuvable.")
        return job


class PrivacyExportDownloadView(generics.GenericAPIView):
    """Téléchargement du zip exporté (``GET /privacy/export/{id}/download/``).

    Propriétaire seul (404 sinon). Si le job n'est pas ``completed`` → 409
    ``not_ready`` (file non générée — l'état courant se consulte via le
    détail) ; le fichier absent (``failed``) reçoit le même 409.
    """

    permission_classes = [permissions.IsAuthenticated]
    queryset = None
    http_method_names = ["get"]

    @extend_schema(
        operation_id="privacy_export_download",
        summary="Téléchargement du zip exporté",
        responses={status.HTTP_200_OK: OpenApiTypes.BINARY},
    )
    def get(self, request, *args, **kwargs):
        job = PrivacyExport.objects.filter(pk=self.kwargs["pk"], user=request.user).first()
        if job is None:
            raise exceptions.NotFound("Ressource introuvable.")
        if job.status != PrivacyExport.Status.COMPLETED or not job.file:
            return error_response(
                status.HTTP_409_CONFLICT,
                code="not_ready",
                message=f"Export non prêt (statut « {job.status} ») — disponibilité à l'état « completed ».",
            )
        filename = os.path.basename(job.file.name)
        response = FileResponse(job.file.open("rb"), content_type="application/zip")
        response["Content-Disposition"] = f'attachment; filename="{filename}"'
        return response


class PrivacyAccountDeleteView(APIView):
    """Suppression/anonymisation du compte (``DELETE /privacy/account/``).

    Corps : ``{"password": str, "confirmation": "SUPPRIMER"}`` (constante du
    service — jamais en dur dans la vue). 204 No Content ; la suppression est
    atomique (toute erreur annule tout). Login ensuite bloqué (is_active=False).
    """

    permission_classes = [permissions.IsAuthenticated]
    http_method_names = ["delete"]

    @extend_schema(
        operation_id="privacy_account_delete",
        summary="Supprime et anonymise le compte courant",
        request=serializers.DeleteAccountSerializer,
        responses={status.HTTP_204_NO_CONTENT: None},
    )
    def delete(self, request, *args, **kwargs):
        payload = serializers.DeleteAccountSerializer(data=request.data)
        payload.is_valid(raise_exception=True)
        data = payload.validated_data
        try:
            services.delete_account(
                request.user,
                password=data["password"],
                confirmation=data["confirmation"],
                request=request,
            )
        except services.PrivacyServiceError as exc:
            return error_response(
                _SERVICE_ERROR_STATUS[exc.code], code=exc.code, message=exc.message
            )
        return Response(status=status.HTTP_204_NO_CONTENT)


class PrivacyConsentsView(APIView):
    """Consentements (``GET`` / ``POST /privacy/consents/``).

    GET : ``{"required": [{document, version, title}], "mine": [{document,
    version, accepted_at}]}``. POST : crée ou met à jour le consentement
    (jamais de doublon), 200 ``{document, version, accepted_at}``.
    """

    permission_classes = [permissions.IsAuthenticated]
    http_method_names = ["get", "post"]

    @extend_schema(
        operation_id="privacy_consents_list",
        summary="Consentements : documents requis + consentements de l'utilisateur",
        request=None,
        responses={status.HTTP_200_OK: serializers.PrivacyConsentsSerializer},
    )
    def get(self, request, *args, **kwargs):
        return Response(services.consents_payload(request.user))

    @extend_schema(
        operation_id="privacy_consents_upsert",
        summary="Accepte (ou met à jour) un consentement",
        request=serializers.ConsentUpsertSerializer,
        responses={status.HTTP_200_OK: serializers.ConsentUpsertResponseSerializer},
    )
    def post(self, request, *args, **kwargs):
        payload = serializers.ConsentUpsertSerializer(data=request.data)
        payload.is_valid(raise_exception=True)
        consent = services.upsert_consent(
            request.user,
            document=payload.validated_data["document"],
            version=payload.validated_data["version"],
            request=request,
        )
        return Response(
            {
                "document": consent.document,
                "version": consent.version,
                "accepted_at": consent.accepted_at,
            }
        )
