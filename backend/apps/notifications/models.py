"""Modèle de la feature 10 (app ``notifications`` : centre de notifications).

Une ``Notification`` est une ligne du centre de notifications de l'utilisateur :
texte court, type sémantique (``analysis`` / ``grant`` / ``weight_checkin``) et
une référence optionnelle vers l'objet concerné (``session`` / ``grant`` /
``bodyweight`` + ``object_id``).
Les objets pointés vivent dans les apps « hôtes » (``sessions`` / ``teams``) —
jamais de donnée de fichier ni de signal ici. ``read_at`` est ``NULL`` tant que
la notification est non lue.
"""

from django.conf import settings
from django.db import models

from core.models import TimestampedModel, UUIDModel


class Notification(TimestampedModel, UUIDModel):
    """Notification destinée à un utilisateur."""

    class Type(models.TextChoices):
        ANALYSIS = "analysis", "Analyse"
        GRANT = "grant", "Partage"
        # Feature 15 : pesée attendue selon le plan de suivi pondéral.
        WEIGHT_CHECKIN = "weight_checkin", "Pesée"

    class ObjectType(models.TextChoices):
        SESSION = "session", "Séance"
        GRANT = "grant", "Partage"
        # Feature 15 : suivi du poids de corps (``object_id`` = profil sportif).
        BODYWEIGHT = "bodyweight", "Suivi pondéral"

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        verbose_name="utilisateur",
        on_delete=models.CASCADE,
        related_name="notifications",
    )
    type = models.CharField("type", max_length=16, choices=Type.choices)
    title = models.CharField("titre", max_length=200)
    message = models.TextField("message", blank=True)
    object_type = models.CharField(
        "type d'objet", max_length=30, choices=ObjectType.choices, blank=True
    )
    object_id = models.UUIDField("identifiant d'objet", null=True, blank=True)
    read_at = models.DateTimeField("lu le", null=True, blank=True)

    class Meta:
        verbose_name = "notification"
        verbose_name_plural = "notifications"
        ordering = ("-created_at",)
        indexes = [
            models.Index(fields=("user", "-created_at"), name="notif_user_created_idx"),
            models.Index(fields=("user", "read_at"), name="notif_user_unread_idx"),
        ]

    def __str__(self) -> str:
        return f"Notification {self.pk} — {self.type} ({'lu' if self.read_at else 'non lu'})"
