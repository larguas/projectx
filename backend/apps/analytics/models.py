"""Modèles de la feature 09 (app ``analytics``).

Traçabilité des résultats (décision n°6 de ``docs/00-index.md``) : chaque
passage du pipeline est un ``AnalysisRun`` qui enregistre SON contexte —
version d'algorithme, paramètres utilisés, résumé des entrées (fréquence,
modèles de capteurs, calibration, version du protocole). Un retraitement crée
un NOUVEAU run ; les anciens sont conservés, jamais supprimés.

- ``AnalysisRun`` : un passage du pipeline sur une séance (statut, paramètres,
  résumé des entrées, erreur, origine auto/user, épinglage).
- ``AnalyticsResult`` : un indicateur produit par un run (métrique + portée
  session/fenêtre/répétition + valeur scalaire et/ou structure JSON).
- ``ProcessedFile`` : référence d'une série volumineuse stockée en fichier
  (``processed/{session_id}/{run_id}/...``) plutôt qu'en JSON.
- ``ReprocessJob`` : un retraitement en masse (critères, compteurs, reprise).
"""

from django.conf import settings
from django.db import models

from core.models import TimestampedModel, UUIDModel


class AnalysisRun(TimestampedModel, UUIDModel):
    """Un passage du pipeline d'analyse sur une séance.

    ``status`` suit le cycle ``pending → running → succeeded|failed`` (la tâche
    Celery ``analytics.run_analysis`` est idempotente : un run déjà ``succeeded``
    n'est jamais rejoué). ``input_summary`` fige le contexte d'entrée au moment
    du traitement (fréquence, modèles de capteurs, calibration appliquée,
    version du protocole, alignement multi-appareils, caveats) — c'est la base
    de la comparabilité des résultats.

    ``is_pinned`` : le run épinglé reste le « dernier run » affiché par l'API
    tant qu'aucune action explicite ne change d'épingle — les retraitements en
    masse n'altèrent pas des résultats déjà communiqués.
    """

    class Status(models.TextChoices):
        PENDING = "pending", "En attente"
        RUNNING = "running", "En cours"
        SUCCEEDED = "succeeded", "Réussi"
        FAILED = "failed", "Échoué"

    class TriggeredBy(models.TextChoices):
        AUTO = "auto", "Automatique (fin de séance)"
        USER = "user", "Manuel (API / retraitement en masse)"

    session = models.ForeignKey(
        "training_sessions.Session",
        verbose_name="séance",
        on_delete=models.PROTECT,
        related_name="analysis_runs",
    )
    status = models.CharField(
        "statut", max_length=10, choices=Status.choices, default=Status.PENDING
    )
    algorithm_version = models.CharField("version d'algorithme", max_length=50)
    params = models.JSONField(
        "paramètres de traitement",
        default=dict,
        help_text="JSON : champs du moteur (ProcessingParams) + clé optionnelle "
        "`calibration` (fenêtre MVC).",
    )
    input_summary = models.JSONField(
        "résumé des entrées",
        default=dict,
        help_text=(
            "JSON : sample_rate par type, modèles de capteurs, calibration "
            "appliquée, version du protocole, alignement multi-appareils, caveats."
        ),
    )
    started_at = models.DateTimeField("démarré le", null=True, blank=True)
    finished_at = models.DateTimeField("terminé le", null=True, blank=True)
    error = models.TextField("erreur", blank=True)
    triggered_by = models.CharField(
        "déclenchement", max_length=8, choices=TriggeredBy.choices, default=TriggeredBy.AUTO
    )
    is_pinned = models.BooleanField(
        "épinglé",
        default=False,
        help_text=(
            "Le run épinglé reste le « dernier run » affiché par l'API tant qu'aucune "
            "action explicite ne change d'épingle."
        ),
    )
    reprocess_job = models.ForeignKey(
        "analytics.ReprocessJob",
        verbose_name="retraitement en masse",
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="runs",
    )

    class Meta:
        verbose_name = "run d'analyse"
        verbose_name_plural = "runs d'analyse"
        ordering = ("-created_at",)

    @property
    def is_terminal(self) -> bool:
        """État terminal (succeeded / failed) : le run ne sera plus rejoué."""
        return self.status in (self.Status.SUCCEEDED, self.Status.FAILED)

    def __str__(self) -> str:
        return f"Run {self.pk} — {self.session_id} ({self.status})"


class AnalyticsResult(UUIDModel):
    """Un indicateur produit par un run.

    ``channel_id`` : numéro de canal du capteur (comme
    ``training_sessions.SessionChannel.channel_id``) ; NULL pour les résultats
    globaux (qualité, répétitions IMU…). ``scope`` : portée temporelle de la
    valeur — ``session`` (agrégat), ``window`` (série par fenêtre dans
    ``result.series``) ou ``repetition`` (une ligne par répétition annotée).

    Les séries volumineuses ne vivent PAS ici : elles sont stockées en fichier
    (``ProcessedFile``) et référencées dans ``result``.
    """

    class Scope(models.TextChoices):
        SESSION = "session", "Séance (agrégat global)"
        WINDOW = "window", "Fenêtre (série temporelle)"
        REPETITION = "repetition", "Répétition"

    run = models.ForeignKey(
        AnalysisRun,
        verbose_name="run",
        on_delete=models.CASCADE,
        related_name="results",
    )
    channel_id = models.PositiveIntegerField("canal du capteur", null=True, blank=True)
    metric = models.CharField(
        "métrique",
        max_length=64,
        help_text="Ex. rms, median_freq, repetition_count, quality_score.",
    )
    scope = models.CharField("portée", max_length=12, choices=Scope.choices)
    value = models.FloatField(
        "valeur (scalaire)",
        null=True,
        blank=True,
        help_text="Moyenne NaN-safe de la série pour ``scope=window`` ; NULL si non applicable.",
    )
    result = models.JSONField(
        "résultat (séries/structures)",
        default=dict,
        help_text="JSON : séries par fenêtre, structures du moteur, références de fichiers.",
    )
    window_start = models.FloatField("début de fenêtre (s)", null=True, blank=True)
    window_end = models.FloatField("fin de fenêtre (s)", null=True, blank=True)

    class Meta:
        verbose_name = "résultat d'analyse"
        verbose_name_plural = "résultats d'analyse"
        ordering = ("metric", "channel_id", "window_start")


class ProcessedFile(UUIDModel):
    """Série volumineuse produite par un run, stockée en fichier.

    Agencement ``processed/{session_id}/{run_id}/{kind}.npz`` sous la racine de
    stockage des signaux (même racine que les fichiers bruts, sous-répertoire
    dédié) ; le format est celui de
    ``apps.signal_processing.engine.types.FeatureResult.save_npz`` (relecture
    via ``FeatureResult.load_npz``). Un seul fichier par ``(run, kind)``.
    """

    run = models.ForeignKey(
        AnalysisRun,
        verbose_name="run",
        on_delete=models.CASCADE,
        related_name="processed_files",
    )
    kind = models.CharField(
        "type de série",
        max_length=32,
        help_text="Ex. filtered, envelope, accel_norm, angular_speed.",
    )
    storage_path = models.CharField("clé de stockage (relative)", max_length=500)
    size_bytes = models.BigIntegerField("taille (octets)", default=0)

    class Meta:
        verbose_name = "fichier traité"
        verbose_name_plural = "fichiers traités"
        ordering = ("run", "kind")
        constraints = [
            models.UniqueConstraint(
                fields=("run", "kind"), name="unique_processed_file_per_run_kind"
            )
        ]

    def __str__(self) -> str:
        return f"{self.run_id} / {self.kind}"


class ReprocessJob(TimestampedModel, UUIDModel):
    """Un retraitement en masse (feature 09 — revue de roadmap).

    ``criteria`` fige la sélection (version d'algorithme, période, athlète,
    type de séance) ; les runs créés pour le job sont liés via
    ``AnalysisRun.reprocess_job``. Les compteurs sont incrémentés atomiquement
    par la tâche (dispatch à la création / reprise, succès/échec à la fin de
    chaque run). Reprise après interruption : relancer le job ré-expédie les
    runs encore ``pending`` (la tâche est idempotente).
    """

    class Status(models.TextChoices):
        RUNNING = "running", "En cours"
        COMPLETED = "completed", "Terminé"
        FAILED = "failed", "Échoué"

    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        verbose_name="demandeur",
        on_delete=models.CASCADE,
        related_name="reprocess_jobs",
    )
    criteria = models.JSONField("critères de sélection", default=dict)
    status = models.CharField(
        "statut", max_length=10, choices=Status.choices, default=Status.RUNNING
    )
    total = models.PositiveIntegerField("séances sélectionnées", default=0)
    dispatched = models.PositiveIntegerField("runs expédiés", default=0)
    succeeded = models.PositiveIntegerField("runs réussis", default=0)
    failed = models.PositiveIntegerField("runs échoués", default=0)
    batch_size = models.PositiveIntegerField("taille de lot", default=50)

    class Meta:
        verbose_name = "retraitement en masse"
        verbose_name_plural = "retraitements en masse"
        ordering = ("-created_at",)

    def __str__(self) -> str:
        return f"Reprocess {self.pk} — {self.total} séances ({self.status})"
