from django.apps import AppConfig


class ImportsConfig(AppConfig):
    """Feature 11 : imports CSV et rapports de séance."""

    default_auto_field = "django.db.models.BigAutoField"
    name = "apps.imports"
    label = "imports"
    verbose_name = "Imports et rapports"
