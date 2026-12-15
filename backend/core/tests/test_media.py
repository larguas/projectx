"""Tests du serving média dev avec support des Range HTTP (core/media.py).

Sans réponse ``206 Partial Content``, iOS/AVFoundation (``expo-video``) ne
sait pas lire les MP4 de démo : le serveur dev doit répondre aux requêtes
``Range`` — ces tests verrouillent ce comportement.
"""

import pytest
from django.http import Http404
from django.test import RequestFactory

from core.media import media_urlpatterns, serve_media

CONTENT = bytes(range(256)) * 4  # 1024 octets, motif connu.
CLIP = "exercise-media/clip/demo.mp4"


@pytest.fixture
def media_root(tmp_path):
    """Racine média isolée contenant un unique clip de démo."""
    root = tmp_path / "media"
    clip_dir = root / "exercise-media" / "clip"
    clip_dir.mkdir(parents=True)
    (clip_dir / "demo.mp4").write_bytes(CONTENT)
    return root


def _serve(root, path=CLIP, **kwargs):
    """Appel direct de la vue (le câblage d'URL n'est pas nécessaire)."""
    request = RequestFactory().get(f"/media/{path}", **kwargs)
    return serve_media(request, path, document_root=root)


def test_full_response_serves_the_whole_file(media_root):
    response = _serve(media_root)
    assert response.status_code == 200
    assert response["Content-Type"] == "video/mp4"
    assert response["Accept-Ranges"] == "bytes"
    assert response.content == CONTENT


def test_range_request_returns_partial_content(media_root):
    response = _serve(media_root, headers={"Range": "bytes=0-9"})
    assert response.status_code == 206
    assert response["Content-Range"] == "bytes 0-9/1024"
    assert response.content == CONTENT[:10]


def test_open_ended_range_returns_the_tail(media_root):
    response = _serve(media_root, headers={"Range": "bytes=1000-"})
    assert response.status_code == 206
    assert response["Content-Range"] == "bytes 1000-1023/1024"
    assert response.content == CONTENT[1000:]


def test_suffix_range_returns_the_last_bytes(media_root):
    response = _serve(media_root, headers={"Range": "bytes=-16"})
    assert response.status_code == 206
    assert response.content == CONTENT[-16:]


def test_range_past_the_end_of_the_file_is_unsatisfiable(media_root):
    response = _serve(media_root, headers={"Range": "bytes=2000-"})
    assert response.status_code == 416
    assert response["Content-Range"] == "bytes */1024"


def test_multi_range_serves_the_whole_file(media_root):
    response = _serve(media_root, headers={"Range": "bytes=0-9, 20-29"})
    assert response.status_code == 200
    assert response.content == CONTENT


def test_if_range_mismatch_serves_the_whole_file(media_root):
    response = _serve(media_root, headers={"Range": "bytes=0-9", "If-Range": "obsolete"})
    assert response.status_code == 200
    assert response.content == CONTENT


def test_if_range_matching_honors_the_range(media_root):
    validator = _serve(media_root)["Last-Modified"]
    response = _serve(media_root, headers={"Range": "bytes=0-9", "If-Range": validator})
    assert response.status_code == 206
    assert response.content == CONTENT[:10]


def test_if_modified_since_returns_304(media_root):
    validator = _serve(media_root)["Last-Modified"]
    response = _serve(media_root, headers={"If-Modified-Since": validator})
    assert response.status_code == 304


def test_missing_file_is_404(media_root):
    with pytest.raises(Http404):
        _serve(media_root, path="exercise-media/clip/inexistant.mp4")


def test_path_traversal_is_404(media_root):
    with pytest.raises(Http404):
        _serve(media_root, path="../secrets.txt")


def test_media_urlpatterns_match_resolved_path(settings):
    """Régression : le pattern doit matcher le chemin résolu par Django
    (sans le ``/`` initial), quelle que soit la forme de ``MEDIA_URL`` —
    sinon tous les médias répondent 404 en silence."""
    for media_url in ("/media/", "media/", "/media", "media"):
        settings.MEDIA_URL = media_url
        (pattern,) = media_urlpatterns()
        # Django résout SANS le / initial : le préfixe « media/ » fait partie
        # du chemin matché, le groupe « path » capture le reste.
        resolved = pattern.resolve("media/exercise-media/clip/demo.mp4")
        assert resolved.kwargs["path"] == "exercise-media/clip/demo.mp4"
