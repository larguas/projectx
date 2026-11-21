"""Tests de régression du schéma OpenAPI : feature 09 — caveats à racine et
épinglage des runs.

Le client frontend est généré depuis ``backend/openapi.yaml`` (drf-spectacular) :
un champ ou un endpoint absent du schéma est inaccessible côté client, alors que
le runtime le produit bien. Deux écarts rapportés par le frontend (F11) :

- la vue injecte ``caveats: string[]`` à la racine de
  ``GET /sessions/{id}/analytics/`` sans le déclarer → un cast documenté
  subsistait dans ``mapping.ts`` ;
- le service d'épinglage existait sans aucun endpoint routé.

Ces tests génèrent le schéma en mémoire et vérifient que la réponse 200 de
``sessions_analytics_latest`` porte bien ``caveats`` (tableau de chaînes) à
racine, et que les opérations ``sessions_analytics_run_pin`` (POST) /
``sessions_analytics_run_unpin`` (DELETE) existent sur la même URL.

La dérive du fichier committé est couverte séparément par ``make schema-check``.
"""

import pytest
from drf_spectacular.generators import SchemaGenerator

LATEST_ANALYTICS_PATH = "/api/v1/sessions/{id}/analytics/"
RUN_PIN_PATH = "/api/v1/sessions/{id}/analytics/runs/{run_id}/pin/"


@pytest.fixture(scope="module")
def openapi_schema() -> dict:
    """Schéma OpenAPI généré en mémoire (mêmes règles que ``manage.py spectacular``)."""
    return SchemaGenerator().get_schema(request=None, public=True)


def _response_component(openapi_schema: dict, operation: dict) -> tuple[str, dict]:
    """Composant référencé par la réponse 200 d'une opération."""
    response = operation["responses"]["200"]
    schema = response["content"]["application/json"]["schema"]
    ref = schema["$ref"].rsplit("/", 1)[-1]
    return ref, openapi_schema["components"]["schemas"][ref]


def test_latest_analytics_declares_root_caveats(openapi_schema):
    """La réponse de ``sessions_analytics_latest`` déclare ``caveats: string[]`` à racine."""
    operation = openapi_schema["paths"][LATEST_ANALYTICS_PATH]["get"]
    assert operation["operationId"] == "sessions_analytics_latest"

    ref, component = _response_component(openapi_schema, operation)
    # Un composant dédié (le run + caveats), pas le nu du ``AnalysisRun``.
    assert ref != "AnalysisRun"
    caveats = component["properties"]["caveats"]
    assert caveats == {
        "type": "array",
        "items": {"type": "string"},
        "readOnly": True,  # champ de réponse uniquement (injecté par la vue)
    }
    # Le reste du run est toujours documenté (hérité).
    for field in ("id", "status", "is_pinned", "results"):
        assert field in component["properties"]


def test_pin_unpin_operations_exist(openapi_schema):
    """POST épingle, DELETE dé-épingle : même URL, deux opérations documentées."""
    path_item = openapi_schema["paths"][RUN_PIN_PATH]
    post = path_item["post"]
    delete = path_item["delete"]

    assert post["operationId"] == "sessions_analytics_run_pin"
    assert delete["operationId"] == "sessions_analytics_run_unpin"

    # Les deux renvoient le run (composant ``AnalysisRun``) en 200.
    for operation in (post, delete):
        ref, _ = _response_component(openapi_schema, operation)
        assert ref == "AnalysisRun"
