"""Routes de la feature 06 : ``/api/v1/sessions/``.

La route imbriquée ``/athletes/{id}/sessions/suggested-setup/`` vit dans les
urls de l'app hôte ``athletes`` (même vue, app ``sessions``) — même convention
que les routes imbriquées 05b. Les routes d'ingestion de la feature 07
(``data/``, ``ingestion/``, ``raw-files/``) vivent ici : la ressource est dans
l'app ``measurements``, l'hôte est ``sessions`` (la route publique
``GET /api/v1/protocol/`` est montée dans ``config.urls``). La feature 11 y
ajoute ``reports/`` et ``exports/*.csv/`` (ressources de l'app ``imports``) ;
la liste/détail/téléchargement des rapports vit dans
``apps.imports.report_urls`` (``/api/v1/reports/``).
"""

from django.urls import path

from apps.analytics import views as analytics_views
from apps.imports import views as imports_views
from apps.measurements import views as measurements_views
from apps.sessions import views

urlpatterns = [
    path("", views.SessionListView.as_view(), name="sessions_list"),
    # DEV-ONLY (404 si DEBUG faux) : séances démo terminées/analysées pour le
    # profil du compte appelant. « simulate » n'est pas un UUID — aucun conflit
    # avec ``<uuid:pk>/`` ; la route est déclarée avant les routes imbriquées.
    path("simulate/", views.SessionSimulateView.as_view(), name="sessions_simulate"),
    path("<uuid:pk>/", views.SessionDetailView.as_view(), name="sessions_detail"),
    path("<uuid:pk>/start/", views.SessionStartView.as_view(), name="sessions_start"),
    path("<uuid:pk>/complete/", views.SessionCompleteView.as_view(), name="sessions_complete"),
    path("<uuid:pk>/cancel/", views.SessionCancelView.as_view(), name="sessions_cancel"),
    path("<uuid:pk>/pause/", views.SessionPauseView.as_view(), name="sessions_pause"),
    path("<uuid:pk>/resume/", views.SessionResumeView.as_view(), name="sessions_resume"),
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
    # Séance guidée : plan résolu, journal de séries et récapitulatif
    # « déclaré vs fait » (lecteur guidé du frontend).
    path(
        "<uuid:pk>/workout-plan/",
        views.SessionWorkoutPlanView.as_view(),
        name="sessions_workout_plan",
    ),
    path(
        "<uuid:pk>/set-logs/",
        views.SessionSetLogListView.as_view(),
        name="sessions_set_logs",
    ),
    path(
        "<uuid:pk>/set-logs/bulk/",
        views.SessionSetLogBulkView.as_view(),
        name="sessions_set_logs_bulk",
    ),
    path(
        "<uuid:pk>/set-logs/<uuid:lid>/",
        views.SessionSetLogDeleteView.as_view(),
        name="sessions_set_log_delete",
    ),
    path(
        "<uuid:pk>/workout-summary/",
        views.SessionWorkoutSummaryView.as_view(),
        name="sessions_workout_summary",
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
    # Feature 09 : analyse (vues de l'app ``analytics``, même convention de
    # routes imbriquées que les features 05b/06/07).
    path(
        "<uuid:pk>/analytics/",
        analytics_views.SessionAnalyticsView.as_view(),
        name="sessions_analytics",
    ),
    # GET : liste des runs ; POST : relance avec paramètres (même URL, une vue).
    path(
        "<uuid:pk>/analytics/runs/",
        analytics_views.SessionAnalyticsRunsView.as_view(),
        name="sessions_analytics_runs",
    ),
    # Épingle / lève l'épingle d'un run (POST épingles, DELETE dé-épingle —
    # même URL, une vue ; le run épinglé reste le « dernier run » affiché).
    path(
        "<uuid:pk>/analytics/runs/<uuid:run_id>/pin/",
        analytics_views.SessionAnalyticsRunPinView.as_view(),
        name="sessions_analytics_run_pin",
    ),
    path(
        "<uuid:pk>/signals/",
        analytics_views.SessionSignalsView.as_view(),
        name="sessions_signals",
    ),
    # Feature 12 : insights structurés (cinq types toujours présents, ordre fixe).
    path(
        "<uuid:pk>/insights/",
        analytics_views.SessionInsightsView.as_view(),
        name="sessions_insights",
    ),
    # Feature 11 : rapports de séance + exports CSV (vues de l'app ``imports``,
    # même convention de routes imbriquées que les features 05b/06/07/09).
    path(
        "<uuid:pk>/reports/",
        imports_views.SessionReportCreateView.as_view(),
        name="sessions_reports_create",
    ),
    path(
        "<uuid:pk>/exports/metrics.csv/",
        imports_views.SessionMetricsExportView.as_view(),
        name="sessions_export_metrics",
    ),
    path(
        "<uuid:pk>/exports/signals.csv/",
        imports_views.SessionSignalsExportView.as_view(),
        name="sessions_export_signals",
    ),
]
