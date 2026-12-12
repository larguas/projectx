from django.apps import AppConfig


class BodyWeightConfig(AppConfig):
    """Feature 15 : suivi du poids de corps (pesées, objectif, rappels)."""

    default_auto_field = "django.db.models.BigAutoField"
    name = "apps.bodyweight"
    label = "bodyweight"
    verbose_name = "Suivi du poids"
