"""Réglages de développement local (défaut via manage.py)."""

import os

# En développement : DEBUG activé par défaut, environnement Sentry "development".
os.environ.setdefault("DEBUG", "True")
os.environ.setdefault("SENTRY_ENVIRONMENT", "development")
# Assistant structuré (feature 12) : activé par défaut en local.
os.environ.setdefault("AI_ASSISTANT_ENABLED", "true")
# Coach IA (feature 16) : activé par défaut en local (point d'entrée/modelle
# via backend/.env — jamais dans le code).
os.environ.setdefault("AI_COACH_ENABLED", "true")

from config.settings.base import *  # noqa: E402,F401,F403

ALLOWED_HOSTS = ["*"]
