"""Modèles de la feature 11 (app ``imports``).

Deux modèles, un par brique de la feature :

- ``ImportJob`` : un import CSV d'échantillons — fichier d'origine, statut de
  la task Celery, séance créée et rapport d'erreurs ligne par ligne. Les
  échantillons valides rejoignent la voie d'ingestion existante (aucun
  stockage direct ici).
- ``SessionReport`` : un rapport de séance généré asynchronement
  (JSON/CSV/PDF) avec téléchargement authentifié.

Les FK inter-apps pointent vers ``"training_sessions.Session"`` (label de
l'app ``sessions``, décision n°2), ``"athletes.AthleteProfile"`` et le modèle
d'utilisateur personnalisé (feature 02).
"""

from django.conf import settings
from django.db import models

from core.models import TimestampedModel, UUIDModel


class ImportJob(TimestampedModel, UUIDModel):
    """Un job d'import CSV : le fichier d'origine et le suivi de sa task.

    Le pipeline (``imports.process_import``) crée la séance via le service
    existant puis ingère les échantillons valides par lots ; ``stats`` porte
    les compteurs, ``error_report`` le CSV des lignes rejetées et ``message``
    l'erreur lisible si le job a échoué.
    """

    class Status(models.TextChoices):
        PENDING = "pending", "En attente"  # créé, en file
        PROCESSING = "processing", "En cours"  # task en cours
        COMPLETED = (
            "completed",
            "Terminé",
        )  # séance créée + analysée (ou sans run si échec d'analyse)
        FAILED = "failed", "Échoué"

    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        verbose_name="créateur",
        on_delete=models.PROTECT,
        related_name="import_jobs",
    )
    athlete = models.ForeignKey(
        "athletes.AthleteProfile",
        verbose_name="sportif",
        on_delete=models.PROTECT,
        related_name="import_jobs",
    )
    file = models.FileField("fichier CSV d'origine", upload_to="imports/%Y/%m/")
    status = models.CharField(
        "statut", max_length=10, choices=Status.choices, default=Status.PENDING
    )
    session = models.ForeignKey(
        "training_sessions.Session",
        verbose_name="séance créée",
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="import_jobs",
    )
    error_report = models.FileField(
        "rapport d'erreurs",
        upload_to="imports/errors/",
        null=True,
        blank=True,
        help_text="CSV ligne par ligne des lignes rejetées (``line,column,value,reason``).",
    )
    stats = models.JSONField(
        "statistiques",
        default=dict,
        help_text=(
            "JSON : total_lines, valid_samples, rejected_blocks, line_errors, "
            "duration_s (+ warnings)."
        ),
    )
    file_size = models.PositiveBigIntegerField("taille du fichier (octets)")
    message = models.TextField(
        "message", blank=True, help_text="Erreur lisible si le job a échoué."
    )
    started_at = models.DateTimeField("démarré le", null=True, blank=True)
    finished_at = models.DateTimeField("terminé le", null=True, blank=True)

    class Meta:
        verbose_name = "job d'import"
        verbose_name_plural = "jobs d'import"
        ordering = ("-created_at",)

    def __str__(self) -> str:
        return f"Import {self.pk} — {self.status}"


class SessionReport(TimestampedModel, UUIDModel):
    """Un rapport de séance généré asynchronement (task Celery).

    ``file`` reste NULL tant que la génération n'est pas terminée ; le
    téléchargement est refusé (404) sinon. Le contenu est basé sur le dernier
    run ``succeeded`` de la séance (ou épinglé).
    """

    class Format(models.TextChoices):
        JSON_ = "json", "JSON"
        CSV = "csv", "CSV"
        PDF = "pdf", "PDF"

    class Status(models.TextChoices):
        PENDING = "pending", "En attente"
        PROCESSING = "processing", "En cours"
        COMPLETED = "completed", "Terminé"
        FAILED = "failed", "Échoué"

    session = models.ForeignKey(
        "training_sessions.Session",
        verbose_name="séance",
        on_delete=models.PROTECT,
        related_name="reports",
    )
    format = models.CharField("format", max_length=4, choices=Format.choices)
    status = models.CharField(
        "statut", max_length=10, choices=Status.choices, default=Status.PENDING
    )
    file = models.FileField("fichier généré", upload_to="reports/%Y/%m/", null=True, blank=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        verbose_name="créateur",
        on_delete=models.PROTECT,
        related_name="session_reports",
    )
    error = models.TextField("erreur", blank=True)
    started_at = models.DateTimeField("démarré le", null=True, blank=True)
    finished_at = models.DateTimeField("terminé le", null=True, blank=True)

    class Meta:
        verbose_name = "rapport de séance"
        verbose_name_plural = "rapports de séance"
        ordering = ("-created_at",)

    def __str__(self) -> str:
        return f"Rapport {self.pk} — {self.session_id} ({self.format})"
