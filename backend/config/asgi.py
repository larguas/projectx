"""Application ASGI (feature 10 — Django Channels).

Deux types de protocole :

- ``http`` : l'application Django classique (REST, admin, docs OpenAPI) ;
- ``websocket`` : les routes WebSocket de la feature 10 (``apps.notifications``),
  authentifiées par JWT passé en paramètre d'URL (``?token=<access_token>``).

Les événements ne transportent JAMAIS d'échantillons de signal — uniquement
des événements de domaine (état de séance, progression d'ingestion/analyse,
notifications, partage).
"""

import os

from channels.routing import ProtocolTypeRouter, URLRouter
from django.core.asgi import get_asgi_application
from django.urls import path

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings.development")

from apps.agent.consumers import AgentConsumer  # noqa: E402
from apps.notifications.consumers import NotificationsConsumer, SessionConsumer  # noqa: E402

application = ProtocolTypeRouter(
    {
        "http": get_asgi_application(),
        "websocket": URLRouter(
            [
                path("ws/agent/", AgentConsumer.as_asgi()),
                path("ws/notifications/", NotificationsConsumer.as_asgi()),
                path("ws/sessions/<uuid:pk>/", SessionConsumer.as_asgi()),
            ]
        ),
    }
)
