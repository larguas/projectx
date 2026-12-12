"""Modèles de la feature 15 (app ``bodyweight`` : suivi du poids de corps).

Deux modèles :

- ``WeightEntry`` : une pesée (date + masse en kg) pour un profil sportif.
  Une seule pesée par jour (contrainte d'unicité) — la journée la plus récente
  fait foi ; une correction se fait par modification, pas par doublon.
- ``WeightPlan`` : le plan de suivi personnel du sportif (un seul par profil) :
  objectif de poids, fréquence de pesée (quotidienne / hebdomadaire /
  bimensuelle / mensuelle / personnalisée) et activation des rappels.
  ``last_reminder_at`` borne la fréquence des rappels générés par la tâche
  périodique (idempotence).

Le poids est une donnée SENSIBLE : accès réservé au propriétaire du profil
(voir le docstring du package). La synchronisation de ``AthleteProfile.weight_kg``
(scalar hérité de la feature 03) depuis la dernière pesée est faite dans
``services.py`` — le profil reste la source pour les affichages existants.
"""

from decimal import Decimal

from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models

from core.models import TimestampedModel, UUIDModel

# Bornes physiologiquement plausibles (kg) — évite les erreurs de frappe
# (poids en livres, virgule mal placée…) sans jamais bloquer une morphologie.
WEIGHT_MIN_KG = Decimal("20")
WEIGHT_MAX_KG = Decimal("400")

# Fréquences de pesée prédéfinies, en jours (``custom`` : champ dédié).
FREQUENCY_DAYS = {"daily": 1, "weekly": 7, "biweekly": 14, "monthly": 30}


class WeightEntry(TimestampedModel, UUIDModel):
    """Pesée horodatée d'un sportif (une par jour au maximum)."""

    athlete = models.ForeignKey(
        "athletes.AthleteProfile",
        verbose_name="sportif",
        on_delete=models.CASCADE,
        related_name="weight_entries",
    )
    measured_on = models.DateField("date de pesée")
    weight_kg = models.DecimalField(
        "poids (kg)",
        max_digits=5,
        decimal_places=2,
        validators=[
            MinValueValidator(WEIGHT_MIN_KG, message="Le poids doit valoir au moins 20 kg."),
            MaxValueValidator(WEIGHT_MAX_KG, message="Le poids doit valoir au plus 400 kg."),
        ],
    )
    notes = models.TextField("notes", blank=True, max_length=500)

    class Meta:
        verbose_name = "pesée"
        verbose_name_plural = "pesées"
        ordering = ("-measured_on", "-created_at")
        indexes = [
            models.Index(fields=("athlete", "-measured_on"), name="bodyweight_entry_athlete_idx"),
        ]
        constraints = [
            models.UniqueConstraint(
                fields=("athlete", "measured_on"),
                name="bodyweight_entry_unique_per_day",
            ),
        ]

    def __str__(self) -> str:
        return f"Pesée {self.weight_kg} kg du {self.measured_on} ({self.athlete_id})"


class WeightPlan(TimestampedModel, UUIDModel):
    """Plan de suivi pondéral personnel d'un sportif (un par profil)."""

    class Frequency(models.TextChoices):
        DAILY = "daily", "Quotidien"
        WEEKLY = "weekly", "Hebdomadaire"
        BIWEEKLY = "biweekly", "Bimensuel"
        MONTHLY = "monthly", "Mensuel"
        CUSTOM = "custom", "Personnalisée"

    athlete = models.OneToOneField(
        "athletes.AthleteProfile",
        verbose_name="sportif",
        on_delete=models.CASCADE,
        related_name="weight_plan",
    )
    target_weight_kg = models.DecimalField(
        "poids objectif (kg)",
        max_digits=5,
        decimal_places=2,
        null=True,
        blank=True,
        validators=[
            MinValueValidator(WEIGHT_MIN_KG),
            MaxValueValidator(WEIGHT_MAX_KG),
        ],
    )
    frequency = models.CharField(
        "fréquence de pesée",
        max_length=16,
        choices=Frequency.choices,
        default=Frequency.WEEKLY,
    )
    custom_interval_days = models.PositiveIntegerField(
        "intervalle personnalisé (jours)",
        null=True,
        blank=True,
        help_text="Requis si (et seulement si) la fréquence est « custom » (1 à 180 jours).",
    )
    reminders_enabled = models.BooleanField("rappels activés", default=True)
    last_reminder_at = models.DateTimeField(
        "dernier rappel",
        null=True,
        blank=True,
        help_text="Borne d'idempotence des rappels générés par la tâche périodique.",
    )

    class Meta:
        verbose_name = "plan de suivi pondéral"
        verbose_name_plural = "plans de suivi pondéral"
        ordering = ("athlete_id",)

    def __str__(self) -> str:
        return f"Plan de suivi de {self.athlete_id} ({self.frequency})"

    @property
    def interval_days(self) -> int:
        """Intervalle de pesée en jours (fréquence prédéfinie ou personnalisée).

        ``monthly`` ≈ 30 jours (approximation documentée — pas de calendrier
        civil ici) ; ``custom`` : valeur du champ dédié (validée 1–180 au
        sérialiseur ; un plan legacy incohérent retombe sur 7 jours).
        """
        if self.frequency == self.Frequency.CUSTOM:
            return self.custom_interval_days or 7
        return FREQUENCY_DAYS.get(self.frequency, 7)
