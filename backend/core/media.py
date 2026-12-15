"""Serving de fichiers médias en dev, avec support des Range HTTP.

``django.views.static.serve`` (utilisé par ``django.conf.urls.static.static()``)
ne gère PAS les requêtes ``Range`` : il répond toujours ``200`` avec le fichier
entier. Or iOS/AVFoundation — le moteur derrière ``expo-video`` — exige des
réponses ``206 Partial Content`` pour lire un MP4 : sans elles, le player échoue
avec « byte range length mismatch » et les démos d'exercices n'apparaissent
jamais à l'écran.

En production, Nginx sert ``/media/`` (décision F21) et gère les Range nativement ;
cette vue reproduit ce comportement en dev (branchée uniquement sous ``DEBUG``,
voir ``config/urls.py``). Seul le range simple est géré — suffisant pour les
vidéos et les images ; une requête multi-ranges reçoit le fichier entier (la RFC
9110 autorise à ignorer l'en-tête dans ce cas).
"""

import mimetypes
import re
from pathlib import Path

from django.conf import settings
from django.core.exceptions import SuspiciousFileOperation
from django.http import Http404, HttpResponse, HttpResponseNotModified
from django.urls import re_path
from django.utils._os import safe_join
from django.utils.http import http_date, parse_http_date

# Range simple uniquement : « bytes=0-99 », « bytes=500- » (ouvert) ou
# « bytes=-500 » (suffixe : les 500 derniers octets).
_RANGE_RE = re.compile(r"bytes=(\d*)-(\d*)$")


def _was_modified_since(header: str | None, mtime: float) -> bool:
    """``True`` si le fichier a été modifié depuis la date du header.

    Miroir du helper privé de ``django.views.static`` : ``False`` signifie
    que le cache du client est toujours valide (→ 304). Seule la forme
    ``If-Modified-Since: <HTTP-date>`` existe (les clients envoient la
    valeur ``Last-Modified`` reçue, telle quelle).
    """
    if not header:
        return True
    try:
        requested_since = parse_http_date(header)
    except (TypeError, ValueError):
        return True  # Header illisible : servir le fichier.
    return int(mtime) > requested_since


def _parse_range(header: str, size: int) -> tuple[str, int, int]:
    """Parse un en-tête ``Range`` et renvoie ``(kind, start, end)``.

    ``kind`` vaut ``"partial"`` (range ``[start, end]`` inclus à servir en
    206), ``"unsatisfiable"`` (range entièrement hors fichier → 416) ou
    ``"full"`` (syntaxe non gérée : multi-ranges ou forme invalide — on sert
    alors le fichier entier).
    """
    if "," in header:  # Multi-ranges : ignoré, fichier entier.
        return "full", 0, size - 1
    match = _RANGE_RE.fullmatch(header.strip())
    if match is None:
        return "full", 0, size - 1
    first, last = match.group(1), match.group(2)
    if not first and not last:
        return "full", 0, size - 1
    if first:
        start = int(first)
        end = int(last) if last else size - 1
    else:
        # Range par suffixe (« bytes=-N ») : les N derniers octets.
        suffix = int(last)
        if suffix <= 0:
            return "full", 0, size - 1
        start = max(size - suffix, 0)
        end = size - 1
    if start >= size or start > end:
        return "unsatisfiable", 0, 0
    return "partial", start, min(end, size - 1)


def serve_media(request, path: str, document_root: Path) -> HttpResponse:
    """Sert UN fichier média depuis ``document_root``, Range supporté.

    Fidèle à ``django.views.static.serve`` (404 si fichier absent, pas de
    liste de répertoire, ``If-Modified-Since`` → 304) et ajoute la réponse
    ``206 Partial Content`` qu'iOS attend pour un range simple valide. Les
    fichiers visés sont petits (clips de démo, photos) : lire la tranche
    nécessaire suffit — pas de streaming en dev.
    """
    try:
        fullpath = Path(safe_join(document_root, path))
    except SuspiciousFileOperation:
        raise Http404("Chemin de média suspect.") from None
    if not fullpath.is_file():
        raise Http404(f"Fichier média introuvable : {path}")

    stat = fullpath.stat()
    last_modified = http_date(stat.st_mtime)
    if not _was_modified_since(request.META.get("HTTP_IF_MODIFIED_SINCE"), stat.st_mtime):
        return HttpResponseNotModified()

    content_type, _encoding = mimetypes.guess_type(str(fullpath))
    content_type = content_type or "application/octet-stream"

    range_header = request.META.get("HTTP_RANGE")
    if range_header:
        kind, start, end = _parse_range(range_header, stat.st_size)
        # If-Range : le range n'est honoré que si le validateur envoyé par le
        # client correspond au Last-Modified du fichier ; sinon, fichier entier.
        if_range = request.META.get("HTTP_IF_RANGE")
        if if_range is not None and if_range != last_modified:
            kind = "full"
        if kind == "unsatisfiable":
            response = HttpResponse(status=416)
            response.headers["Content-Range"] = f"bytes */{stat.st_size}"
            return response
        if kind == "partial":
            length = end - start + 1
            with fullpath.open("rb") as handle:
                handle.seek(start)
                data = handle.read(length)
            response = HttpResponse(data, status=206, content_type=content_type)
            response.headers["Content-Range"] = f"bytes {start}-{end}/{stat.st_size}"
            response.headers["Last-Modified"] = last_modified
            response.headers["Accept-Ranges"] = "bytes"
            return response

    with fullpath.open("rb") as handle:
        data = handle.read()
    response = HttpResponse(data, content_type=content_type)
    response.headers["Last-Modified"] = last_modified
    response.headers["Accept-Ranges"] = "bytes"
    return response


def media_urlpatterns() -> list:
    """Patterns d'URL de dev pour servir ``/media/`` (Range supporté).

    Normalisation identique à ``django.conf.urls.static.static()`` : slash
    final garanti, slash de tête RETIRÉ — Django résout les chemins sans le
    ``/`` initial, donc un pattern ancré ``^/media/`` ne matcherait jamais
    et tous les médias répondraient 404 en silence.
    """
    prefix = settings.MEDIA_URL.rstrip("/") + "/"
    return [
        re_path(
            rf"^{re.escape(prefix.lstrip('/'))}(?P<path>.*)$",
            serve_media,
            {"document_root": settings.MEDIA_ROOT},
        ),
    ]
