"""Sérialiseurs de la feature 09 (app ``analytics``).

Sortie : les runs et leurs indicateurs (lecture seule — l'écriture passe par
les services, jamais par un sérialiseur). Entrée : création d'un run manuel
(``params``, strict) et critères du retraitement en masse.
"""

from rest_framework import serializers

from apps.analytics.models import AnalysisRun, AnalyticsResult
from apps.sessions.models import Session


class AnalyticsResultSerializer(serializers.ModelSerializer):
    """Un indicateur produit par un run (séries dans ``result``)."""

    class Meta:
        model = AnalyticsResult
        fields = (
            "id",
            "channel_id",
            "metric",
            "scope",
            "value",
            "result",
            "window_start",
            "window_end",
        )


class AnalysisRunSerializer(serializers.ModelSerializer):
    """Un passage du pipeline (statut, paramètres, résumé des entrées, erreur)."""

    results = AnalyticsResultSerializer(many=True, read_only=True)
    session_id = serializers.UUIDField(source="session.pk", read_only=True)

    class Meta:
        model = AnalysisRun
        fields = (
            "id",
            "session_id",
            "status",
            "algorithm_version",
            "params",
            "input_summary",
            "started_at",
            "finished_at",
            "error",
            "triggered_by",
            "is_pinned",
            "created_at",
            "results",
        )


class SessionAnalyticsSerializer(AnalysisRunSerializer):
    """Réponse de ``GET /sessions/{pk}/analytics/`` : le run + ses caveats à racine.

    La vue remonte les caveats du run (``setup_not_declared``,
    ``no_applicable_calibration``…) à la racine de la réponse ; ils sont
    déclarés ici pour que le schéma OpenAPI les documente — le client généré
    frontend ne doit plus en faire un cast hors schéma. Le runtime est
    inchangé : l'injection se fait dans la vue (le modèle n'a pas ce champ).
    """

    caveats = serializers.ListField(child=serializers.CharField(), read_only=True)

    class Meta(AnalysisRunSerializer.Meta):
        fields = AnalysisRunSerializer.Meta.fields + ("caveats",)


class RunCreateSerializer(serializers.Serializer):
    """Corps de ``POST /sessions/{pk}/analytics/runs/`` (retraitement à la demande).

    ``params`` : champs du moteur (``ProcessingParams.from_dict``) + clé
    optionnelle ``calibration`` (ex. ``{"window_s": 0.5}``). Tout champ inconnu
    est refusé AVANT création de run (validation stricte en service).
    """

    params = serializers.DictField(child=serializers.JSONField(), required=False, default=dict)


class ReprocessCreateSerializer(serializers.Serializer):
    """Corps de ``POST /api/v1/admin/reprocess/`` : critères de sélection.

    Tous les critères sont optionnels et cumulatifs ; sans critère, le job
    recouvre TOUTES les séances terminées (utilisé pour un premier traitement
    complet).
    """

    athlete = serializers.UUIDField(required=False, allow_null=True)
    session_type = serializers.ChoiceField(
        choices=Session.SessionType.choices, required=False, allow_null=True
    )
    since = serializers.CharField(required=False, allow_null=True)
    until = serializers.CharField(required=False, allow_null=True)
    algorithm_version_below = serializers.CharField(required=False, allow_null=True)


class ComparabilitySerializer(serializers.Serializer):
    """Réponse de ``GET /athletes/{id}/comparability/`` (doc 09).

    Les ``caveats`` sont des chaînes stables (``setup_not_declared_a``,
    ``no_applicable_calibration_b``, ``device_model_mismatch``…) réutilisables
    telles quelles par le frontend et l'IA.
    """

    sessions = serializers.DictField(child=serializers.UUIDField())
    setup_comparison = serializers.DictField()
    calibrations = serializers.DictField(child=serializers.ListField(child=serializers.DictField()))
    device_model_match = serializers.BooleanField()
    caveats = serializers.ListField(child=serializers.CharField())


class ReprocessReportSerializer(serializers.Serializer):
    """Rapport d'un job de retraitement en masse (``status`` + compteurs)."""

    id = serializers.UUIDField()
    status = serializers.ChoiceField(choices=["running", "completed", "failed"])
    criteria = serializers.DictField(child=serializers.JSONField())
    total = serializers.IntegerField()
    dispatched = serializers.IntegerField()
    succeeded = serializers.IntegerField()
    failed = serializers.IntegerField()
    batch_size = serializers.IntegerField()


class SessionSignalChannelSerializer(serializers.Serializer):
    """Un canal décimé : enveloppe min/max par bucket (doc 09 — visualisation).

    ``channel`` est le numéro de canal de séance (``null`` pour une ligne non
    mappée, ex. flux IMU) ; ``start_s``/``end_s`` sont bornes en secondes
    (``null`` si la plage filtrée est vide) ; ``min``/``max`` peuvent porter
    ``null`` sur un point non fini — jamais de ``NaN`` en sortie API
    (cf. ``pipeline_adapter._finite_list``).
    """

    channel = serializers.IntegerField(allow_null=True, read_only=True)
    label = serializers.CharField(read_only=True)
    start_s = serializers.FloatField(allow_null=True, read_only=True)
    end_s = serializers.FloatField(allow_null=True, read_only=True)
    n_points = serializers.IntegerField(read_only=True)
    times = serializers.ListField(child=serializers.FloatField(), read_only=True)
    min = serializers.ListField(child=serializers.FloatField(allow_null=True), read_only=True)
    max = serializers.ListField(child=serializers.FloatField(allow_null=True), read_only=True)


class SessionSignalStreamSerializer(serializers.Serializer):
    """Un flux consolidé (appareil + type de donnée) et ses canaux décimés."""

    device_id = serializers.UUIDField(read_only=True)
    data_type = serializers.CharField(read_only=True)
    sample_rate = serializers.FloatField(read_only=True)
    units = serializers.CharField(allow_null=True, read_only=True)
    channels = SessionSignalChannelSerializer(many=True, read_only=True)


class SessionSignalsSerializer(serializers.Serializer):
    """Réponse de ``GET /sessions/{id}/signals/`` : les flux décimés de la séance.

    Déclaré pour que le client généré frontend (openapi-typescript) reçoive une
    réponse typée — la vue renvoie directement le dict du service
    (``services.get_session_signals``), dont la forme est exactement celle-ci.
    """

    session_id = serializers.UUIDField(read_only=True)
    streams = SessionSignalStreamSerializer(many=True, read_only=True)
