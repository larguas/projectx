from django.apps import AppConfig


class NotificationsConfig(AppConfig):
    """Feature 10 : temps réel WebSocket et centre de notifications."""

    default_auto_field = "django.db.models.BigAutoField"
    name = "apps.notifications"
    label = "notifications"
    verbose_name = "Notifications et temps réel"
