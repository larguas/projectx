"""Routes de la feature 06 : ``/api/v1/sessions/``.

La route imbriquée ``/athletes/{id}/sessions/suggested-setup/`` vit dans les
urls de l'app hôte ``athletes`` (même vue, app ``sessions``) — même convention
que les routes imbriquées 05b. Les routes d'ingestion de la feature 07
(``data/``, ``ingestion/``, ``raw-files/``) vivent ici : la ressource est dans
l'app ``measurements``, l'hôte est ``sessions`` (la route publique
``GET /api/v1/protocol/`` est montée dans ``config.urls``).
"""

from django.urls import path

from apps.measurements import views as measurements_views
from apps.sessions import views

urlpatterns = [
    path("", views.SessionListView.as_view(), name="sessions_list"),
    path("<uuid:pk>/", views.SessionDetailView.as_view(), name="sessions_detail"),
    path("<uuid:pk>/start/", views.SessionStartView.as_view(), name="sessions_start"),
    path("<uuid:pk>/complete/", views.SessionCompleteView.as_view(), name="sessions_complete"),
    path("<uuid:pk>/cancel/", views.SessionCancelView.as_view(), name="sessions_cancel"),
    path(
        "<uuid:pk>/channels/",
        views.SessionChannelListUpdateView.as_view(),
        name="sessions_channels",
    ),
    path(
        "<uuid:pk>/devices/",
        views.SessionDeviceListUpdateView.as_view(),
        name="sessions_devices",
    ),
    path(
        "<uuid:pk>/annotations/",
        views.SessionAnnotationListView.as_view(),
        name="sessions_annotations_list",
    ),
    path(
        "<uuid:pk>/annotations/<uuid:aid>/",
        views.SessionAnnotationDetailView.as_view(),
        name="sessions_annotations_detail",
    ),
    # Feature 07 : ingestion (vues de l'app ``measurements``, même convention
    # de routes imbriquées que les features 05b/06).
    path(
        "<uuid:pk>/data/",
        measurements_views.SessionDataIngestView.as_view(),
        name="sessions_data_ingest",
    ),
    path(
        "<uuid:pk>/ingestion/",
        measurements_views.SessionIngestionStatsView.as_view(),
        name="sessions_ingestion_stats",
    ),
    path(
        "<uuid:pk>/raw-files/",
        measurements_views.SessionRawFilesView.as_view(),
        name="sessions_raw_files",
    ),
]
