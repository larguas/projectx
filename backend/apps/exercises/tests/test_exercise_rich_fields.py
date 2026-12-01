"""Tests : exposition des champs riches et de l'animation dans ``ExerciseSerializer``.

Le détail d'un exercice doit renvoyer les champs du catalogue (instructions,
équipement, zone du corps, catégorie) et l'URL servie de la boucle d'animation
(``animation_url``, sous ``/media/``), ou ``None`` quand il n'y en a pas.
"""

from django.core.files.base import ContentFile

from apps.accounts.tests.factories import UserFactory
from apps.accounts.tests.helpers import auth_headers
from apps.exercises.tests.factories import ExerciseFactory


class TestRichFields:
    def test_rich_fields_are_exposed(self, client):
        user = UserFactory()
        exercise = ExerciseFactory(
            created_by=user,
            is_global=True,
            instructions=["Première étape.", "Deuxième étape."],
            equipment="dumbbell",
            body_part="chest",
            category="strength",
        )

        response = client.get(f"/api/v1/exercises/{exercise.pk}/", **auth_headers(user))
        assert response.status_code == 200, response.data
        payload = response.json()
        assert payload["instructions"] == ["Première étape.", "Deuxième étape."]
        assert payload["equipment"] == "dumbbell"
        assert payload["body_part"] == "chest"
        assert payload["category"] == "strength"
        # Sans animation, l'URL est absente (null) — le frontend retombe sur la photo.
        assert payload["animation_url"] is None

    def test_animation_url_is_served_under_media(self, client):
        user = UserFactory()
        exercise = ExerciseFactory(created_by=user, is_global=True)
        exercise.animation_upload.save("demo.mp4", ContentFile(b"fake-video-bytes"), save=True)

        response = client.get(f"/api/v1/exercises/{exercise.pk}/", **auth_headers(user))
        assert response.status_code == 200, response.data
        url = response.json()["animation_url"]
        assert url is not None
        assert url.startswith("/media/exercise-media/clip/")
        assert url.endswith(".mp4")
