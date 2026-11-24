"""Routes de la feature 11 (app ``imports``) : ``/api/v1/imports/``.

- ``GET /format/`` : spécification du format CSV v1 (auth) ;
- ``POST /`` : création d'un job d'import (multipart, auth) ;
- ``GET /{id}/`` : détail d'un job visible (créateur ou ``sessions:read`` sur
  l'athlète du job — sinon 404 indistinct) ;
- ``GET /{id}/errors/`` : téléchargement CSV du rapport d'erreurs (idem).
"""

from django.urls import path

from apps.imports import views

urlpatterns = [
    path("format/", views.ImportFormatView.as_view(), name="imports_format"),
    path("", views.ImportCreateView.as_view(), name="imports_create"),
    path("<uuid:pk>/", views.ImportDetailView.as_view(), name="imports_detail"),
    path(
        "<uuid:pk>/errors/",
        views.ImportErrorDownloadView.as_view(),
        name="imports_errors_download",
    ),
]
