"""Modèles de la feature 17 (app ``bodymeasurements`` : mensurations corporelles).

Deux modèles, même esprit que ``apps.bodyweight`` (feature 15) :

- ``MeasurementEntry`` : une SÉANCE de mensurations (date + notes) pour un
  profil sportif — une séance par jour au maximum (contrainte d'unicité, même
  règle que la pesée) ; une correction se fait par modification, pas par
  doublon.
- ``MeasurementValue`` : une valeur (tour de mètre en cm) pour UN point du
  catalogue (``sites.py``) dans une séance. Normalisé (une ligne par point et
  par côté) plutôt qu'en JSON : requêtes par point propres pour les courbes de
  suivi, séances partielles naturelles (on n'a pas mesuré tous les points),
  contrainte d'unicité par (séance, point, côté), export RGPD simple.

Les points BILATÉRAUX (membres : bras, jambes) portent une valeur PAR CÔTÉ
(``side`` = ``left``/``right`` — chaque côté a sa propre courbe de suivi) ;
les points du tronc ont une valeur unique (``side`` vide).

``site_code`` et ``side`` ne portent PAS de validation au niveau modèle : le
catalogue est une constante de code qui évolue sans migration — la validation
des codes, des côtés et de la cohérence bilatéral/tronc se fait au sérialiseur
(source : ``sites.py``). Aucune borne de valeur n'est appliquée : la seule
limite est la précision de stockage de ``value_cm``.

Les mensurations sont une donnée SENSIBLE (comme le poids) : accès réservé au
propriétaire du profil (404 sinon — voir ``views._owned_profile``).
"""

from django.db import models

from core.models import TimestampedModel, UUIDModel

#: Côtés d'une valeur bilatérale (miroir de ``sites.SIDES``).
SIDE_CHOICES = (
    ("left", "gauche"),
    ("right", "droit"),
)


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
    """Tour de mètre (cm) d'un point du catalogue dans une séance.

    Un point bilatéral (membre) porte une valeur PAR CÔTÉ : ``side`` vaut
    ``left`` ou ``right``. Les points du tronc ont une valeur unique :
    ``side`` reste vide.
    """

    entry = models.ForeignKey(
        MeasurementEntry,
        verbose_name="séance",
        on_delete=models.CASCADE,
        related_name="values",
    )
    #: Code d'un point du catalogue (``sites.MEASUREMENT_SITES``) — validé au
    #: sérialiseur (choices dynamiques volontairement absentes du modèle).
    site_code = models.CharField("point de mesure", max_length=32)
    #: Côté d'une valeur bilatérale (``left``/``right``) — vide pour les
    #: points du tronc. Validé au sérialiseur (cohérence avec le catalogue).
    side = models.CharField("côté", max_length=5, choices=SIDE_CHOICES, blank=True, default="")
    value_cm = models.DecimalField("valeur (cm)", max_digits=5, decimal_places=1)

    class Meta:
        verbose_name = "mensuration"
        verbose_name_plural = "mensurations"
        ordering = ("site_code", "side")
        constraints = [
            models.UniqueConstraint(
                fields=("entry", "site_code", "side"),
                name="bodymeasurement_value_unique_per_site_side",
            ),
        ]

    def __str__(self) -> str:
        suffix = f" ({self.side})" if self.side else ""
        return f"{self.site_code}{suffix} = {self.value_cm} cm (séance {self.entry_id})"
