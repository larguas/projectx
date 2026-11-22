"""Tests de régression du schéma OpenAPI : feature 09 — caveats à racine,
épinglage des runs et réponse typée de l'endpoint de signaux.

Le client frontend est généré depuis ``backend/openapi.yaml`` (drf-spectacular) :
un champ ou un endpoint absent du schéma est inaccessible côté client, alors que
le runtime le produit bien. Trois écarts rapportés par le frontend (F11/F12) :

- la vue injecte ``caveats: string[]`` à la racine de
  ``GET /sessions/{id}/analytics/`` sans le déclarer → un cast documenté
  subsistait dans ``mapping.ts`` ;
- le service d'épinglage existait sans aucun endpoint routé ;
- la réponse 200 de ``GET /sessions/{id}/signals/`` était documentée par
  ``OpenApiTypes.OBJECT`` (objet nu, ``additionalProperties: {}``) → client
  généré sans types pour cette réponse (mapping défensif local en attendant).

Ces tests génèrent le schéma en mémoire et vérifient que la réponse 200 de
``sessions_analytics_latest`` porte bien ``caveats`` (tableau de chaînes) à
racine, que les opérations ``sessions_analytics_run_pin`` (POST) /
``sessions_analytics_run_unpin`` (DELETE) existent sur la même URL, et que la
réponse 200 de ``sessions_signals_decimated`` référence un composant dédié
typé (flux → canaux décimés).

La dérive du fichier committé est couverte séparément par ``make schema-check``.
"""

import pytest
from drf_spectacular.generators import SchemaGenerator

LATEST_ANALYTICS_PATH = "/api/v1/sessions/{id}/analytics/"
RUN_PIN_PATH = "/api/v1/sessions/{id}/analytics/runs/{run_id}/pin/"
SIGNALS_PATH = "/api/v1/sessions/{id}/signals/"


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


def test_signals_response_is_typed(openapi_schema):
    """La réponse de ``sessions_signals_decimated`` est typée (correction 22).

    Avant : ``OpenApiTypes.OBJECT`` → objet nu inline (``additionalProperties: {}``)
    → le client généré frontend ne recevait aucun type pour cette réponse.
    """
    operation = openapi_schema["paths"][SIGNALS_PATH]["get"]
    assert operation["operationId"] == "sessions_signals_decimated"

    # ``_response_component`` exige un ``$ref`` : un objet nu inline ferait
    # échouer le test (régression du ``OpenApiTypes.OBJECT``).
    ref, component = _response_component(openapi_schema, operation)
    assert ref == "SessionSignals"
    schemas = openapi_schema["components"]["schemas"]

    assert component["properties"]["session_id"] == {
        "type": "string",
        "format": "uuid",
        "readOnly": True,
    }
    assert component["properties"]["streams"]["items"]["$ref"].endswith("/SessionSignalStream")

    stream = schemas["SessionSignalStream"]["properties"]
    assert stream["device_id"] == {"type": "string", "format": "uuid", "readOnly": True}
    assert stream["data_type"] == {"type": "string", "readOnly": True}
    assert stream["sample_rate"] == {"type": "number", "format": "double", "readOnly": True}
    assert stream["units"] == {"type": "string", "nullable": True, "readOnly": True}
    assert stream["channels"]["items"]["$ref"].endswith("/SessionSignalChannel")

    channel = schemas["SessionSignalChannel"]["properties"]
    # ``channel`` : numéro de canal de séance (null pour les lignes non mappées).
    assert channel["channel"] == {"type": "integer", "nullable": True, "readOnly": True}
    assert channel["label"] == {"type": "string", "readOnly": True}
    # Bornes secondes : null si la plage filtrée est vide.
    assert channel["start_s"] == {
        "type": "number",
        "format": "double",
        "nullable": True,
        "readOnly": True,
    }
    assert channel["end_s"] == {
        "type": "number",
        "format": "double",
        "nullable": True,
        "readOnly": True,
    }
    assert channel["n_points"] == {"type": "integer", "readOnly": True}
    # Enveloppe min/max par bucket : ``min``/``max`` peuvent porter null sur un
    # point non fini (jamais de NaN en sortie API).
    assert channel["times"]["items"] == {"type": "number", "format": "double"}
    assert channel["min"]["items"] == {"type": "number", "format": "double", "nullable": True}
    assert channel["max"]["items"] == {"type": "number", "format": "double", "nullable": True}
