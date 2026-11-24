"""Routes de la feature 11 (app ``imports``) : ``/api/v1/reports/``.

- ``GET /?athlete_id=`` : liste paginée des rapports d'un sportif — paramètre
  requis ; athlète inconnu ou non couvert par un accès ``reports:read`` → 404
  indistinct ;
- ``GET /{id}/`` : détail d'un rapport lisible au scope ``reports:read`` sur
  l'athlète de la séance (sinon 404 indistinct) ;
- ``GET /{id}/download/`` : téléchargement du fichier généré (même permission ;
  404 si le rapport n'est pas ``completed``).

La création vit sous la séance (``POST /sessions/{pk}/reports/``, hôte :
``apps.sessions.urls``) — même convention que les routes imbriquées 05b/06/07.
"""

from django.urls import path

from apps.imports import views

urlpatterns = [
    path("", views.ReportListView.as_view(), name="reports_list"),
    path("<uuid:pk>/", views.ReportDetailView.as_view(), name="reports_detail"),
    path(
        "<uuid:pk>/download/",
        views.ReportDownloadView.as_view(),
        name="reports_download",
    ),
]
