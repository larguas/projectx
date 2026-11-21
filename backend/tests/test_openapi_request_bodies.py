"""Tests de régression du schéma OpenAPI : ``requestBody`` des opérations d'écriture.

Le client frontend est généré depuis ``backend/openapi.yaml`` (drf-spectacular) :
une opération sans ``requestBody`` produit un type ``requestBody?: never``
inutilisable côté client (corrections 09/10/11). Ces tests génèrent le schéma
en mémoire et vérifient que chaque opération de création / mise à jour
partielle référence bien le sérialiseur réellement utilisé par la vue — et
non l'inférence depuis ``serializer_class`` (sérialiseur de lecture, souvent
incomplet ou faux).

La dérive du fichier committé est couverte séparément par ``make schema-check``.
"""

import pytest
from drf_spectacular.generators import SchemaGenerator


@pytest.fixture(scope="module")
def openapi_schema() -> dict:
    """Schéma OpenAPI généré en mémoire (mêmes règles que ``manage.py spectacular``)."""
    return SchemaGenerator().get_schema(request=None, public=True)


def _request_ref(openapi_schema: dict, path: str, method: str) -> str | None:
    """Référence du composant ``requestBody`` (application/json) d'une opération."""
    operation = openapi_schema["paths"][path][method]
    content = operation.get("requestBody", {}).get("content", {})
    json_media = content.get("application/json")
    if json_media is None:
        return None
    return json_media["schema"].get("$ref")


@pytest.mark.parametrize(
    ("path", "method", "expected_ref"),
    [
        # Correction 10 : POST de création des endpoints listes.
        pytest.param(
            "/api/v1/devices/",
            "post",
            "#/components/schemas/CreateDeviceRequest",
            id="devices_create",
        ),
        pytest.param(
            "/api/v1/exercises/",
            "post",
            "#/components/schemas/CreateExerciseRequest",
            id="exercises_create",
        ),
        pytest.param(
            "/api/v1/workouts/",
            "post",
            "#/components/schemas/CreateWorkoutRequest",
            id="workouts_create",
        ),
        pytest.param(
            "/api/v1/sessions/",
            "post",
            "#/components/schemas/SessionCreateRequest",
            id="sessions_create",
        ),
        pytest.param(
            "/api/v1/setups/",
            "post",
            "#/components/schemas/CreateSetupRequest",
            id="setups_create",
        ),
        # POST de création des annotations (route imbriquée) : idem corrections
        # 09/10, le décorateur est porté par `post` et non l'override `create`.
        pytest.param(
            "/api/v1/sessions/{id}/annotations/",
            "post",
            "#/components/schemas/AnnotationCreateRequest",
            id="session_annotations_create",
        ),
    ],
)
def test_create_operations_have_request_body(openapi_schema, path, method, expected_ref):
    """Chaque POST de création émet un ``requestBody`` pointant le bon sérialiseur."""
    assert _request_ref(openapi_schema, path, method) == expected_ref


@pytest.mark.parametrize(
    ("path", "method", "expected_ref"),
    [
        # Correction 11 : PATCH de mise à jour partielle des vues détail.
        pytest.param(
            "/api/v1/devices/{id}/",
            "patch",
            "#/components/schemas/PatchedDeviceRequest",
            id="devices_partial_update",
        ),
        pytest.param(
            "/api/v1/exercises/{id}/",
            "patch",
            "#/components/schemas/PatchedUpdateExerciseRequest",
            id="exercises_partial_update",
        ),
        pytest.param(
            "/api/v1/workouts/{id}/",
            "patch",
            "#/components/schemas/PatchedUpdateWorkoutRequest",
            id="workouts_partial_update",
        ),
        pytest.param(
            "/api/v1/sessions/{id}/",
            "patch",
            "#/components/schemas/PatchedSessionUpdateRequest",
            id="sessions_partial_update",
        ),
        pytest.param(
            "/api/v1/setups/{id}/",
            "patch",
            "#/components/schemas/PatchedUpdateSetupRequest",
            id="setups_partial_update",
        ),
        # PATCH de mise à jour partielle des annotations (route imbriquée) : idem
        # correction 11 — drf-spectacular préfixe ``Patched`` et rend tous les
        # champs optionnels.
        pytest.param(
            "/api/v1/sessions/{id}/annotations/{aid}/",
            "patch",
            "#/components/schemas/PatchedAnnotationUpdateRequest",
            id="session_annotations_partial_update",
        ),
    ],
)
def test_partial_update_operations_have_request_body(openapi_schema, path, method, expected_ref):
    """Chaque PATCH de détail émet un ``requestBody`` pointant le bon sérialiseur."""
    assert _request_ref(openapi_schema, path, method) == expected_ref
