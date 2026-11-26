"""Modèles de la feature 14 (app ``privacy``) — sous-ensemble RGPD.

- ``PrivacyExport`` : un job d'export des données personnelles de l'utilisateur
  (zip manifestes + JSON) — généré asynchronement par la task Celery
  ``privacy.generate_export``. Le modèle reste ``PROTECT`` sur l'utilisateur :
  le job n'est jamais supprimé (il constitue la trace de l'export).
- ``Consent`` : un consentement édite de l'utilisateur (``terms`` / ``privacy``),
  un seul par document (contrainte unique). Un consentement est « accepté » à
  une version donnée ; le ré-acceptation met à jour ``version`` /
  ``accepted_at`` / ``ip`` / ``user_agent`` — jamais de doublon.

Contraintes de périmètre (non forcées en base) : un utilisateur ne voit QUE ses
propres exports et ses propres consentements — l'isolation est faite dans les
vues/services via ``request.user``.
"""

from django.conf import settings
from django.db import models

from core.models import TimestampedModel, UUIDModel


class PrivacyExport(TimestampedModel, UUIDModel):
    """Job d'export des données personnelles (task Celery asynchrone)."""

    class Status(models.TextChoices):
        PENDING = "pending", "En attente"  # créé, en file
        PROCESSING = "processing", "En cours"  # task en cours
        COMPLETED = "completed", "Terminé"  # zip écrit dans le stockage
        FAILED = "failed", "Échoué"

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        verbose_name="utilisateur",
        on_delete=models.PROTECT,
        related_name="privacy_exports",
    )
    status = models.CharField(
        "statut", max_length=12, choices=Status.choices, default=Status.PENDING
    )
    include_audit = models.BooleanField(
        "inclure l'audit",
        default=False,
        help_text="Inclut le journal d'accès visible dans le zip exporté.",
    )
    file = models.FileField("fichier exporté", upload_to="exports/%Y/%m/", null=True, blank=True)
    error = models.TextField("erreur", blank=True, help_text="Erreur lisible si l'export a échoué.")
    started_at = models.DateTimeField("démarré le", null=True, blank=True)
    finished_at = models.DateTimeField("terminé le", null=True, blank=True)

    class Meta:
        verbose_name = "export RGPD"
        verbose_name_plural = "exports RGPD"
        ordering = ("-created_at",)

    def __str__(self) -> str:
        return f"Export {self.pk} — {self.status}"


class Consent(UUIDModel):
    """Consentement d'un utilisateur pour un document légal (terms / privacy).

    Un seul consentement par ``(user, document)`` (contrainte unique partielle).
    Le champ ``accepted_at`` est le timestamp de la DERNIÈRE acceptation/modification
    (la ré-acceptation ne duplique pas la ligne). Pas de ``updated_at`` : l'historique
    d'acceptation tient en ``created_at`` + ``accepted_at``.
    """

    class Document(models.TextChoices):
        TERMS = "terms", "Conditions d'utilisation"
        PRIVACY = "privacy", "Politique de confidentialité"

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        verbose_name="utilisateur",
        on_delete=models.CASCADE,
        related_name="legal_consents",
    )
    document = models.CharField("document", max_length=20, choices=Document.choices)
    version = models.CharField("version", max_length=20)
    accepted_at = models.DateTimeField("accepté le")
    ip = models.GenericIPAddressField("adresse IP", null=True, blank=True)
    user_agent = models.CharField("user agent", max_length=512, blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        verbose_name = "consentement"
        verbose_name_plural = "consentements"
        constraints = [
            models.UniqueConstraint(
                fields=("user", "document"),
                name="unique_consent_per_user_document",
            )
        ]
        ordering = ("document",)

    def __str__(self) -> str:
        return f"Consentement {self.document} v{self.version} — {self.user}"
