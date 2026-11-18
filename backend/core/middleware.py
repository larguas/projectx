"""Middleware transverses.

- ``RequestIDMiddleware`` : identifiant de requête (``X-Request-ID``).
  L'identifiant est propagé dans les logs structurés (contextvars structlog)
  et renvoyé en réponse. S'il est absent de la requête, un UUID est généré.
- ``ProtocolPolicyMiddleware`` (feature 07) : politique de version du protocole
  d'acquisition + ``server_time`` sur chaque réponse API (synchronisation
  d'horloge). Cf. ``core.protocol`` et ``docs/07-ingestion.md``.
- ``GzipBodyMiddleware`` (feature 07) : décompresse les corps de requête
  ``Content-Encoding: gzip`` — le transport recommandé du protocole
  (``shared/protocol/PROTOCOL.md`` §2). Django ne décompresse pas lui-même les
  corps entrants (c'est normalement le rôle d'un proxy) ; sans ce middleware,
  un client conforme au protocole verrait son bloc refusé.
"""

import gzip
import json
import uuid

import structlog
from django.conf import settings
from django.http import JsonResponse
from django.utils import timezone

from core import protocol


class RequestIDMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        request_id = request.META.get("HTTP_X_REQUEST_ID") or str(uuid.uuid4())
        # Reset puis bind : les threads sont réutilisés par le serveur.
        structlog.contextvars.clear_contextvars()
        structlog.contextvars.bind_contextvars(request_id=request_id)
        response = self.get_response(request)
        response["X-Request-ID"] = request_id
        return response


def _server_time_iso() -> str:
    """Instant serveur, UTC ISO-8601 à la milliseconde (ex. ``...T12:34:56.789Z``)."""
    now = timezone.now()
    return now.strftime("%Y-%m-%dT%H:%M:%S.") + f"{now.microsecond // 1000:03d}Z"


def _inject_into_json_dict(response, key: str, value) -> bool:
    """Injecte ``key`` dans le corps si la réponse est un JSON dictionnaire.

    Re-sérialisation compacte (mêmes séparateurs que ``DjangoJSONRenderer`` en
    mode non-DEBUG). Retourne ``False`` sans modifier la réponse pour tout ce
    qui n'est pas un dict JSON (listes, binaire, streaming, corps illisible).
    """
    if getattr(response, "streaming", False):
        return False
    content_type = response.headers.get("Content-Type", "")
    if not content_type.startswith("application/json"):
        return False
    try:
        body = json.loads(response.content)
    except (ValueError, UnicodeDecodeError, AttributeError):
        return False
    if not isinstance(body, dict):
        return False
    body[key] = value
    response.content = json.dumps(body, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    # ``CommonMiddleware`` (plus bas dans la chaîne) a déjà figé
    # ``Content-Length`` sur l'ancien corps : on le resynchronise. Sinon le
    # serveur tronque la réponse au premier Content-Length et brise le framing
    # keep-alive des clients HTTP/1.1 (le client lit la fin du corps comme une
    # ligne de statut — cf. httpx ``RemoteProtocolError``).
    response.headers["Content-Length"] = str(len(response.content))
    return True


class ProtocolPolicyMiddleware:
    """Politique de version du protocole + ``server_time`` (feature 07).

    S'applique aux routes ``/api/v1/`` uniquement :

    - en-tête ``X-Protocol-Version`` ABSENT → toléré, traité comme la version
      courante (choix documenté : outils d'import et clients non migrés) ;
    - version illisible ou inférieure à ``PROTOCOL_MIN_SUPPORTED`` → réponse
      ``426 Upgrade Required`` avec ``{min_version, current_version,
      upgrade_url}`` (le corps porte aussi ``reason`` pour le diagnostic) ;
    - version dépréciée (réglage ``PROTOCOL_DEPRECATED``) → acceptée, avec
      en-têtes ``Deprecation``/``Sunset`` et avertissement dans le corps des
      réponses JSON dictionnaires ;
    - ``server_time`` est ajouté à TOUTE réponse JSON dictionnaire (le client
      peut ainsi estimer son décalage d'horloge sur n'importe quelle réponse).

    Les en-têtes ``X-Client-Version`` / ``X-Client-Type`` sont acceptés mais ne
    sont pas persistés ici : la version exacte du protocole est tracée sur la
    séance à l'ingestion (``Session.protocol_version``), et celle du client
    dans le ``metadata`` des blocs.
    """

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        if not request.path.startswith("/api/v1/"):
            return self.get_response(request)

        decision = protocol.decide(
            request.META.get("HTTP_X_PROTOCOL_VERSION"),
            current=settings.PROTOCOL_CURRENT,
            min_supported=settings.PROTOCOL_MIN_SUPPORTED,
            deprecated=list(settings.PROTOCOL_DEPRECATED),
        )
        if decision.action == "upgrade_required":
            return JsonResponse(
                {
                    "error": "Version du protocole trop ancienne — mise à jour requise.",
                    "reason": decision.reason,
                    "min_version": settings.PROTOCOL_MIN_SUPPORTED,
                    "current_version": settings.PROTOCOL_CURRENT,
                    "upgrade_url": settings.PROTOCOL_UPGRADE_URL,
                    "server_time": _server_time_iso(),
                },
                status=426,
            )

        response = self.get_response(request)

        # Synchronisation d'horloge : chaque réponse renvoie l'instant serveur.
        _inject_into_json_dict(response, "server_time", _server_time_iso())

        if decision.action == "deprecated":
            response["Deprecation"] = "true"
            response["Sunset"] = settings.PROTOCOL_SUNSET
            warning = (
                f"Le protocole {protocol.format_version(decision.version)} est déprécié ; "
                f"migrez vers la version {settings.PROTOCOL_CURRENT} avant le "
                f"{settings.PROTOCOL_SUNSET}."
            )
            _inject_into_json_dict(response, "warning", warning)

        return response


class GzipBodyMiddleware:
    """Décompresse les corps de requête ``Content-Encoding: gzip`` (feature 07).

    S'applique à toutes les routes API : seul le cas exact ``gzip`` est traité
    (``identity``/absent → inchangé ; toute autre valeur est laissée telle
    quelle — elle échouera plus tard en parsing JSON, avec un 400 lisible).

    Un corps gzip illisible (flux tronqué ou corrompu) renvoie ``400`` avec un
    message explicite : le client doit réessayer sans compression. Le corps
    décompressé remplace ``request._body`` (cache de ``HttpRequest.body``) et
    l'en-tête ``Content-Length`` est mis à jour pour la cohérence des couches
    aval (DRF, logs).
    """

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        encoding = (request.headers.get("Content-Encoding") or "").lower().strip()
        if encoding != "gzip" or not request.META.get("CONTENT_LENGTH"):
            return self.get_response(request)
        try:
            body = gzip.decompress(request.body)
        except (OSError, EOFError, gzip.BadGzipFile):
            return JsonResponse(
                {
                    "error": "Corps de requête gzip illisible — réessayez sans compression.",
                    "server_time": _server_time_iso(),
                },
                status=400,
            )
        request._body = body
        request.META["CONTENT_LENGTH"] = str(len(body))
        return self.get_response(request)
