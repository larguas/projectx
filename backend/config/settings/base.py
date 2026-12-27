"""Réglages communs à tous les environnements.

Toute la configuration est lue depuis les variables d'environnement
(via django-environ, fichier `.env` optionnel dans `backend/`).
Aucun secret ne doit apparaître dans ce fichier.
"""

import urllib.parse as _urllib_parse
from datetime import timedelta
from pathlib import Path

import environ
from celery.schedules import crontab

BASE_DIR = Path(__file__).resolve().parent.parent.parent

env = environ.Env()
_env_file = BASE_DIR / ".env"
if _env_file.exists():
    env.read_env(str(_env_file))

# --- Django -----------------------------------------------------------------
SECRET_KEY = env("SECRET_KEY", default="insecure-dev-key-change-me")
DEBUG = env.bool("DEBUG", default=False)
ALLOWED_HOSTS = env.list("ALLOWED_HOSTS", default=["localhost"])

INSTALLED_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    # Tierces.
    "corsheaders",
    "rest_framework",
    "rest_framework_simplejwt",
    "rest_framework_simplejwt.token_blacklist",
    "drf_spectacular",
    "django_filters",
    # Locales.
    "apps.accounts",
    "apps.athletes",
    "apps.coaches",
    "apps.teams",
    "apps.devices",
    "apps.exercises",
    "apps.setups",
    "apps.workouts",
    "apps.sessions",
    "apps.measurements",
    "apps.analytics",
    "apps.imports",
    "apps.audit",
    # Feature 14 : sous-ensemble RGPD (audit d'accès, export, suppression, consentements).
    "apps.privacy",
    # Feature 10 : temps réel WebSocket + centre de notifications.
    "apps.notifications",
    # Feature 13 : abonnements et droits.
    "apps.subscriptions",
    # Feature 15 : suivi du poids de corps (pesées, objectif, rappels).
    "apps.bodyweight",
    # Feature 17 : mensurations corporelles (séances, points de mesure, suivi).
    "apps.bodymeasurements",
    # Feature 16 : Coach IA génératif (LLM local — conversations, travaux, propositions).
    "apps.coach_ai",
]

# Utilisateur personnalisé : email comme identifiant (feature 02).
AUTH_USER_MODEL = "accounts.User"

# Politique de mots de passe (documentée dans apps/accounts/services.py) :
# minimum 10 caractères, pas de mot de passe courant, pas uniquement
# numérique, et suffisamment différent des attributs du compte (email, noms).
AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"},
    {
        "NAME": "django.contrib.auth.password_validation.MinimumLengthValidator",
        "OPTIONS": {"min_length": 10},
    },
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
]

# Durée de validité du jeton signé de réinitialisation de mot de passe
# (1 h par défaut ; le jeton devient caduc dès que le mot de passe change).
# En secondes (Django attend un entier, pas un timedelta).
PASSWORD_RESET_TIMEOUT = env.int("PASSWORD_RESET_TIMEOUT_SECONDS", default=3600)

MIDDLEWARE = [
    "corsheaders.middleware.CorsMiddleware",
    "django.middleware.security.SecurityMiddleware",
    # Doit précéder les middlewares qui loggent pour que request_id soit présent.
    "core.middleware.RequestIDMiddleware",
    # Feature 07 : politique de version du protocole (426 / dépréciation) et
    # ``server_time`` sur chaque réponse API — avant le reste pour court-circuiter
    # proprement les versions trop anciennes.
    "core.middleware.ProtocolPolicyMiddleware",
    # Feature 07 : transport gzip des blocs d'acquisition (PROTOCOL.md §2).
    "core.middleware.GzipBodyMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "config.urls"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.debug",
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]

WSGI_APPLICATION = "config.wsgi.application"
ASGI_APPLICATION = "config.asgi.application"

# --- Base de données (PostgreSQL, psycopg 3) --------------------------------
DATABASES = {
    "default": env.db("DATABASE_URL", default="postgres://emg:emg@localhost:5432/emg"),
}

# --- Redis / Celery -----------------------------------------------------------
REDIS_URL = env("REDIS_URL", default="redis://localhost:6379/0")
CELERY_BROKER_URL = env("CELERY_BROKER_URL", default="redis://localhost:6379/1")
CELERY_RESULT_BACKEND = env("CELERY_RESULT_BACKEND", default="redis://localhost:6379/2")
CELERY_TASK_ALWAYS_EAGER = env.bool("CELERY_TASK_ALWAYS_EAGER", default=False)
CELERY_TASK_EAGER_PROPAGATES = True

# --- Channels (feature 10 : WebSocket temps réel) -------------------------
# Même Redis que Celery (le worker Celery émet les événements d'analyse dans la
# même layer que celle de l'API : c'est ce qui rend le temps réel immédiat). En
# test, la layer est InMemory (les WS ne traversent pas les processus).
_channel_redis = _urllib_parse.urlparse(REDIS_URL)
CHANNEL_LAYERS = {
    "default": {
        "BACKEND": "channels_redis.core.RedisChannelLayer",
        "CONFIG": {
            "hosts": [
                {
                    "host": _channel_redis.hostname or "127.0.0.1",
                    "port": _channel_redis.port or 6379,
                    # redis-py >= 8 : ``socket_timeout`` vaut 5 s par défaut. Il entre
                    # en concurrence avec le BZPOPMIN bloquant de channels_redis
                    # (``brpop_timeout = 5``) : sans ce réglage, tout consumer WS meurt
                    # au bout de ~5 s de silence (django/channels_redis#422). Une
                    # lecture bloquante ne doit pas avoir de timeout côté client —
                    # on restaure le comportement redis-py < 8.
                    "socket_timeout": None,
                },
            ],
            "capacity": 100,
            "expiry": 60,
        },
    }
}

# Feature 09 : queues séparées — le traitement de signal (lourd, long) ne doit
# pas saturer la file des tâches courtes. ``acks_late`` + prefetch 1 : une tâche
# en cours n'est accusée qu'après exécution, donc un worker qui tombe relance
# le run (les runs sont idempotents — jamais de double résultat).
CELERY_TASK_DEFAULT_QUEUE = "default"
# Celery attend un mapping nom → kwargs de ``kombu.Queue`` (une liste de
# chaînes fait planter le worker au démarrage : 'str' object has no attribute
# 'name' dans ``celery.app.amqp``).
CELERY_TASK_QUEUES = {
    "default": {"exchange": "default", "routing_key": "default"},
    "processing": {"exchange": "processing", "routing_key": "processing"},
}
CELERY_TASK_ROUTES = {"analytics.*": {"queue": "processing"}}
CELERY_TASK_ACKS_LATE = True
CELERY_WORKER_PREFETCH_MULTIPLIER = 1
# Timeouts de tâche (les runs d'analyse peuvent être longs sur de gros signaux).
CELERY_TASK_TIME_LIMIT = env.int("CELERY_TASK_TIME_LIMIT", default=600)
CELERY_TASK_SOFT_TIME_LIMIT = env.int("CELERY_TASK_SOFT_TIME_LIMIT", default=540)

# Feature 15 : première introduction de celery-beat dans la plateforme.
# Une passe quotidienne (08:00 UTC) : les plans de suivi pondéral dont la
# pesée est due reçoivent une notification (idempotence : ``last_reminder_at``
# borne la fréquence par sportif). Nécessite un processus
# ``celery -A config beat`` (``make beat``, démarré par la pile de dev).
CELERY_BEAT_SCHEDULE = {
    "bodyweight-checkin-reminders": {
        "task": "bodyweight.send_checkin_reminders",
        "schedule": crontab(hour=8, minute=0),
    },
}

# --- Observabilité --------------------------------------------------------------
LOG_LEVEL = env("LOG_LEVEL", default="INFO")
SENTRY_DSN = env("SENTRY_DSN", default="")
SENTRY_ENVIRONMENT = env("SENTRY_ENVIRONMENT", default="development")
SENTRY_TRACES_SAMPLE_RATE = env.float("SENTRY_TRACES_SAMPLE_RATE", default=0.1)

# --- API ------------------------------------------------------------------------
DEFAULT_PAGE_SIZE = env.int("DEFAULT_PAGE_SIZE", default=50)
CORS_ALLOWED_ORIGINS = env.list("CORS_ALLOWED_ORIGINS", default=["http://localhost:5173"])

# --- Feature 07 : protocole d'acquisition -----------------------------------------
# Versions du protocole (format « majeure.minore », ex. "1.0") :
# - ``PROTOCOL_CURRENT`` : version produite par cette API ;
# - ``PROTOCOL_MIN_SUPPORTED`` : en dessous → ``426 Upgrade Required`` ;
# - ``PROTOCOL_DEPRECATED`` : versions acceptées mais dépréciées (en-têtes
#   ``Deprecation``/``Sunset`` + avertissement dans le corps de réponse).
# Politique de dépréciation : une version reste supportée au moins UN cycle de
# release majeur après son remplacement (cf. shared/protocol/PROTOCOL.md §4).
PROTOCOL_CURRENT = env("PROTOCOL_CURRENT", default="1.0")
PROTOCOL_MIN_SUPPORTED = env("PROTOCOL_MIN_SUPPORTED", default="1.0")
PROTOCOL_DEPRECATED = env.list("PROTOCOL_DEPRECATED", default=[])
# Lien renvoyé dans le corps des ``426`` (et utile aux clients à mettre à jour).
PROTOCOL_UPGRADE_URL = env(
    "PROTOCOL_UPGRADE_URL",
    default="https://github.com/larguas/projectx/blob/main/shared/protocol/PROTOCOL.md",
)
# Date de fin de support des versions dépréciées (en-tête ``Sunset``) : au moins
# un cycle de release majeur après le spike 06b (2026-11-09), cf. PROTOCOL.md §4.
PROTOCOL_SUNSET = env("PROTOCOL_SUNSET", default="2027-11-09")

# Limites d'ingestion configurables (exposées par ``GET /api/v1/protocol/``).
INGEST_MAX_BLOCK_BYTES = env.int("INGEST_MAX_BLOCK_BYTES", default=1_048_576)  # 1 Mo
INGEST_MAX_SAMPLES_PER_BLOCK = env.int("INGEST_MAX_SAMPLES_PER_BLOCK", default=5_000)
INGEST_MAX_BLOCKS_PER_REQUEST = env.int("INGEST_MAX_BLOCKS_PER_REQUEST", default=20)

# --- Feature 11 : imports CSV ----------------------------------------------------
# Taille maximale d'un fichier d'import (exposée par ``GET /api/v1/imports/format/``).
IMPORT_MAX_FILE_BYTES = env.int("IMPORT_MAX_FILE_BYTES", default=52_428_800)  # 50 Mo

# --- Feature 13 : abonnements et droits ------------------------------------------
# Prestataire de paiement — non branché par défaut (état HONNÊTE) : tant que le
# template est vide, ``POST /api/v1/subscriptions/checkout/`` renvoie 503
# ``billing_not_configured``. Quand le prestataire sera branché : ``{plan}`` et
# ``{period}`` sont substitués (tolérance pour les templates non « format_at »).
BILLING_CHECKOUT_URL_TEMPLATE = env("BILLING_CHECKOUT_URL_TEMPLATE", default="")
BILLING_PROVIDER_NAME = env("BILLING_PROVIDER_NAME", default="")

# Stockage brut en segments (core.storage.LocalRawStore).
RAW_STORAGE_ROOT = Path(env("RAW_STORAGE_ROOT", default=str(BASE_DIR / "raw")))
# fsync à chaque append : durabilité maximale ; couper pour le débit (loadtest).
RAW_STORE_FSYNC = env.bool("RAW_STORE_FSYNC", default=True)

# --- Feature 09 : analyse ---------------------------------------------------------
# Retraitement en masse : taille de lot par défaut (runs expédiés par batch —
# la limitation du débit entre deux lots est gérée par l'expéditeur).
ANALYTICS_REPROCESS_BATCH_SIZE = env.int("ANALYTICS_REPROCESS_BATCH_SIZE", default=50)
# Débit maximal d'expédition des runs de retraitement en masse (rate limit
# Celery, ex. "30/m") : un lot entier ne part pas plus vite que ça.
ANALYTICS_REPROCESS_RATE_LIMIT = env("ANALYTICS_REPROCESS_RATE_LIMIT", default="30/m")
# Signaux décimés : nombre de buckets par défaut et plafond (le frontend ne
# doit jamais recevoir des millions de points — min/max par bucket).
ANALYTICS_DECIMATE_DEFAULT_POINTS = env.int("ANALYTICS_DECIMATE_DEFAULT_POINTS", default=500)
ANALYTICS_DECIMATE_MAX_POINTS_LIMIT = env.int("ANALYTICS_DECIMATE_MAX_POINTS_LIMIT", default=5000)
# Séries par fenêtre : au-delà de ce nombre de points, la série ne reste pas
# en JSON (colonne ``result``) et passe en fichier ``ProcessedFile``.
ANALYTICS_INLINE_SERIES_MAX_POINTS = env.int("ANALYTICS_INLINE_SERIES_MAX_POINTS", default=2000)
# Tâche ``analytics.run_analysis`` : retries sur erreurs transitoires
# (base de données momentanément indisponible) avec backoff exponentiel.
ANALYTICS_RUN_MAX_RETRIES = env.int("ANALYTICS_RUN_MAX_RETRIES", default=3)
# Fermeture d'un segment tous les N blocs OU à une taille limite.
RAW_SEGMENT_MAX_BLOCKS = env.int("RAW_SEGMENT_MAX_BLOCKS", default=100)
RAW_SEGMENT_MAX_BYTES = env.int("RAW_SEGMENT_MAX_BYTES", default=8_388_608)  # 8 Mo

# --- Feature 12 : assistant structuré ----------------------------------------------
# Désactivé, les deux routes ``/api/v1/assistant/`` renvoient 404 (la
# fonctionnalité est absente, pas désactivée). Activé par défaut en
# développement (config/settings/development.py).
AI_ASSISTANT_ENABLED = env.bool("AI_ASSISTANT_ENABLED", default=False)

# --- Feature 16 : Coach IA génératif (LLM local de l'instance) -----------------------
# Un seul fournisseur : API OpenAI-compatible (ex. serveur Unsloth/llama.cpp avec
# Qwen4). L'utilisateur final ne configure RIEN : tout vient de l'environnement
# (règle AGENT.md « aucun secret dans le code »). Désactivé par défaut — les
# routes ``/api/v1/coach-ai/`` renvoient alors 404 (motif feature 12).
# Voir ``backend/docs/16-coach-ai.md`` pour le contrat complet.
AI_COACH_ENABLED = env.bool("AI_COACH_ENABLED", default=False)
AI_COACH_BASE_URL = env("AI_COACH_BASE_URL", default="")
AI_COACH_API_KEY = env("AI_COACH_API_KEY", default="")
AI_COACH_MODEL = env("AI_COACH_MODEL", default="")
# Température 0 par défaut (détermination — motif adaptateur « compatible »
# d'OpenGym) ; les modèles de raisonnement comptent leurs tokens de réflexion
# dans ``max_tokens`` → budget généreux par défaut.
AI_COACH_TEMPERATURE = env.float("AI_COACH_TEMPERATURE", default=0.0)
AI_COACH_MAX_OUTPUT_TOKENS = env.int("AI_COACH_MAX_OUTPUT_TOKENS", default=16384)
AI_COACH_TIMEOUT_SECONDS = env.int("AI_COACH_TIMEOUT_SECONDS", default=300)
AI_COACH_JOB_TIMEOUT_SECONDS = env.int("AI_COACH_JOB_TIMEOUT_SECONDS", default=600)
AI_COACH_MAX_MESSAGE_CHARS = env.int("AI_COACH_MAX_MESSAGE_CHARS", default=2000)
AI_COACH_DAILY_CAP_PER_USER = env.int("AI_COACH_DAILY_CAP_PER_USER", default=30)
AI_COACH_DAILY_CAP_INSTANCE = env.int("AI_COACH_DAILY_CAP_INSTANCE", default=0)
AI_COACH_HISTORY_MESSAGES = env.int("AI_COACH_HISTORY_MESSAGES", default=20)
# Mode fixture : réponses déterministes (démo/tests sans LLM) — jamais en prod.
AI_COACH_FIXTURE = env.bool("AI_COACH_FIXTURE", default=False)

# Taille maximale du corps de requête : le pire cas valide (blocs max × taille
# max + marge JSON). Au-delà → 413 avant même le parsing.
DATA_UPLOAD_MAX_MEMORY_SIZE = INGEST_MAX_BLOCKS_PER_REQUEST * (INGEST_MAX_BLOCK_BYTES + 4096) + 4096

LANGUAGE_CODE = "en-us"
TIME_ZONE = "UTC"
USE_I18N = True
USE_TZ = True

STATIC_URL = "static/"
# --- Media (photos de placement, images de guides) ---------------------------------
# Les photos passent par ``default_storage`` (FileSystemStorage ici) ; jamais
# d'``open()`` direct sur les fichiers (doc 05b).
MEDIA_URL = "media/"
MEDIA_ROOT = Path(env("MEDIA_ROOT", default=str(BASE_DIR / "media")))

DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

# --- Django REST Framework ---------------------------------------------------------
REST_FRAMEWORK = {
    # Deny by default : chaque vue déclare explicitement ses permissions.
    "DEFAULT_PERMISSION_CLASSES": ["rest_framework.permissions.IsAuthenticated"],
    # Le JWT est branché dès le socle ; les endpoints publics déclarent
    # ``authentication_classes = []`` et ``permission_classes = [AllowAny]``.
    "DEFAULT_AUTHENTICATION_CLASSES": [
        "rest_framework_simplejwt.authentication.JWTAuthentication",
    ],
    "DEFAULT_PAGINATION_CLASS": "core.pagination.DefaultPagination",
    "PAGE_SIZE": DEFAULT_PAGE_SIZE,
    # Le throttling s'active via les ``throttle_scope`` déclarés par vue
    # (ScopedRateThrottle laisse passer les vues sans scope).
    "DEFAULT_THROTTLE_CLASSES": ["rest_framework.throttling.ScopedRateThrottle"],
    "EXCEPTION_HANDLER": "core.exceptions.drf_exception_handler",
    "DEFAULT_FILTER_BACKENDS": ["django_filters.rest_framework.DjangoFilterBackend"],
    "DEFAULT_SCHEMA_CLASS": "core.openapi.EMGAutoSchema",
    # Taux par scope (DRF lit ``DEFAULT_THROTTLE_RATES``) ; ajustable par
    # environnement.
    "DEFAULT_THROTTLE_RATES": {
        "login": env("THROTTLE_LOGIN", default="10/min"),
        "password_reset": env("THROTTLE_PASSWORD_RESET", default="5/min"),
        "email_resend": env("THROTTLE_EMAIL_RESEND", default="3/min"),
        "device_code": env("THROTTLE_DEVICE_CODE", default="5/min"),
        "device_approve": env("THROTTLE_DEVICE_APPROVE", default="10/min"),
        # Infos client avant approbation (page /activate) : lecture seule,
        # un peu plus lâche que l'émission de codes.
        "device_code_info": env("THROTTLE_DEVICE_CODE_INFO", default="20/min"),
        # Ingestion (feature 07) : débit ÉLEVÉ autorisé mais borné — chaque
        # requête porte jusqu'à ``INGEST_MAX_BLOCKS_PER_REQUEST`` blocs, donc
        # quelques dizaines de req/s par utilisateur couvrent l'acquisition.
        "ingest": env("THROTTLE_INGEST", default="600/min"),
        # Coach IA (feature 16) : mises en file bornées (le LLM local est
        # lent — un seul travail actif par utilisateur de toute façon).
        "ai_chat": env("THROTTLE_AI_CHAT", default="30/min"),
    },
}

# --- JWT (feature 02 : simplejwt) -------------------------------------------------------
# Access court (5 min par défaut) ; refresh avec rotation + blacklist du jeton précédent.
SIMPLE_JWT = {
    "ACCESS_TOKEN_LIFETIME": timedelta(minutes=env.int("JWT_ACCESS_MINUTES", default=5)),
    "REFRESH_TOKEN_LIFETIME": timedelta(days=env.int("JWT_REFRESH_DAYS", default=7)),
    "ROTATE_REFRESH_TOKENS": True,
    "BLACKLIST_AFTER_ROTATION": True,
    "AUTH_HEADER_TYPES": ("Bearer",),
}

# --- Email ---------------------------------------------------------------------------------
# En dev : backend console (les emails s'affichent dans le terminal).
EMAIL_BACKEND = env("EMAIL_BACKEND", default="django.core.mail.backends.console.EmailBackend")
DEFAULT_FROM_EMAIL = env("DEFAULT_FROM_EMAIL", default="no-reply@emg.local")
EMAIL_HOST = env("EMAIL_HOST", default="localhost")
EMAIL_PORT = env.int("EMAIL_PORT", default=587)
EMAIL_HOST_USER = env("EMAIL_HOST_USER", default="")
EMAIL_HOST_PASSWORD = env("EMAIL_HOST_PASSWORD", default="")
EMAIL_USE_TLS = env.bool("EMAIL_USE_TLS", default=True)

# URL de l'application web (liens des emails et du flux device code).
FRONTEND_URL = env("FRONTEND_URL", default="http://localhost:5173")

# --- drf-spectacular (contrat OpenAPI versionné, décision n°14) ----------------------
SPECTACULAR_SETTINGS = {
    "TITLE": "API Plateforme EMG",
    "DESCRIPTION": "API de la plateforme de suivi musculaire et de performance sportive.",
    "VERSION": "1.0.0",
    "SERVE_INCLUDE_SCHEMA": False,
    "SCHEMA_PATH_PREFIX": r"/api/v[0-9]+",
    "COMPONENT_SPLIT_REQUEST": True,
    # Noms explicites d'ensembles de choix : sans cela, drf-spectacular retombe
    # sur des noms hachés (``Status483Enum``) quand le même ensemble apparaît dans
    # plusieurs composants (séparateur liste/détail de la feature 06) ou sous deux
    # noms de champ (``type`` / ``calibration_type`` — mêmes choix, feature 05b/06).
    "ENUM_NAME_OVERRIDES": {
        "HealthCheckState": ["ok", "error"],
        "SessionStatusEnum": "apps.sessions.models.Session.Status",
        "SessionTypeEnum": "apps.sessions.models.Session.SessionType",
        "SessionDeviceRoleEnum": "apps.sessions.models.SessionDevice.Role",
        # Correction 10 : le sérialiseur d'entrée ``ExerciseMuscleInputSerializer``
        # (champ ``role``, sans contexte modèle) partage l'ensemble de choix du
        # modèle — sans override, drf-spectacular retombe sur un nom haché.
        "ExerciseMuscleRoleEnum": "apps.exercises.models.ExerciseMuscle.Role",
        "CalibrationTypeEnum": "apps.setups.models.Calibration.Type",
        # Feature 09 (analytics) : mêmes ensembles dans liste + détail de run.
        "AnalysisRunStatusEnum": "apps.analytics.models.AnalysisRun.Status",
        "TriggeredByEnum": "apps.analytics.models.AnalysisRun.TriggeredBy",
        "ScopeEnum": "apps.analytics.models.AnalyticsResult.Scope",
        # Feature 11 (imports) : les deux classes ``Status`` (job + rapport)
        # partagent EXACTEMENT le même ensemble de valeurs — un SEUL nom, car
        # deux noms pour un même ensemble déclenchent une erreur de duplication.
        "SessionReportStatusEnum": "apps.imports.models.SessionReport.Status",
        "SessionReportFormatEnum": "apps.imports.models.SessionReport.Format",
        # Le champ ``format`` porte désormais deux ensembles (rapport json/csv/pdf
        # + fichier brut npz/parquet) : le nom net « FormatEnum » n'est plus
        # attribuable, on fixe explicitement celui du fichier brut.
        "RawFileFormatEnum": "apps.measurements.models.RawFile.Format",
        # Feature 15 : fréquence de pesée du suivi pondéral (plan + entrée).
        "WeightFrequencyEnum": "apps.bodyweight.models.WeightPlan.Frequency",
        # Séance guidée : les quatre champs de conformité du récapitulatif
        # (reps / secondes / poids / global) partagent le MÊME ensemble — un
        # seul nom, sans quoi drf-spectacular génère un enum par nom de champ.
        "SetComplianceEnum": ["above", "met", "below"],
        # Séance guidée : le champ ``kind`` du segment de récapitulatif
        # (« set » / « round ») entre en collision avec le ``kind``
        # d'annotation (même nom de champ, ensembles différents) — sans
        # override l'enum d'annotation perd son nom net au profit d'un nom
        # haché. Le segment garde ``SummarySegmentKindEnum`` (préfixe
        # composant, résolu automatiquement).
        "KindEnum": "apps.sessions.models.SessionAnnotation.Kind",
    },
}

# --- Observabilité : logs structurés + Sentry (toutes les variables prêtes) ----------
from core.logging_config import configure_logging  # noqa: E402
from core.sentry import init_sentry  # noqa: E402

configure_logging(debug=DEBUG, level=LOG_LEVEL)
init_sentry(
    dsn=SENTRY_DSN,
    traces_sample_rate=SENTRY_TRACES_SAMPLE_RATE,
    environment=SENTRY_ENVIRONMENT,
)
