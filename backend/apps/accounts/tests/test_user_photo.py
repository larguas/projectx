"""Photo de profil de l'utilisateur (POST /users/me/photo/).

- upload multipart (JPEG/PNG/WebP, 5 Mo max) stocké en media (``users/photos/``) ;
- retrait par JSON ``{"photo": null}`` (ou par multipart vide) ;
- ancien fichier uploadé supprimé best-effort ;
- validation en mémoire avant écriture sur disque ; erreurs stables ;
- lecture par GET /users/me/ (URL ``/media/...`` ou ``null``).
"""

from django.core.files.storage import default_storage
from django.core.files.uploadedfile import SimpleUploadedFile

from apps.accounts.tests.factories import UserFactory
from apps.accounts.tests.helpers import auth_headers, post_json

ME_URL = "/api/v1/users/me/"
PHOTO_URL = "/api/v1/users/me/photo/"


def _photo(name="photo.jpg", content=b"\xff\xd8\xff\xe0fake-jpeg", content_type="image/jpeg"):
    """Petite photo en mémoire (JPEG par défaut)."""
    return SimpleUploadedFile(name, content, content_type=content_type)


def _post_photo_multipart(client, user, payload):
    return client.post(PHOTO_URL, data=payload, format="multipart", **auth_headers(user))


def _stored_photo_files():
    """Fichiers présents dans le sous-répertoire des photos de profil."""
    try:
        _, files = default_storage.listdir("users/photos")
        return set(files)
    except OSError:  # répertoire jamais créé (aucune photo écrite en tests)
        return set()


class TestUserPhotoRead:
    def test_get_profile_exposes_photo_url_or_null(self, client):
        user = UserFactory()
        response = client.get(ME_URL, **auth_headers(user))
        assert response.status_code == 200
        assert response.json()["photo"] is None

    def test_patch_profile_keeps_photo(self, client):
        user = UserFactory()
        client.post(
            PHOTO_URL,
            data={"photo": _photo()},
            format="multipart",
            **auth_headers(user),
        )
        response = client.patch(
            ME_URL,
            data={"first_name": "Jean"},
            content_type="application/json",
            **auth_headers(user),
        )
        assert response.status_code == 200
        assert response.json()["photo"].startswith("/media/users/photos/")


class TestSetUserPhoto:
    def test_unauthenticated_refused(self, client):
        response = client.post(PHOTO_URL, data={"photo": _photo()}, format="multipart")
        assert response.status_code == 401

    def test_multipart_upload_stores_photo(self, client):
        user = UserFactory()
        response = _post_photo_multipart(client, user, {"photo": _photo()})
        assert response.status_code == 200, response.data
        body = response.json()
        assert body["photo"].startswith("/media/users/photos/")
        user.refresh_from_db()
        assert user.photo.name.startswith("users/photos/")
        assert default_storage.exists(user.photo.name)

    def test_upload_is_stored_with_random_name(self, client):
        user = UserFactory()
        _post_photo_multipart(client, user, {"photo": _photo(name="original-filename.png")})
        user.refresh_from_db()
        assert "original-filename" not in user.photo.name

    def test_json_null_removes_photo(self, client):
        user = UserFactory()
        _post_photo_multipart(client, user, {"photo": _photo()})
        user.refresh_from_db()
        old_name = user.photo.name
        response = post_json(client, PHOTO_URL, {"photo": None}, **auth_headers(user))
        assert response.status_code == 200, response.data
        assert response.json()["photo"] is None
        user.refresh_from_db()
        assert not user.photo
        assert not default_storage.exists(old_name)

    def test_empty_multipart_removes_photo(self, client):
        user = UserFactory()
        _post_photo_multipart(client, user, {"photo": _photo()})
        response = _post_photo_multipart(client, user, {})
        assert response.status_code == 200, response.data
        user.refresh_from_db()
        assert not user.photo

    def test_replace_deletes_old_file(self, client):
        user = UserFactory()
        _post_photo_multipart(client, user, {"photo": _photo()})
        user.refresh_from_db()
        old_name = user.photo.name
        response = _post_photo_multipart(client, user, {"photo": _photo(name="second.jpg")})
        assert response.status_code == 200, response.data
        user.refresh_from_db()
        assert user.photo.name != old_name
        assert not default_storage.exists(old_name)

    def test_wrong_content_type_refused(self, client):
        user = UserFactory()
        before = _stored_photo_files()
        response = _post_photo_multipart(
            client,
            user,
            {
                "photo": _photo(
                    name="not-an-image.pdf", content=b"%PDF-1.4", content_type="application/pdf"
                )
            },
        )
        assert response.status_code == 400
        assert response.json()["error"]["code"] == "validation_error"
        user.refresh_from_db()
        assert not user.photo
        assert _stored_photo_files() == before

    def test_oversized_photo_refused(self, client):
        user = UserFactory()
        before = _stored_photo_files()
        too_large = b"\xff\xd8\xff\xe0" + b"\x00" * (5 * 1024 * 1024)
        response = _post_photo_multipart(
            client,
            user,
            {"photo": _photo(content=too_large)},
        )
        assert response.status_code == 400
        user.refresh_from_db()
        assert not user.photo
        assert _stored_photo_files() == before

    def test_invalid_photo_leaves_existing_photo_intact(self, client):
        user = UserFactory()
        _post_photo_multipart(client, user, {"photo": _photo()})
        user.refresh_from_db()
        old_name = user.photo.name
        response = _post_photo_multipart(
            client,
            user,
            {"photo": _photo(name="bad.pdf", content=b"%PDF-1.4", content_type="application/pdf")},
        )
        assert response.status_code == 400
        user.refresh_from_db()
        assert user.photo.name == old_name
        assert default_storage.exists(old_name)
