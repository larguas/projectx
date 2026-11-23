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


# --- Progression et équilibre (feature 12) ------------------------------------------

#: Cinq niveaux de ``compare_setups`` (doc 05b) — mêmes valeurs que la réponse
#: de comparabilité ; le frontend ne les recalcule jamais.
COMPARABILITY_LEVELS: tuple[str, ...] = (
    "identical",
    "equivalent",
    "approximate",
    "different",
    "unknown",
)


class AthleteProgressPeriodSerializer(serializers.Serializer):
    """Période effective échoée — bornes ``null`` si le paramètre était absent."""

    start = serializers.DateField(allow_null=True, read_only=True)
    end = serializers.DateField(allow_null=True, read_only=True)


class AthleteProgressBaselineSerializer(serializers.Serializer):
    """Séance de référence des niveaux de comparabilité.

    Par défaut la plus ancienne des séances analysées de la période ; épinglable
    via le paramètre ``baseline`` (``null`` si aucune séance analysée).
    """

    session_id = serializers.UUIDField(read_only=True)
    date = serializers.DateField(read_only=True)


class AthleteProgressPointSerializer(serializers.Serializer):
    """Un point de progression : séance terminée avec une valeur calculable.

    ``comparability_level`` : niveau du setup de la séance PAR RAPPORT À LA
    BASELINE (cinq niveaux) ; ``calibration_applicable`` : au moins une
    calibration applicable au setup de la séance ; ``artifact`` : ≥1 annotation
    « artefact » — le backend MARQUE, n'exclut pas (l'exclusion de la courbe est
    une règle d'affichage).
    """

    session_id = serializers.UUIDField(read_only=True)
    date = serializers.DateField(read_only=True)
    value = serializers.FloatField(read_only=True)
    exercise_name = serializers.CharField(allow_null=True, read_only=True)
    setup_declared = serializers.BooleanField(read_only=True)
    setup_name = serializers.CharField(allow_null=True, read_only=True)
    setup_version = serializers.IntegerField(allow_null=True, read_only=True)
    calibration_applicable = serializers.BooleanField(read_only=True)
    comparability_level = serializers.ChoiceField(choices=COMPARABILITY_LEVELS, read_only=True)
    artifact = serializers.BooleanField(read_only=True)


class AthleteProgressSerializer(serializers.Serializer):
    """Réponse de ``GET /athletes/{id}/progress/`` (feature 12).

    Un point par séance terminée de la période ayant un run réussi courant et
    une valeur calculable (moyenne des résultats de portée ``window`` pour
    l'indicateur, tri chronologique croissant) — pas de point à 0 ni null.
    ``caveats`` stables : ``mixed_comparability_levels``,
    ``baseline_setup_not_declared``, ``artifact_sessions_present``.
    """

    metric = serializers.CharField(read_only=True)
    exercise = serializers.UUIDField(allow_null=True, read_only=True)
    period = AthleteProgressPeriodSerializer(read_only=True)
    baseline = AthleteProgressBaselineSerializer(allow_null=True, read_only=True)
    points = AthleteProgressPointSerializer(many=True, read_only=True)
    caveats = serializers.ListField(child=serializers.CharField(), read_only=True)


class AthleteBalancePeriodSerializer(serializers.Serializer):
    """Période effective (défaut : 30 derniers jours)."""

    start = serializers.DateField(read_only=True)
    end = serializers.DateField(read_only=True)


class AthleteBalanceSidesSerializer(serializers.Serializer):
    """Moyennes par côté — ``null`` si le côté n'a pas été mesuré."""

    left = serializers.FloatField(allow_null=True, read_only=True)
    right = serializers.FloatField(allow_null=True, read_only=True)


class AthleteBalanceMuscleSerializer(serializers.Serializer):
    """Agrégat d'un muscle sur la période : valeur, moyennes par côté, asymétrie.

    ``asymmetry_pct`` = |L−R|/max(L,R)*100 arrondi à 1 décimale (``null`` sauf si
    les deux côtés sont mesurés ; 0.0 si les deux moyennes sont nulles).
    ``session_count`` : séances de la période avec ≥1 mesure du muscle.
    Valeurs flottantes BRUTES — le frontend formate.
    """

    code = serializers.CharField(read_only=True)
    name = serializers.CharField(read_only=True)
    group_code = serializers.CharField(read_only=True)
    group_name = serializers.CharField(read_only=True)
    value = serializers.FloatField(read_only=True)
    sides = AthleteBalanceSidesSerializer(read_only=True)
    asymmetry_pct = serializers.FloatField(allow_null=True, read_only=True)
    session_count = serializers.IntegerField(read_only=True)


class AthleteBalanceSidesCoveredSerializer(serializers.Serializer):
    """Côtés effectivement couverts par les mesures de la période."""

    left = serializers.BooleanField(read_only=True)
    right = serializers.BooleanField(read_only=True)


class AthleteBalanceConditionsSerializer(serializers.Serializer):
    """CONDITIONS de mesure — toujours renvoyées avec l'équilibre.

    ``mvc_calibration_applicable`` : chaque setup distinct de la période porte au
    moins une calibration MVC applicable couvrant les DEUX côtés (restreinte aux
    muscles du groupe demandé s'il y en a un). ``comparable`` n'est vrai que si
    TOUTES ces conditions sont réunies — sinon le frontend présente les réserves
    et ne formule aucune conclusion.
    """

    setup_declared = serializers.BooleanField(read_only=True)
    setup_detailed = serializers.BooleanField(read_only=True)
    mvc_calibration_applicable = serializers.BooleanField(read_only=True)
    sides_covered = AthleteBalanceSidesCoveredSerializer(read_only=True)


class AthleteBalanceSerializer(serializers.Serializer):
    """Réponse de ``GET /athletes/{id}/balance/`` (feature 12).

    Moyennes par muscle et par côté sur la période (défaut : 30 derniers jours),
    mêmes règles d'agrégation que le bloc ``muscles`` du tableau de bord.
    Période sans séance : ``muscles`` vide, conditions fausses, aucun caveat —
    l'état « pas assez de données » est porté par ``session_count``.
    ``caveats`` stables : ``no_setup_declared``, ``setup_not_detailed``,
    ``no_mvc_calibration``, ``one_side_only``.
    """

    metric = serializers.CharField(read_only=True)
    group = serializers.CharField(allow_null=True, read_only=True)
    period = AthleteBalancePeriodSerializer(read_only=True)
    session_count = serializers.IntegerField(read_only=True)
    muscles = AthleteBalanceMuscleSerializer(many=True, read_only=True)
    conditions = AthleteBalanceConditionsSerializer(read_only=True)
    comparable = serializers.BooleanField(read_only=True)
    caveats = serializers.ListField(child=serializers.CharField(), read_only=True)
