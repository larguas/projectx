"""Services de la feature 17 : mensurations corporelles.

Toute la logique métier vit ici (vues fines) — même organisation que
``apps.bodyweight.services`` (feature 15) :

- CRUD des séances (``create_entry`` / ``update_entry`` / ``delete_entry``) :
  une séance par jour (409 ``entry_exists``), jamais de date future, valeurs
  écrites dans la même transaction que la séance ; ``update_entry`` avec
  ``values`` REMPLACE complète les valeurs de la séance ;
- lecture : ``progress_summary`` (séries par point du catalogue, dernière
  valeur, écart vs séance précédente, compteur de séances) — tous les
  calculs sont serveur, le frontend affiche sans recalculer.

Les erreurs métier passent par ``BodyMeasurementsServiceError`` (code stable +
message) ; les vues les mapent vers le format d'erreur unique.
"""

from __future__ import annotations

import structlog
from django.db import transaction
from django.utils import timezone

from apps.bodymeasurements.models import MeasurementEntry, MeasurementValue
from apps.bodymeasurements.sites import sorted_codes

logger = structlog.get_logger(__name__)


class BodyMeasurementsServiceError(Exception):
    """Erreur métier du suivi des mensurations (code stable + message)."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


# ---------------------------------------------------------------------------
# Séances


def _check_not_future(measured_on) -> None:
    if measured_on > timezone.localdate():
        raise BodyMeasurementsServiceError(
            "validation_error",
            "La date des mensurations ne peut pas être dans le futur.",
        )


def _values_payload(values: list[dict]) -> list[MeasurementValue]:
    """Construit les lignes ``MeasurementValue`` (non persistées) d'une liste."""
    return [
        MeasurementValue(entry=None, site_code=item["site_code"], value_cm=item["value_cm"])
        for item in values
    ]


def create_entry(profile, *, measured_on=None, notes: str = "", values: list[dict]):
    """Enregistre une séance de mensurations (séance + valeurs, atomique)."""
    measured_on = measured_on or timezone.localdate()
    _check_not_future(measured_on)
    if MeasurementEntry.objects.filter(athlete=profile, measured_on=measured_on).exists():
        raise BodyMeasurementsServiceError(
            "entry_exists",
            "Une séance de mensurations existe déjà pour cette date — modifiez-la depuis l'historique.",
        )
    with transaction.atomic():
        entry = MeasurementEntry.objects.create(
            athlete=profile, measured_on=measured_on, notes=notes
        )
        rows = _values_payload(values)
        for row in rows:
            row.entry = entry
        MeasurementValue.objects.bulk_create(rows)
    logger.info(
        "bodymeasurements.entry_created",
        athlete_id=str(profile.pk),
        measured_on=measured_on.isoformat(),
        n_values=len(rows),
    )
    return entry


def update_entry(entry, *, measured_on=None, notes=None, values=None):
    """Met à jour une séance (champs optionnels) ; ``values`` remplace tout."""
    with transaction.atomic():
        if measured_on is not None:
            _check_not_future(measured_on)
            clash = (
                MeasurementEntry.objects.filter(athlete=entry.athlete, measured_on=measured_on)
                .exclude(pk=entry.pk)
                .exists()
            )
            if clash:
                raise BodyMeasurementsServiceError(
                    "entry_exists",
                    "Une séance de mensurations existe déjà pour cette date — modifiez-la depuis l'historique.",
                )
            entry.measured_on = measured_on
        if notes is not None:
            entry.notes = notes
        entry.save()
        if values is not None:
            entry.values.all().delete()
            rows = _values_payload(values)
            for row in rows:
                row.entry = entry
            MeasurementValue.objects.bulk_create(rows)
    return entry


def delete_entry(entry) -> None:
    """Supprime une séance (les valeurs partent en cascade)."""
    athlete = entry.athlete
    entry.delete()
    logger.info("bodymeasurements.entry_deleted", athlete_id=str(athlete.pk))


# ---------------------------------------------------------------------------
# Progression


def progress_summary(profile) -> dict:
    """Synthèse de suivi : séries par point, dernière valeur, écart, compteur.

    - ``sites`` : uniquement les points AYANT des données, dans l'ordre du
      catalogue ; chaque série porte ses points (date + cm, du plus ancien au
      plus récent), ``latest_cm``/``latest_on`` (dernière séance mesurée le
      point), ``delta_cm`` (dernière − avant-dernière, ``None`` sous deux
      séances) et ``sessions`` ;
    - ``session_count`` / ``last_measured_on`` : portée globale (toutes
      séances, même partielles).
    """
    entries = (
        MeasurementEntry.objects.filter(athlete=profile)
        .prefetch_related("values")
        .order_by("measured_on", "created_at")
    )
    series: dict[str, list[tuple]] = {}
    session_count = 0
    last_measured_on = None
    for entry in entries:
        session_count += 1
        last_measured_on = entry.measured_on
        for value in entry.values.all():
            series.setdefault(value.site_code, []).append((entry.measured_on, value.value_cm))

    sites = []
    for code in sorted_codes():
        points = series.get(code)
        if not points:
            continue
        latest_on, latest_cm = points[-1]
        delta_cm = latest_cm - points[-2][1] if len(points) >= 2 else None
        sites.append(
            {
                "site_code": code,
                "points": [{"date": day, "value_cm": value} for day, value in points],
                "latest_cm": latest_cm,
                "latest_on": latest_on,
                "delta_cm": delta_cm,
                "sessions": len(points),
            }
        )
    return {
        "session_count": session_count,
        "last_measured_on": last_measured_on,
        "sites": sites,
    }
