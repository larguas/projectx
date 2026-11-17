"""Déclaration de l'app ``measurements`` (feature 07).

Le label par défaut ``measurements`` est libre (aucun conflit avec
``django.contrib.*`` — cf. la décision n°2 sur le label des séances).
"""

from django.apps import AppConfig


class MeasurementsConfig(AppConfig):
    default_auto_field = "django.db.models.BigAutoField"
    name = "apps.measurements"
    verbose_name = "Mesures brutes (ingestion)"
