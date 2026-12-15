import mimetypes

from django.conf import settings
from django.contrib import admin
from django.contrib.staticfiles.urls import staticfiles_urlpatterns
from django.urls import include, path
from drf_spectacular.views import SpectacularAPIView, SpectacularSwaggerView
from rest_framework.permissions import AllowAny

from apps.analytics import views as analytics_views
from apps.measurements import views as measurements_views
from core import views
from core.media import media_urlpatterns

urlpatterns = [
    # Santé du service (app, base de données, Redis).
    path("api/v1/health/", views.HealthView.as_view(), name="health"),
    # Feature 02 : authentification et profil.
    path("api/v1/auth/", include("apps.accounts.urls")),
    path("api/v1/users/", include("apps.accounts.user_urls")),
    # Feature 03 : sportifs, coachs, équipes et partage de données.
    path("api/v1/athletes/", include("apps.athletes.urls")),
    path("api/v1/coaches/", include("apps.coaches.urls")),
    path("api/v1/teams/", include("apps.teams.urls")),
    path("api/v1/access-grants/", include("apps.teams.grant_urls")),
    # Feature 04 : capteurs.
    path("api/v1/devices/", include("apps.devices.urls")),
    path("api/v1/device-models/", include("apps.devices.model_urls")),
    # Feature 05 : exercices et entraînements.
    path("api/v1/exercises/", include("apps.exercises.urls")),
    path("api/v1/muscle-groups/", include("apps.exercises.group_urls")),
    path("api/v1/muscles/", include("apps.exercises.muscle_urls")),
    path("api/v1/workouts/", include("apps.workouts.urls")),
    # Feature 05b : setups de placement et calibrations (les routes imbriquées
    # sous ``/athletes/{id}/`` et ``/muscles/{id}/`` vivent dans les url
    # modules des apps hôtes — mêmes vues, app ``setups``).
    path("api/v1/setups/", include("apps.setups.urls")),
    path("api/v1/calibrations/", include("apps.setups.calibration_urls")),
    # Feature 06 : séances d'acquisition (la route imbriquée
    # ``/athletes/{id}/sessions/suggested-setup/`` vit dans les urls de
    # l'app hôte ``athletes`` — même vue, app ``sessions``).
    path("api/v1/sessions/", include("apps.sessions.urls")),
    # Feature 07 : informations publiques du protocole (sans JWT — un client
    # peut se configurer avant d'envoyer son premier bloc).
    path(
        "api/v1/protocol/",
        measurements_views.ProtocolInfoView.as_view(),
        name="protocol_info",
    ),
    # Feature 09 : analyse — un run par identifiant (route du spec) et
    # retraitement en masse (admin : POST création, GET rapport).
    path(
        "api/v1/analytics/<uuid:pk>/",
        analytics_views.AnalysisRunDetailView.as_view(),
        name="analytics_run_detail",
    ),
    path(
        "api/v1/admin/reprocess/",
        analytics_views.AdminReprocessCreateView.as_view(),
        name="admin_reprocess_create",
    ),
    path(
        "api/v1/admin/reprocess/<uuid:pk>/",
        analytics_views.AdminReprocessReportView.as_view(),
        name="admin_reprocess_report",
    ),
    # Feature 10 : centre de notifications + temps réel (WS via asgi.py).
    path("api/v1/notifications/", include("apps.notifications.urls")),
    # Feature 11 : imports CSV (spec du format, création de job, détail et
    # rapport d'erreurs) + rapports de séance ; les routes imbriquées
    # ``reports/`` et ``exports/*.csv/`` vivent dans ``apps.sessions.urls``.
    path("api/v1/imports/", include("apps.imports.urls")),
    path("api/v1/reports/", include("apps.imports.report_urls")),
    # Feature 14 : sous-ensemble RGPD (journal d'accès, export, suppression, consentements).
    path("api/v1/privacy/", include("apps.privacy.urls")),
    # Feature 13 : abonnements et droits (plans publics + me/checkout/cancel/resume).
    path("api/v1/subscriptions/", include("apps.subscriptions.urls")),
    path("api/v1/plans/", include("apps.subscriptions.plans_urls")),
    # Feature 12 : assistant structuré (derrière AI_ASSISTANT_ENABLED — 404 si
    # désactivé ; résultats structurés uniquement, jamais de brut).
    path(
        "api/v1/assistant/",
        analytics_views.AssistantStatusView.as_view(),
        name="assistant_status",
    ),
    path(
        "api/v1/assistant/query/",
        analytics_views.AssistantQueryView.as_view(),
        name="assistant_query",
    ),
    # Feature 16 : Coach IA génératif (LLM local — derrière AI_COACH_ENABLED,
    # 404 si désactivé ; conversations/travaux/propositions côté serveur).
    path("api/v1/coach-ai/", include("apps.coach_ai.urls")),
    # Contrat OpenAPI versionné dans le repo (décision n°14) : `make schema`.
    path(
        "api/schema/",
        SpectacularAPIView.as_view(permission_classes=[AllowAny]),
        name="schema",
    ),
    path(
        "api/docs/",
        SpectacularSwaggerView.as_view(url_name="schema"),
        name="swagger-ui",
    ),
    # Admin Django (hors contrat /api/v1/ : authentification par session, pas JWT).
    path("admin/", admin.site.urls),
]

# .webp n'est pas connu de mimetypes sur certaines machines : sans enregistrement
# explicite, les images servies en dev partent en application/octet-stream.
mimetypes.add_type("image/webp", ".webp")

# Dev uniquement, jamais en production (F21 : Nginx sert statiques + médias).
# L'API tourne sous daphne (ASGI) qui n'ajoute AUCUNE route pour les fichiers
# statiques (admin CSS/JS) ni pour les médias ; la racine Django est donc
# absente — sans ces patterns, /admin/ charge son HTML mais rend tous les
# assets 404 (page cassée) et /media/ est inaccessible depuis le port 8000.
if settings.DEBUG:
    urlpatterns += staticfiles_urlpatterns()
    # ``static()`` (django.views.static.serve) ignore les requêtes Range :
    # iOS (expo-video/AVFoundation) ne sait alors pas lire les MP4 de démo
    # (« byte range length mismatch »). On sert donc /media/ via
    # core/media.py, qui répond 206 Partial Content — en production, Nginx
    # s'en charge déjà nativement (F21).
    urlpatterns += media_urlpatterns()
