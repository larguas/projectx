"""Photos d'exercices (feature 05b étendue) : picker de bibliothèque + upload.

- ``GET /api/v1/exercises/images/library/`` : liste de la bibliothèque partagée
  (toutes entrées, triées par ``order``), lecture autorisée à tout utilisateur
  authentifié ;
- ``POST /api/v1/exercises/{id}/image/`` : choisit la photo d'un exercice —
  ``library_slug`` (bibliothèque), ``null`` (retrait), ou ``photo`` en multipart
  (upload personnalisé) ; un exercice a AU MOINS UNE des deux, jamais les deux ;
- les anciens fichiers uploadés sont supprimés best-effort (orphelins) ;
- droits : global → staff ; personnel → créateur (403 sinon, 404 si invisible).
"""

from django.core.files.storage import default_storage
from django.core.files.uploadedfile import SimpleUploadedFile

from apps.accounts.tests.factories import UserFactory
from apps.accounts.tests.helpers import auth_headers, post_json
from apps.exercises.models import Exercise
from apps.exercises.serializers import IMAGE_MAX_SIZE_BYTES
from apps.exercises.tests.factories import ExerciseFactory, ExerciseImageLibraryFactory


def _photo(name="photo.jpg", content=b"\xff\xd8\xff\xe0fake-jpeg", content_type="image/jpeg"):
    """Petite photo en mémoire (JPEG par défaut)."""
    return SimpleUploadedFile(name, content, content_type=content_type)


def _set_image_json(client, user, exercise_id, payload):
    return post_json(
        client, f"/api/v1/exercises/{exercise_id}/image/", payload, **auth_headers(user)
    )


def _set_image_multipart(client, user, exercise_id, payload):
    return client.post(
        f"/api/v1/exercises/{exercise_id}/image/",
        data=payload,
        format="multipart",
        **auth_headers(user),
    )


class TestImageLibraryList:
    def test_anonymous_refused(self, client):
        assert client.get("/api/v1/exercises/images/library/").status_code == 401

    def test_authenticated_user_lists_entries_sorted_by_order(self, client):
        user = UserFactory()
        entry_b = ExerciseImageLibraryFactory(order=20, slug="zz-second")
        entry_a = ExerciseImageLibraryFactory(order=10, slug="aa-first")
        response = client.get("/api/v1/exercises/images/library/", **auth_headers(user))
        assert response.status_code == 200
        body = response.json()
        slugs = [entry["slug"] for entry in body]
        assert slugs.index("aa-first") < slugs.index("zz-second")
        _ = entry_a, entry_b
        stored_a = next(entry for entry in body if entry["slug"] == "aa-first")
        assert stored_a["url"].startswith("/media/exercise-images/library/")

    def test_library_entries_visible_to_non_staff(self, client):
        """Le picker est lisible par tout utilisateur authentifié (pas de staff requis)."""
        user = UserFactory()
        ExerciseImageLibraryFactory()
        response = client.get("/api/v1/exercises/images/library/", **auth_headers(user))
        assert response.status_code == 200
        assert len(response.json()) >= 1

    def test_search_filters_by_label_case_insensitive(self, client):
        user = UserFactory()
        ExerciseImageLibraryFactory(slug="test-image-search-a", label="Barbell Test AAA")
        ExerciseImageLibraryFactory(slug="test-image-search-b", label="Something else")
        response = client.get(
            "/api/v1/exercises/images/library/?search=barbell test", **auth_headers(user)
        )
        assert response.status_code == 200
        slugs = [entry["slug"] for entry in response.json()]
        assert "test-image-search-a" in slugs
        assert "test-image-search-b" not in slugs

    def test_search_filters_by_slug(self, client):
        user = UserFactory()
        ExerciseImageLibraryFactory(slug="test-image-slug-match", label="Anything")
        ExerciseImageLibraryFactory(
            slug="test-image-slug-other", label="Something entirely different"
        )
        response = client.get(
            "/api/v1/exercises/images/library/?search=slug-match", **auth_headers(user)
        )
        assert response.status_code == 200
        slugs = [entry["slug"] for entry in response.json()]
        assert "test-image-slug-match" in slugs
        assert "test-image-slug-other" not in slugs

    def test_search_without_match_returns_empty_list(self, client):
        user = UserFactory()
        ExerciseImageLibraryFactory()
        response = client.get(
            "/api/v1/exercises/images/library/?search=zzz-aucun-resultat-zzz", **auth_headers(user)
        )
        assert response.status_code == 200
        assert response.json() == []

    def test_search_combines_with_default_ordering(self, client):
        """``?search=`` ne change pas le tri par défaut (order, label)."""
        user = UserFactory()
        ExerciseImageLibraryFactory(slug="test-image-z-b", label="AAA", order=20)
        ExerciseImageLibraryFactory(slug="test-image-a-a", label="ZZZ", order=10)
        response = client.get(
            "/api/v1/exercises/images/library/?search=test-image", **auth_headers(user)
        )
        assert response.status_code == 200
        slugs = [entry["slug"] for entry in response.json()]
        assert slugs.index("test-image-a-a") < slugs.index("test-image-z-b")


class TestSetImageLibraryChoice:
    def test_creator_sets_library_image_on_personal_exercise(self, client):
        user = UserFactory()
        exercise = ExerciseFactory(created_by=user)
        entry = ExerciseImageLibraryFactory(file="exercise-images/library/test.jpg")
        response = _set_image_json(client, user, exercise.pk, {"library_slug": entry.slug})
        assert response.status_code == 200, response.data
        body = response.json()
        assert body["image_url"] == "/media/exercise-images/library/test.jpg"
        assert body["image_library_slug"] == entry.slug
        exercise.refresh_from_db()
        assert exercise.image_library_id == entry.pk
        assert not exercise.image_upload

    def test_library_url_comes_from_seeded_exercise(self, client):
        """Un exercice GLOBAL seedé (avec photo de bibliothèque) l'expose dans sa série."""
        staff = UserFactory(is_staff=True)
        exercise = Exercise.objects.get(name="Squat")
        response = client.get(f"/api/v1/exercises/{exercise.pk}/", **auth_headers(staff))
        assert response.status_code == 200
        body = response.json()
        assert body["image_url"].startswith("/media/exercise-images/library/")
        assert body["image_library_slug"] == "squat-peak"
        assert body["image_url"].endswith("squat-peak.webp")

    def test_non_staff_cannot_set_image_on_global_exercise(self, client):
        user = UserFactory()
        exercise = ExerciseFactory(is_global=True)
        entry = ExerciseImageLibraryFactory()
        response = _set_image_json(client, user, exercise.pk, {"library_slug": entry.slug})
        assert response.status_code == 403

    def test_staff_sets_image_on_global_exercise(self, client):
        staff = UserFactory(is_staff=True)
        exercise = ExerciseFactory(is_global=True)
        entry = ExerciseImageLibraryFactory()
        response = _set_image_json(client, staff, exercise.pk, {"library_slug": entry.slug})
        assert response.status_code == 200
        assert response.json()["image_library_slug"] == entry.slug

    def test_other_user_gets_404_on_personal_exercise(self, client):
        other = UserFactory()
        exercise = ExerciseFactory()  # personnel d'un tiers
        entry = ExerciseImageLibraryFactory()
        response = _set_image_json(client, other, exercise.pk, {"library_slug": entry.slug})
        assert response.status_code == 404

    def test_unknown_slug_refused_without_write(self, client):
        user = UserFactory()
        exercise = ExerciseFactory(created_by=user)
        response = _set_image_json(client, user, exercise.pk, {"library_slug": "does-not-exist"})
        assert response.status_code == 400
        assert response.json()["error"]["code"] == "image_library_unknown"
        exercise.refresh_from_db()
        assert exercise.image_library is None

    def test_library_and_photo_together_refused(self, client):
        user = UserFactory()
        exercise = ExerciseFactory(created_by=user)
        entry = ExerciseImageLibraryFactory()
        response = _set_image_multipart(
            client,
            user,
            exercise.pk,
            {"library_slug": entry.slug, "photo": _photo()},
        )
        assert response.status_code == 400
        exercise.refresh_from_db()
        assert exercise.image_library is None
        assert not exercise.image_upload

    def test_null_slug_removes_photo(self, client):
        user = UserFactory()
        entry = ExerciseImageLibraryFactory()
        exercise = ExerciseFactory(created_by=user, image_library=entry)
        response = _set_image_json(client, user, exercise.pk, {"library_slug": None})
        assert response.status_code == 200, response.data
        body = response.json()
        assert body["image_url"] is None
        assert body["image_library_slug"] is None
        exercise.refresh_from_db()
        assert exercise.image_library is None

    def test_set_library_image_replaces_upload_and_deletes_old_file(self, client):
        user = UserFactory()
        exercise = ExerciseFactory(created_by=user)
        upload_response = _set_image_multipart(client, user, exercise.pk, {"photo": _photo()})
        assert upload_response.status_code == 200, upload_response.data
        exercise.refresh_from_db()
        old_name = exercise.image_upload.name
        assert default_storage.exists(old_name)
        entry = ExerciseImageLibraryFactory()
        response = _set_image_json(client, user, exercise.pk, {"library_slug": entry.slug})
        assert response.status_code == 200
        exercise.refresh_from_db()
        assert not exercise.image_upload
        assert not default_storage.exists(old_name)


class TestSetImageUpload:
    def test_creator_uploads_photo_on_personal_exercise(self, client):
        user = UserFactory()
        exercise = ExerciseFactory(created_by=user)
        response = _set_image_multipart(client, user, exercise.pk, {"photo": _photo()})
        assert response.status_code == 200, response.data
        body = response.json()
        assert body["image_url"].startswith("/media/exercise-images/upload/")
        assert body["image_library_slug"] is None
        exercise.refresh_from_db()
        assert exercise.image_upload.name.startswith("exercise-images/upload/")
        assert default_storage.exists(exercise.image_upload.name)

    def test_staff_uploads_photo_on_global_exercise(self, client):
        staff = UserFactory(is_staff=True)
        exercise = ExerciseFactory(is_global=True)
        response = _set_image_multipart(client, staff, exercise.pk, {"photo": _photo()})
        assert response.status_code == 200
        assert response.json()["image_url"].startswith("/media/exercise-images/upload/")

    def test_unauthorized_staff_cannot_upload_on_personal(self, client):
        staff = UserFactory(is_staff=True)
        exercise = ExerciseFactory()  # personnel d'un tiers
        response = _set_image_multipart(client, staff, exercise.pk, {"photo": _photo()})
        assert response.status_code == 404

    def test_wrong_content_type_refused_without_write(self, client):
        user = UserFactory()
        exercise = ExerciseFactory(created_by=user)
        response = _set_image_multipart(
            client,
            user,
            exercise.pk,
            {"photo": _photo(name="plan.pdf", content_type="application/pdf")},
        )
        assert response.status_code == 400
        exercise.refresh_from_db()
        assert not exercise.image_upload

    def test_oversized_photo_refused_without_write(self, client):
        user = UserFactory()
        exercise = ExerciseFactory(created_by=user)
        too_large = b"\x00" * (IMAGE_MAX_SIZE_BYTES + 1)
        response = _set_image_multipart(
            client,
            user,
            exercise.pk,
            {"photo": _photo(content=too_large)},
        )
        assert response.status_code == 400
        exercise.refresh_from_db()
        assert not exercise.image_upload

    def test_upload_replaces_library_choice_and_clears_slug(self, client):
        user = UserFactory()
        entry = ExerciseImageLibraryFactory()
        exercise = ExerciseFactory(created_by=user, image_library=entry)
        response = _set_image_multipart(client, user, exercise.pk, {"photo": _photo()})
        assert response.status_code == 200, response.data
        body = response.json()
        assert body["image_url"].startswith("/media/exercise-images/upload/")
        assert body["image_library_slug"] is None
        exercise.refresh_from_db()
        assert exercise.image_library is None

    def test_remove_after_upload_deletes_file(self, client):
        user = UserFactory()
        exercise = ExerciseFactory(created_by=user)
        response = _set_image_multipart(client, user, exercise.pk, {"photo": _photo()})
        assert response.status_code == 200
        exercise.refresh_from_db()
        old_name = exercise.image_upload.name
        assert default_storage.exists(old_name)
        response = _set_image_json(client, user, exercise.pk, {"library_slug": None})
        assert response.status_code == 200
        exercise.refresh_from_db()
        assert not exercise.image_upload
        assert not default_storage.exists(old_name)


class TestSeededExerciseImages:
    def test_library_entries_seeded_exercises_already_have_them(self):
        """Le seed associe 15 exercices à la bibliothèque — jamais les 3 cyclistes."""
        seeded = Exercise.objects.exclude(
            name__in=["Cycling Endurance", "Cycling Sprint", "Hill Climb"]
        )
        assert seeded.filter(image_library__isnull=False).count() == 15
        for exercise in seeded:
            assert exercise.image_library is not None
        cycling = Exercise.objects.filter(
            name__in=["Cycling Endurance", "Cycling Sprint", "Hill Climb"]
        )
        assert cycling.count() == 3
        for exercise in cycling:
            assert exercise.image_library is None
            assert not exercise.image_upload

    def test_anonymous_library_list_refused(self, client):
        assert client.get("/api/v1/exercises/images/library/").status_code == 401
