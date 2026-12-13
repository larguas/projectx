"""Modèles de la feature 17 (app ``bodymeasurements`` : mensurations corporelles).

Deux modèles, même esprit que ``apps.bodyweight`` (feature 15) :

- ``MeasurementEntry`` : une SÉANCE de mensurations (date + notes) pour un
  profil sportif — une séance par jour au maximum (contrainte d'unicité, même
  règle que la pesée) ; une correction se fait par modification, pas par
  doublon.
- ``MeasurementValue`` : une valeur (tour de mètre en cm) pour UN point du
  catalogue (``sites.py``) dans une séance. Normalisé (une ligne par point)
  plutôt qu'en JSON : requêtes par point propres pour les courbes de suivi,
  séances partielles naturelles (on n'a pas mesuré tous les points),
  contrainte d'unicité par (séance, point), export RGPD simple.

``site_code`` ne porte PAS de ``choices`` au niveau modèle : le catalogue est
une constante de code qui évolue sans migration (les choices dynamiques
figeraient un instantané dans la migration) — la validation des codes et des
bornes PAR point se fait au sérialiseur (source : ``sites.py``).

Les mensurations sont une donnée SENSIBLE (comme le poids) : accès réservé au
propriétaire du profil (404 sinon — voir ``views._owned_profile``).
"""

from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models

from apps.bodymeasurements.sites import VALUE_MAX_CM, VALUE_MIN_CM
from core.models import TimestampedModel, UUIDModel


class MeasurementEntry(TimestampedModel, UUIDModel):
    """Séance de mensurations horodatée d'un sportif (une par jour au maximum)."""

    athlete = models.ForeignKey(
        "athletes.AthleteProfile",
        verbose_name="sportif",
        on_delete=models.CASCADE,
        related_name="measurement_entries",
    )
    measured_on = models.DateField("date des mensurations")
    notes = models.TextField("notes", blank=True, max_length=500)

    class Meta:
        verbose_name = "séance de mensurations"
        verbose_name_plural = "séances de mensurations"
        ordering = ("-measured_on", "-created_at")
        indexes = [
            models.Index(fields=("athlete", "-measured_on"), name="bodymeasurement_entry_idx"),
        ]
        constraints = [
            models.UniqueConstraint(
                fields=("athlete", "measured_on"),
                name="bodymeasurement_entry_unique_per_day",
            ),
        ]

    def __str__(self) -> str:
        return f"Mensurations du {self.measured_on} ({self.athlete_id})"


class MeasurementValue(UUIDModel):
    """Tour de mètre (cm) d'un point du catalogue dans une séance."""

    entry = models.ForeignKey(
        MeasurementEntry,
        verbose_name="séance",
        on_delete=models.CASCADE,
        related_name="values",
    )
    #: Code d'un point du catalogue (``sites.MEASUREMENT_SITES``) — validé au
    #: sérialiseur (choices dynamiques volontairement absentes du modèle).
    site_code = models.CharField("point de mesure", max_length=32)
    value_cm = models.DecimalField(
        "valeur (cm)",
        max_digits=5,
        decimal_places=1,
        validators=[
            MinValueValidator(VALUE_MIN_CM),
            MaxValueValidator(VALUE_MAX_CM),
        ],
    )

    class Meta:
        verbose_name = "mensuration"
        verbose_name_plural = "mensurations"
        ordering = ("site_code",)
        constraints = [
            models.UniqueConstraint(
                fields=("entry", "site_code"),
                name="bodymeasurement_value_unique_per_site",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.site_code} = {self.value_cm} cm (séance {self.entry_id})"
