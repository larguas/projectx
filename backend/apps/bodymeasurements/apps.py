from django.apps import AppConfig


class BodyMeasurementsConfig(AppConfig):
    """Feature 17 : mensurations corporelles (séances, points, suivi)."""

    default_auto_field = "django.db.models.BigAutoField"
    name = "apps.bodymeasurements"
    label = "bodymeasurements"
    verbose_name = "Mensurations corporelles"
