"""Déclaration de l'app ``analytics`` (feature 09).

Le label par défaut ``analytics`` est libre (aucun conflit avec
``django.contrib.*``) ; la FK vers les séances pointe vers le label
``training_sessions`` (décision n°2, cf. ``apps.sessions.apps``).
"""

from django.apps import AppConfig


class AnalyticsConfig(AppConfig):
    default_auto_field = "django.db.models.BigAutoField"
    name = "apps.analytics"
    verbose_name = "Analytics (pipeline de traitement)"
