"""Routes de la feature 03 : ``/api/v1/athletes/``.

Les routes imbriquées ``setups/current/`` et ``calibrations/`` (feature 05b)
pointent vers les vues de l'app ``setups`` — qui possède la ressource ;
``sessions/suggested-setup/`` (feature 06) pointe vers l'app ``sessions``.
"""

from django.urls import path

from apps.analytics import views as analytics_views
from apps.athletes import views
from apps.bodymeasurements import views as bodymeasurements_views
from apps.bodyweight import views as bodyweight_views
from apps.sessions import views as sessions_views
from apps.setups import views as setups_views

urlpatterns = [
    path("", views.AthleteListView.as_view(), name="athletes_list"),
    path("<uuid:pk>/", views.AthleteDetailView.as_view(), name="athletes_detail"),
    # Feature 13 : synthèse du tableau de bord (vue de l'app ``athletes``).
    path(
        "<uuid:athlete_pk>/summary/",
        views.AthleteSummaryView.as_view(),
        name="athletes_summary",
    ),
    path(
        "<uuid:athlete_pk>/setups/current/",
        setups_views.AthleteCurrentSetupsView.as_view(),
        name="athletes_setups_current",
    ),
    path(
        "<uuid:athlete_pk>/calibrations/",
        setups_views.AthleteCalibrationsView.as_view(),
        name="athletes_calibrations_list",
    ),
    path(
        "<uuid:athlete_pk>/sessions/suggested-setup/",
        sessions_views.AthleteSuggestedSetupView.as_view(),
        name="athletes_sessions_suggested_setup",
    ),
    # Feature 09 : comparabilité de deux séances (vue de l'app ``analytics``).
    path(
        "<uuid:athlete_pk>/comparability/",
        analytics_views.AthleteComparabilityView.as_view(),
        name="athletes_comparability",
    ),
    # Feature 12 : progression et équilibre G/D (vues de l'app ``analytics``).
    path(
        "<uuid:athlete_pk>/progress/",
        analytics_views.AthleteProgressView.as_view(),
        name="athletes_progress",
    ),
    path(
        "<uuid:athlete_pk>/balance/",
        analytics_views.AthleteBalanceView.as_view(),
        name="athletes_balance",
    ),
    # Feature 15 : suivi du poids de corps (vues de l'app ``bodyweight``).
    path(
        "<uuid:athlete_pk>/body-weight/",
        bodyweight_views.BodyWeightEntryListView.as_view(),
        name="bodyweight_entries",
    ),
    path(
        "<uuid:athlete_pk>/body-weight/plan/",
        bodyweight_views.BodyWeightPlanView.as_view(),
        name="bodyweight_plan",
    ),
    path(
        "<uuid:athlete_pk>/body-weight/progress/",
        bodyweight_views.BodyWeightProgressView.as_view(),
        name="bodyweight_progress",
    ),
    path(
        "<uuid:athlete_pk>/body-weight/<uuid:pk>/",
        bodyweight_views.BodyWeightEntryDetailView.as_view(),
        name="bodyweight_entry_detail",
    ),
    # Feature 17 : mensurations corporelles (vues de l'app ``bodymeasurements``).
    path(
        "<uuid:athlete_pk>/body-measurements/",
        bodymeasurements_views.MeasurementEntryListView.as_view(),
        name="bodymeasurements_entries",
    ),
    path(
        "<uuid:athlete_pk>/body-measurements/sites/",
        bodymeasurements_views.MeasurementSiteListView.as_view(),
        name="bodymeasurements_sites",
    ),
    path(
        "<uuid:athlete_pk>/body-measurements/progress/",
        bodymeasurements_views.MeasurementProgressView.as_view(),
        name="bodymeasurements_progress",
    ),
    path(
        "<uuid:athlete_pk>/body-measurements/<uuid:pk>/",
        bodymeasurements_views.MeasurementEntryDetailView.as_view(),
        name="bodymeasurements_entry_detail",
    ),
]
