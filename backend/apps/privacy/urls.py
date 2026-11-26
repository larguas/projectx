"""Routes de la feature 14 (app ``privacy``) : ``/api/v1/privacy/``.

- ``GET /audit/`` : journal des accès au compte courant (périmètre strict,
  ``?global=1`` réservé au personnel) ;
- ``POST /export/`` : création d'un job d'export (202) ;
- ``GET /export/{id}/`` : détail du job (propriétaire seul) ;
- ``GET /export/{id}/download/`` : téléchargement du zip ;
- ``DELETE /account/`` : suppression/anonymisation du compte ;
- ``GET /consents/`` + ``POST /consents/`` : consentements.
"""

from django.urls import path

from apps.privacy import views

urlpatterns = [
    path("audit/", views.PrivacyAuditListView.as_view(), name="privacy_audit_list"),
    path("export/", views.PrivacyExportCreateView.as_view(), name="privacy_export_create"),
    path(
        "export/<uuid:pk>/", views.PrivacyExportDetailView.as_view(), name="privacy_export_detail"
    ),
    path(
        "export/<uuid:pk>/download/",
        views.PrivacyExportDownloadView.as_view(),
        name="privacy_export_download",
    ),
    path("account/", views.PrivacyAccountDeleteView.as_view(), name="privacy_account_delete"),
    path("consents/", views.PrivacyConsentsView.as_view(), name="privacy_consents"),
]
