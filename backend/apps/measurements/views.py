"""Vues de la feature 07 (app ``measurements``).

Routes imbriquées sous ``/api/v1/sessions/{pk}/`` (hôte : ``apps.sessions.urls``,
même convention que les routes imbriquées 05b) + route publique
``GET /api/v1/protocol/`` (montée dans ``config.urls``) :

- ``POST .../data/`` : réception d'un bloc ou d'une liste de blocs (throttle
  scope ``ingest`` — débit élevé mais borné ; idempotence et conflits gérés en
  service, cf. ``apps.measurements.services.ingest_block``) ;
- ``GET .../ingestion/`` : statistiques par flux + séquences manquantes
  (calculées à la lecture depuis les lignes ``DataBlock``) ;
- ``GET .../raw-files/`` : fichiers consolidés produits par la finalisation ;
- ``GET /api/v1/protocol/`` (public) : versions du protocole et limites de
  taille — permet à un client de se configurer AVANT d'envoyer des blocs.

Conventions partagées : une séance inconnue OU non lisible renvoie 404 sans
révéler son existence ; les droits d'écriture sont contrôlés en service
(scope ``sessions:write`` → 403). ``server_time`` est ajouté à chaque réponse
par le middleware ``ProtocolPolicyMiddleware``.
"""

from django.conf import settings
from drf_spectacular.utils import extend_schema
from rest_framework import exceptions, generics, permissions, status
from rest_framework.response import Response

from apps.measurements import serializers
from apps.measurements.models import IngestionStats, RawFile
from apps.measurements.services import IngestError, ingest_block, missing_sequences
from apps.sessions.models import Session
from apps.sessions.selectors import can_read_session


def _get_session(user, pk):
    """Séance d'une route imbriquée ; 404 si inconnue ou non lisible.

    Même convention que les features 03/06 : l'existence d'une séance
    inaccessible n'est jamais révélée (404, pas 403) ; le scope d'écriture est
    ensuite contrôlé en service.
    """
    session = Session.objects.select_related("athlete").filter(pk=pk).first()
    if session is None or not can_read_session(user, session):
        raise exceptions.NotFound("Séance introuvable.")
    return session


class SessionDataIngestView(generics.GenericAPIView):
    """Réception des blocs d'acquisition (``POST /sessions/{pk}/data/``).

    Le corps est un bloc OU une liste de blocs du protocole v1.0 (transport
    ``Content-Encoding: gzip`` accepté et recommandé — middleware dédié). La
    réponse porte les accusés : ``received`` / ``duplicates`` / ``rejected`` /
    ``next_expected`` / ``warnings`` (+ ``server_time`` ajouté par le
    middleware). Un bloc en CONFLIT (même séquence, contenu différent) renvoie
    409 avec le rapport complet — les autres blocs valides de la requête sont
    persistés ; le client rejoue ses blocs pour resynchroniser.
    """

    permission_classes = [permissions.IsAuthenticated]
    queryset = Session.objects.none()  # pour drf-spectacular (inférence modèle)
    http_method_names = ["post"]
    throttle_scope = "ingest"

    def get_object(self):
        return _get_session(self.request.user, self.kwargs["pk"])

    @extend_schema(
        operation_id="sessions_data_ingest",
        request=serializers.BlockSerializer(many=True),
        responses={status.HTTP_200_OK: serializers.IngestReportSerializer},
        description=(
            "Un bloc ou un tableau de blocs (jusqu'à "
            "`settings.INGEST_MAX_BLOCKS_PER_REQUEST`). Idempotent : renvoyer le même bloc "
            "renvoie un accusé `duplicates` sans réécriture ; une même séquence avec un "
            "contenu différent renvoie 409 (rapport complet en corps). La séance doit être "
            "au statut `recording` (sinon 409, pas d'auto-démarrage)."
        ),
    )
    def post(self, request, *args, **kwargs):
        session = self.get_object()
        try:
            report = ingest_block(session, request.data, request.user)
        except IngestError as exc:
            return Response(
                exc.body if exc.body is not None else {"detail": exc.message, "code": exc.code},
                status=exc.status,
            )
        return Response(report)


class SessionIngestionStatsView(generics.GenericAPIView):
    """Statistiques d'ingestion de la séance (``GET /sessions/{pk}/ingestion/``).

    Par flux ``(device, data_type)`` : compteurs agrégés (``IngestionStats``),
    SÉQUENCES MANQUANTES calculées à la lecture depuis les lignes ``DataBlock``
    (source de vérité, robuste à l'arrivée hors ordre), segments ouverts/scellés
    et estimation d'horloge courante (``SessionDevice.clock_offset_ms``).
    """

    permission_classes = [permissions.IsAuthenticated]
    queryset = Session.objects.none()  # pour drf-spectacular (inférence modèle)
    http_method_names = ["get"]

    def get_object(self):
        return _get_session(self.request.user, self.kwargs["pk"])

    @extend_schema(
        operation_id="sessions_ingestion_stats",
        responses={status.HTTP_200_OK: serializers.IngestionStatsSerializer},
    )
    def get(self, request, *args, **kwargs):
        session = self.get_object()
        offsets = {
            str(sd.device_id): sd.clock_offset_ms for sd in session.devices.select_related("device")
        }
        streams = []
        stats_rows = (
            IngestionStats.objects.filter(session=session)
            .select_related("device")
            .order_by("device_id", "data_type")
        )
        for row in stats_rows:
            device_id = str(row.device_id)
            missing = missing_sequences(session, device_id, row.data_type)
            segments = session.raw_segments.filter(device_id=device_id, data_type=row.data_type)
            streams.append(
                {
                    "device_id": device_id,
                    "data_type": row.data_type,
                    "blocks_received": row.blocks_received,
                    "last_sequence": row.last_sequence,
                    "declared_dropped_samples": row.declared_dropped_samples,
                    "last_received_at": row.last_received_at,
                    "missing_sequences": missing,
                    "n_segments": segments.count(),
                    "sealed_segments": segments.filter(sealed=True).count(),
                    "clock_offset_ms": offsets.get(device_id),
                }
            )
        return Response(
            {
                "session_id": str(session.pk),
                "status": session.status,
                "streams": streams,
            }
        )


class SessionRawFilesView(generics.ListAPIView):
    """Fichiers bruts consolidés de la séance (``GET /sessions/{pk}/raw-files/``).

    Une ligne par flux ``(device, data_type)`` finalisé : chemin relatif, taille,
    checksum SHA-256, nombre d'échantillons, fréquence et horodatage de la
    finalisation. Vide tant que la tâche ``finalize_session_data`` n'a pas tourné.
    """

    permission_classes = [permissions.IsAuthenticated]
    queryset = RawFile.objects.none()  # pour drf-spectacular (inférence modèle)
    serializer_class = serializers.RawFileSerializer
    http_method_names = ["get"]

    def get_queryset(self):
        session = _get_session(self.request.user, self.kwargs["pk"])
        return (
            RawFile.objects.filter(session=session)
            .select_related("device")
            .order_by("device_id", "data_type")
        )


class ProtocolInfoView(generics.GenericAPIView):
    """Informations publiques du protocole (``GET /api/v1/protocol/``, sans JWT).

    Versions courante / minimum supporté / dépréciées (+ date de ``Sunset`` et
    URL de documentation pour la mise à niveau) et limites d'ingestion — un
    client peut se configurer avant d'envoyer son premier bloc.
    """

    permission_classes = [permissions.AllowAny]
    queryset = Session.objects.none()  # pour drf-spectacular (inférence modèle)
    http_method_names = ["get"]

    @extend_schema(
        operation_id="protocol_info",
        responses={status.HTTP_200_OK: serializers.ProtocolInfoSerializer},
    )
    def get(self, request, *args, **kwargs):
        return Response(
            {
                "current_version": settings.PROTOCOL_CURRENT,
                "min_supported_version": settings.PROTOCOL_MIN_SUPPORTED,
                "deprecated_versions": list(settings.PROTOCOL_DEPRECATED),
                "sunset": settings.PROTOCOL_SUNSET,
                "upgrade_url": settings.PROTOCOL_UPGRADE_URL,
                "max_block_bytes": settings.INGEST_MAX_BLOCK_BYTES,
                "max_samples_per_block": settings.INGEST_MAX_SAMPLES_PER_BLOCK,
                "max_blocks_per_request": settings.INGEST_MAX_BLOCKS_PER_REQUEST,
            }
        )
