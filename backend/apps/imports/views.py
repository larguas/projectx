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

Routes rapports + exports (feature 11 — même app) :

- ``POST /api/v1/sessions/{pk}/reports/`` (hôte : ``apps.sessions.urls``) :
  création d'un rapport PENDING + task Celery (201 ``{id, status}`` ; 400
  ``no_analysis`` si aucun run ``succeeded``) ;
- ``GET /api/v1/reports/?athlete_id=`` / ``/{id}/`` / ``/{id}/download/``
  (hôte : ``apps.imports.report_urls``) : liste paginée par sportif, détail et
  téléchargement authentifié — scope ``reports:read`` sur l'athlète de la
  séance ;
- ``GET /api/v1/sessions/{pk}/exports/metrics.csv/`` et
  ``.../signals.csv/`` (hôte : ``apps.sessions.urls``) : exports CSV streamés
  avec lignes de méta de traçabilité — scope ``analytics:read``.

Les erreurs métier des services se traduisent en réponses au format d'erreur
unique via ``core.exceptions.error_response`` (statut et code stable du
service — cf. ``ImportsServiceError``). Une séance/rapport inconnu OU non
lisible renvoie toujours 404 sans révéler son existence.
"""

import csv
import io
import uuid

from django.conf import settings
from django.http import FileResponse, StreamingHttpResponse
from django.urls import reverse
from django.utils import timezone
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import exceptions, generics, permissions, status
from rest_framework.response import Response

from apps.analytics import services as analytics_services
from apps.athletes.models import AthleteProfile
from apps.devices.models import Device
from apps.imports import serializers
from apps.imports.models import ImportJob, SessionReport
from apps.imports.services.import_job import ImportsServiceError, create_import_job
from apps.imports.services.report_generator import (
    METRICS_CSV_HEADER,
    csv_meta_lines,
    reference_run,
    report_filename,
    result_csv_row,
)
from apps.sessions.models import Session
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


# --- Rapports de séance + exports CSV (feature 11) ------------------------------------


def _get_session_for_scope(user, pk, scope):
    """Séance accessible par ``user`` au scope ``scope`` ; 404 sinon.

    Séance inconnue OU athlète inaccessible → même 404 indistinct (convention
    des features 03/06/07 : l'existence n'est jamais révélée).
    """
    session = Session.objects.select_related("athlete").filter(pk=pk).first()
    if session is None or not access.can_access_athlete(user, session.athlete, scope.name):
        raise exceptions.NotFound("Séance introuvable.")
    return session


def _get_visible_report(user, pk):
    """Rapport lisible au scope ``reports:read`` sur l'athlète de la séance.

    Rapport inconnu OU athlète inaccessible → 404 indistinct (même convention).
    """
    report = (
        SessionReport.objects.select_related("session", "session__athlete").filter(pk=pk).first()
    )
    if report is None or not access.can_access_athlete(
        user, report.session.athlete, scopes.REPORTS_READ.name
    ):
        raise exceptions.NotFound("Ressource introuvable.")
    return report


def _report_payload(report) -> dict:
    """Forme de la réponse de détail (cf. ``SessionReportSerializer``)."""
    return {
        "id": str(report.pk),
        "session_id": str(report.session_id),
        "format": report.format,
        "status": report.status,
        "download_url": (
            reverse("reports_download", kwargs={"pk": report.pk})
            if report.status == SessionReport.Status.COMPLETED
            else None
        ),
        "error": report.error or None,
        "created_at": report.created_at,
        "started_at": report.started_at,
        "finished_at": report.finished_at,
    }


class SessionReportCreateView(generics.GenericAPIView):
    """Création d'un rapport de séance (``POST /sessions/{pk}/reports/``, auth).

    Permission : ``reports:read`` sur l'athlète de la séance (séance inconnue
    ou invisible → 404 indistinct). Aucun run ``succeeded`` → 400
    ``no_analysis`` (même code que la génération — doc 11). Sinon création du
    rapport PENDING + expédition de la task Celery
    ``imports.generate_session_report`` → 201 ``{id, status}``.
    """

    permission_classes = [permissions.IsAuthenticated]
    queryset = SessionReport.objects.none()  # pour drf-spectacular (inférence modèle)
    http_method_names = ["post"]

    @extend_schema(
        operation_id="reports_create",
        request=serializers.SessionReportCreateSerializer,
        responses={status.HTTP_201_CREATED: serializers.SessionReportAcceptedSerializer},
    )
    def post(self, request, *args, **kwargs):
        session = _get_session_for_scope(request.user, self.kwargs["pk"], scopes.REPORTS_READ)
        payload = serializers.SessionReportCreateSerializer(data=request.data)
        payload.is_valid(raise_exception=True)

        try:
            reference_run(session)  # aucun run réussi → 400 ``no_analysis``
        except ImportsServiceError as exc:
            return _service_error(exc)

        report = SessionReport.objects.create(
            session=session,
            format=payload.validated_data["format"],
            created_by=request.user,
        )
        from apps.imports import tasks  # import local : la task importe ce module

        tasks.generate_session_report.delay(str(report.pk))
        return Response(
            {"id": str(report.pk), "status": report.status}, status=status.HTTP_201_CREATED
        )


class ReportListView(generics.ListAPIView):
    """Liste paginée des rapports d'un sportif (``GET /reports/?athlete_id=``).

    ``athlete_id`` est requis ; l'athlète inconnu ou non couvert par un accès
    ``reports:read`` renvoie 404 indistinct. Tri ``created_at`` desc (ordre du
    modèle) ; pagination par défaut de l'API — réponse
    ``{count, next, previous, results}``.
    """

    permission_classes = [permissions.IsAuthenticated]
    queryset = SessionReport.objects.none()  # pour drf-spectacular (inférence modèle)
    serializer_class = serializers.SessionReportListItemSerializer

    def get_queryset(self):
        raw = self.request.query_params.get("athlete_id")
        if not raw:
            raise exceptions.ValidationError({"athlete_id": ["Obligatoire."]})
        try:
            athlete_pk = uuid.UUID(raw)
        except ValueError:
            raise exceptions.ValidationError({"athlete_id": ["UUID attendu."]}) from None
        profile = AthleteProfile.objects.filter(pk=athlete_pk).select_related("user").first()
        if profile is None or not access.can_access_athlete(
            self.request.user, profile, scopes.REPORTS_READ.name
        ):
            raise exceptions.NotFound("Ressource introuvable.")
        return (
            SessionReport.objects.filter(session__athlete=profile)
            .select_related("session", "session__athlete", "session__athlete__user")
            .order_by("-created_at")
        )


class ReportDetailView(generics.GenericAPIView):
    """Détail d'un rapport de séance (``GET /reports/{pk}/``, auth).

    Permission : ``reports:read`` sur l'athlète de la séance — rapport inconnu
    ou invisible → 404 indistinct.
    """

    permission_classes = [permissions.IsAuthenticated]
    queryset = SessionReport.objects.none()  # pour drf-spectacular (inférence modèle)
    serializer_class = serializers.SessionReportSerializer
    http_method_names = ["get"]

    @extend_schema(
        operation_id="reports_detail",
        responses={status.HTTP_200_OK: serializers.SessionReportSerializer},
    )
    def get(self, request, *args, **kwargs):
        report = _get_visible_report(request.user, self.kwargs["pk"])
        return Response(_report_payload(report))


class ReportDownloadView(generics.GenericAPIView):
    """Téléchargement du rapport généré (``GET /reports/{pk}/download/``, auth).

    Même permission que le détail ; 404 si le rapport est inconnu/invisible OU
    non ``completed`` (fichier absent). ``FileResponse`` avec
    ``Content-Disposition: attachment; filename="<report_filename(report)>"``
    et le Content-Type du format.
    """

    permission_classes = [permissions.IsAuthenticated]
    queryset = SessionReport.objects.none()  # pour drf-spectacular (inférence modèle)
    http_method_names = ["get"]

    #: Content-Type par format de rapport (doc 11).
    _CONTENT_TYPES = {
        SessionReport.Format.JSON_: "application/json",
        SessionReport.Format.CSV: "text/csv; charset=utf-8",
        SessionReport.Format.PDF: "application/pdf",
    }

    @extend_schema(
        operation_id="reports_download",
        responses={status.HTTP_200_OK: OpenApiTypes.BINARY},
    )
    def get(self, request, *args, **kwargs):
        report = _get_visible_report(request.user, self.kwargs["pk"])
        if report.status != SessionReport.Status.COMPLETED or not report.file:
            raise exceptions.NotFound("Rapport indisponible.")
        response = FileResponse(
            report.file.open("rb"), content_type=self._CONTENT_TYPES[report.format]
        )
        response["Content-Disposition"] = f'attachment; filename="{report_filename(report)}"'
        return response


# --- Exports CSV de séance (scope ``analytics:read``) ----------------------------------


def _metrics_csv_chunks(run):
    """Chunks CSV de l'export indicateurs — streamés, jamais en mémoire.

    Lignes de méta ``#`` (traçabilité n°6) + en-tête d'abord, puis les lignes
    par lots depuis le queryset des résultats du run (ordre du modèle :
    métrique / canal / fenêtre — même ordre que le rapport CSV).
    """
    generated_at = timezone.now()
    buffer = io.StringIO()
    for line in csv_meta_lines(run, generated_at):
        buffer.write(line + "\n")
    writer = csv.writer(buffer)
    writer.writerow(METRICS_CSV_HEADER)
    yield buffer.getvalue().encode("utf-8")

    batch_size = 100
    buffer = io.StringIO()
    writer = csv.writer(buffer)
    pending = 0
    for result in run.results.iterator(chunk_size=batch_size):
        writer.writerow(result_csv_row(result))
        pending += 1
        if pending >= batch_size:
            yield buffer.getvalue().encode("utf-8")
            buffer = io.StringIO()
            writer = csv.writer(buffer)
            pending = 0
    tail = buffer.getvalue()
    if tail:
        yield tail.encode("utf-8")


class SessionMetricsExportView(generics.GenericAPIView):
    """Export CSV des indicateurs (``GET /sessions/{pk}/exports/metrics.csv/``, auth).

    Permission : ``analytics:read`` sur l'athlète de la séance (séance inconnue
    ou invisible → 404 indistinct). Run de référence = réussi épinglé ou plus
    récent réussi (même règle que le rapport — ``reference_run``) ; aucun run
    réussi → 400 ``no_analysis``.

    Réponse CSV STREAMÉE : lignes de méta ``#`` (version d'algorithme,
    paramètres compacts, run, horodatage), en-tête
    ``metric,scope,channel_id,window_start,window_end,value`` puis une ligne
    par ``AnalyticsResult`` du run.
    """

    permission_classes = [permissions.IsAuthenticated]
    queryset = Session.objects.none()  # pour drf-spectacular (inférence modèle)
    http_method_names = ["get"]

    @extend_schema(
        operation_id="sessions_export_metrics",
        responses={status.HTTP_200_OK: OpenApiTypes.BINARY},
    )
    def get(self, request, *args, **kwargs):
        session = _get_session_for_scope(request.user, self.kwargs["pk"], scopes.ANALYTICS_READ)
        try:
            run = reference_run(session)
        except ImportsServiceError as exc:
            return _service_error(exc)
        return StreamingHttpResponse(
            _metrics_csv_chunks(run), content_type="text/csv; charset=utf-8"
        )


#: Codes d'erreur de ``get_session_signals`` qui peuvent remonter ici (la
#: séance a déjà été contrôlée au scope ``analytics:read``).
_SIGNALS_ERROR_STATUS = {
    "not_found": status.HTTP_404_NOT_FOUND,
    "session_not_completed": status.HTTP_409_CONFLICT,
    # Fichiers bruts consolidés absents/corrompus : 500 structuré (code stable,
    # message diagnostiquable) — même traduction que ``SessionSignalsView``.
    "raw_data_unavailable": status.HTTP_500_INTERNAL_SERVER_ERROR,
}


def _signals_service_error(exc) -> Response:
    """Erreur métier du service de signaux → format d'erreur unique."""
    return error_response(
        _SIGNALS_ERROR_STATUS.get(exc.code, status.HTTP_500_INTERNAL_SERVER_ERROR),
        code=exc.code,
        message=exc.message,
    )


def _signal_channel_prefix(channel: dict) -> str:
    """Préfixe des colonnes d'un canal : ``ch_<n>_`` (repli sur le label)."""
    number = channel.get("channel")
    if number is not None:
        return f"ch_{number}_"
    return f"{channel['label']}_"


def _signals_csv_chunks(run, channels: list):
    """Chunks CSV de l'export signaux — streamés, jamais en mémoire.

    Lignes de méta ``#`` du run de référence (traçabilité n°6), en-tête à trois
    colonnes par canal demandé (``<prefix>t_s``, ``<prefix>min``,
    ``<prefix>max``) puis une ligne par bucket : les canaux sont alignés sur le
    plus long, cellules vides au-delà de la fin d'un canal.
    """
    generated_at = timezone.now()
    buffer = io.StringIO()
    for line in csv_meta_lines(run, generated_at):
        buffer.write(line + "\n")
    writer = csv.writer(buffer)
    header: list[str] = []
    for channel in channels:
        prefix = _signal_channel_prefix(channel)
        header.extend([f"{prefix}t_s", f"{prefix}min", f"{prefix}max"])
    writer.writerow(header)
    yield buffer.getvalue().encode("utf-8")

    row_count = max((len(ch["times"]) for ch in channels), default=0)
    batch_size = 100
    buffer = io.StringIO()
    writer = csv.writer(buffer)
    pending = 0
    for index in range(row_count):
        row: list = []
        for channel in channels:
            times, mins, maxs = channel["times"], channel["min"], channel["max"]
            if index < len(times):
                row.extend([times[index], mins[index], maxs[index]])
            else:
                row.extend(["", "", ""])
        writer.writerow(row)
        pending += 1
        if pending >= batch_size:
            yield buffer.getvalue().encode("utf-8")
            buffer = io.StringIO()
            writer = csv.writer(buffer)
            pending = 0
    tail = buffer.getvalue()
    if tail:
        yield tail.encode("utf-8")


class SessionSignalsExportView(generics.GenericAPIView):
    """Export CSV des signaux décimés (``GET /sessions/{pk}/exports/signals.csv/``, auth).

    Permission : ``analytics:read`` sur l'athlète de la séance (séance inconnue
    ou invisible → 404 indistinct). Réutilise le service
    ``get_session_signals`` (décimation min/max — jamais le brut) avec les mêmes
    paramètres que ``GET /sessions/{pk}/signals/`` : ``channel``, ``start``,
    ``end`` ; la densité est fixée au plafond de décimation des settings
    (``ANALYTICS_DECIMATE_MAX_POINTS_LIMIT``) — pas de paramètre
    ``max_points``.

    CSV : lignes de méta ``#`` du run de référence (traçabilité n°6 — aucun run
    réussi → 400 ``no_analysis``) puis trois colonnes par canal demandé
    (défaut : tous les canaux, préfixe ``ch_<n>_``).
    """

    permission_classes = [permissions.IsAuthenticated]
    queryset = Session.objects.none()  # pour drf-spectacular (inférence modèle)
    http_method_names = ["get"]

    def _float_param(self, name):
        raw = self.request.query_params.get(name)
        if raw is None:
            return None
        try:
            return float(raw)
        except ValueError:
            raise exceptions.ValidationError({name: ["Valeur numérique attendue."]}) from None

    @extend_schema(
        operation_id="sessions_export_signals",
        parameters=[
            OpenApiParameter("channel", OpenApiTypes.INT, description="Numéro de canal de séance."),
            OpenApiParameter("start", OpenApiTypes.NUMBER, description="Borne basse (secondes)."),
            OpenApiParameter("end", OpenApiTypes.NUMBER, description="Borne haute (secondes)."),
        ],
        responses={status.HTTP_200_OK: OpenApiTypes.BINARY},
    )
    def get(self, request, *args, **kwargs):
        session = _get_session_for_scope(request.user, self.kwargs["pk"], scopes.ANALYTICS_READ)
        try:
            run = reference_run(session)
        except ImportsServiceError as exc:
            return _service_error(exc)

        raw_channel = request.query_params.get("channel")
        channel = None
        if raw_channel is not None:
            try:
                channel = int(raw_channel)
            except ValueError:
                raise exceptions.ValidationError({"channel": ["Entier attendu."]}) from None

        try:
            signals = analytics_services.get_session_signals(
                request.user,
                str(session.pk),
                channel=channel,
                start=self._float_param("start"),
                end=self._float_param("end"),
                max_points=settings.ANALYTICS_DECIMATE_MAX_POINTS_LIMIT,
            )
        except analytics_services.AnalyticsServiceError as exc:
            return _signals_service_error(exc)

        channels = [ch for stream in signals["streams"] for ch in stream["channels"]]
        return StreamingHttpResponse(
            _signals_csv_chunks(run, channels), content_type="text/csv; charset=utf-8"
        )
