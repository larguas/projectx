"""Vues de la couche API des imports CSV (feature 11 — app ``imports``).

Routes montées dans ``config.urls`` sous ``/api/v1/imports/`` :

- ``GET /format/`` : spécification du format CSV v1 (description, contraintes
  depuis les settings, exemple minimal valide) — un client peut se configurer
  AVANT d'envoyer ;
- ``POST /`` : multipart/form-data → job PENDING + task Celery
  (202 ``{id, status}``) ; le scope ``sessions:write`` sur l'athlète cible est
  contrôlé en service — athlète/capteur/setup inconnus ou inaccessibles → 404
  sans révéler leur existence ;
- ``GET /{id}/`` : détail du job, visible par le CRÉATEUR du job OU par un
  utilisateur portant ``sessions:read`` sur l'athlète du job — sinon 404 sans
  révéler l'existence ;
- ``GET /{id}/errors/`` : téléchargement CSV du rapport d'erreurs (même
  visibilité que le détail ; 404 si le job n'a pas de rapport).

Les erreurs métier des services se traduisent en réponses au format d'erreur
unique via ``core.exceptions.error_response`` (statut et code stable du
service — cf. ``ImportsServiceError``).
"""

from django.http import FileResponse
from django.urls import reverse
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import extend_schema
from rest_framework import exceptions, generics, permissions, status
from rest_framework.response import Response

from apps.athletes.models import AthleteProfile
from apps.devices.models import Device
from apps.imports import serializers
from apps.imports.models import ImportJob
from apps.imports.services.import_job import ImportsServiceError, create_import_job
from apps.setups.models import SensorSetup
from core import access, scopes
from core.exceptions import error_response


def _service_error(exc: ImportsServiceError) -> Response:
    """Erreur métier du service → format d'erreur unique (statut/code/message)."""
    return error_response(exc.status, code=exc.code, message=exc.message)


def _get_visible_job(user, pk):
    """Job visible par ``user`` ; 404 s'il est inconnu ou non visible.

    Visible = créateur du job OU grant ``sessions:read`` sur l'athlète du job
    (``core.access.can_access_athlete``, point de contrôle unique). Un job
    inaccessible n'est jamais distingué d'un job absent — même convention que
    les features 03/06 : l'existence n'est pas révélée.
    """
    job = ImportJob.objects.select_related("athlete").filter(pk=pk).first()
    if job is None:
        raise exceptions.NotFound("Ressource introuvable.")
    visible = job.created_by_id == user.pk or access.can_access_athlete(
        user, job.athlete, scopes.SESSIONS_READ.name
    )
    if not visible:
        raise exceptions.NotFound("Ressource introuvable.")
    return job


def _job_payload(job) -> dict:
    """Forme de la réponse de détail (cf. ``ImportJobSerializer``)."""
    return {
        "id": str(job.pk),
        "status": job.status,
        "session_id": str(job.session_id) if job.session_id is not None else None,
        "stats": job.stats or {},
        "error_report_url": (
            reverse("imports_errors_download", kwargs={"pk": job.pk}) if job.error_report else None
        ),
        "message": job.message,
        "created_at": job.created_at,
        "started_at": job.started_at,
        "finished_at": job.finished_at,
    }


class ImportFormatView(generics.GenericAPIView):
    """Spécification du format CSV v1 d'import (``GET /imports/format/``, auth).

    Body JSON : description condensée des règles, contraintes (taille max
    depuis les settings, extension exigée, types de flux supportés, noms de
    colonnes timestamp acceptés) et exemple minimal valide — le client se
    configure AVANT d'envoyer son premier fichier.
    """

    permission_classes = [permissions.IsAuthenticated]
    queryset = ImportJob.objects.none()  # pour drf-spectacular (inférence modèle)
    http_method_names = ["get"]

    @extend_schema(
        operation_id="imports_format",
        responses={status.HTTP_200_OK: serializers.ImportFormatSerializer},
    )
    def get(self, request, *args, **kwargs):
        return Response(serializers.format_v1_spec())


class ImportCreateView(generics.GenericAPIView):
    """Création d'un job d'import CSV (``POST /imports/``, multipart, auth).

    Le sérialiseur valide la FORME (champs, extension/taille du fichier, JSON
    du mapping) ; les règles MÉTIER sont contrôlées en service : scope
    ``sessions:write`` sur l'athlète cible, capteur/setup accessibles, en-tête
    lu AVANT acceptation et confronté au mapping. Succès → 202
    ``{id, status: "pending"}`` (traitement par la task Celery
    ``imports.process_import`` — l'état courant se consulte via le détail).
    """

    permission_classes = [permissions.IsAuthenticated]
    queryset = ImportJob.objects.none()  # pour drf-spectacular (inférence modèle)
    http_method_names = ["post"]

    @extend_schema(
        operation_id="imports_create",
        request=serializers.ImportCreateSerializer,
        responses={status.HTTP_202_ACCEPTED: serializers.ImportJobAcceptedSerializer},
    )
    def post(self, request, *args, **kwargs):
        payload = serializers.ImportCreateSerializer(data=request.data)
        payload.is_valid(raise_exception=True)
        data = payload.validated_data

        # Résolution des uuids en instances (le service les attend résolus).
        # Un ``device_id``/``setup_id`` fourni mais inconnu → 404 indistinct
        # (existence non révélée) ; l'athlète inconnu est porté par le service.
        athlete = AthleteProfile.objects.filter(pk=data["athlete_id"]).first()
        device = None
        if data.get("device_id") is not None:
            device = Device.objects.filter(pk=data["device_id"]).first()
            if device is None:
                raise exceptions.NotFound("Capteur introuvable.")
        setup = None
        if data.get("setup_id") is not None:
            setup = SensorSetup.objects.filter(pk=data["setup_id"]).first()
            if setup is None:
                raise exceptions.NotFound("Setup introuvable.")

        try:
            job = create_import_job(
                request.user,
                {
                    "file": data["file"],
                    "athlete": athlete,
                    "device": device,
                    "setup": setup,
                    "sample_rate": data["sample_rate"],
                    "data_type": data["data_type"],
                    "units": data.get("units") or "",
                    "channel_mapping": data["channel_mapping"],
                    "timestamp_base": data.get("timestamp_base") or None,
                    "notes": data.get("notes") or "",
                },
            )
        except ImportsServiceError as exc:
            return _service_error(exc)
        return Response({"id": str(job.pk), "status": job.status}, status=status.HTTP_202_ACCEPTED)


class ImportDetailView(generics.GenericAPIView):
    """Détail d'un job d'import (``GET /imports/{id}/``, auth).

    Visible par le créateur du job OU au scope ``sessions:read`` sur l'athlète
    du job — sinon 404 sans révéler l'existence du job.
    """

    permission_classes = [permissions.IsAuthenticated]
    queryset = ImportJob.objects.none()  # pour drf-spectacular (inférence modèle)
    serializer_class = serializers.ImportJobSerializer
    http_method_names = ["get"]

    @extend_schema(
        operation_id="imports_detail",
        responses={status.HTTP_200_OK: serializers.ImportJobSerializer},
    )
    def get(self, request, *args, **kwargs):
        job = _get_visible_job(request.user, self.kwargs["pk"])
        return Response(_job_payload(job))


class ImportErrorDownloadView(generics.GenericAPIView):
    """Téléchargement du rapport d'erreurs (``GET /imports/{id}/errors/``, auth).

    Même visibilité que le détail ; 404 si le job est inconnu/invisible OU s'il
    n'a pas de rapport d'erreurs. ``FileResponse`` CSV avec
    ``Content-Disposition: attachment; filename="import-errors-<id>.csv"``.
    """

    permission_classes = [permissions.IsAuthenticated]
    queryset = ImportJob.objects.none()  # pour drf-spectacular (inférence modèle)
    http_method_names = ["get"]

    @extend_schema(
        operation_id="imports_errors_download",
        responses={status.HTTP_200_OK: OpenApiTypes.BINARY},
    )
    def get(self, request, *args, **kwargs):
        job = _get_visible_job(request.user, self.kwargs["pk"])
        if not job.error_report:
            raise exceptions.NotFound("Aucun rapport d'erreurs pour ce job.")
        response = FileResponse(job.error_report.open("rb"), content_type="text/csv; charset=utf-8")
        response["Content-Disposition"] = f'attachment; filename="import-errors-{job.pk}.csv"'
        return response
