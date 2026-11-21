"""Tests de régression du schéma OpenAPI : filtres de requête de
``GET /api/v1/athletes/{athlete_pk}/calibrations/``.

Le client frontend est généré depuis ``backend/openapi.yaml`` (drf-spectacular) :
un paramètre de requête absent du schéma est inaccessible côté client, alors que
la vue l'accepte bien en runtime (``AthleteCalibrationsQuerySerializer``, lu
dans ``AthleteCalibrationsView.get_queryset``). Ces tests génèrent le schéma en
mémoire et vérifient que l'opération GET porte bien les 3 filtres optionnels —
``setup``, ``type`` (avec ses choices ``mvc`` / ``rest_baseline``) et
``applicable`` — sans faire disparaître les paramètres existants
(``athlete_pk``, ``page``, ``page_size``).

La dérive du fichier committé est couverte séparément par ``make schema-check``.
"""

import pytest
from drf_spectacular.generators import SchemaGenerator

CALIBRATIONS_PATH = "/api/v1/athletes/{athlete_pk}/calibrations/"


@pytest.fixture(scope="module")
def openapi_schema() -> dict:
    """Schéma OpenAPI généré en mémoire (mêmes règles que ``manage.py spectacular``)."""
    return SchemaGenerator().get_schema(request=None, public=True)


def _get_parameters(openapi_schema: dict) -> dict[str, dict]:
    """Paramètres de l'opération GET calibrations, indexés par nom."""
    operation = openapi_schema["paths"][CALIBRATIONS_PATH]["get"]
    return {parameter["name"]: parameter for parameter in operation.get("parameters", [])}


def test_get_calibrations_declares_all_parameters(openapi_schema):
    """L'opération GET porte les 3 filtres optionnels en plus des paramètres existants."""
    parameters = _get_parameters(openapi_schema)
    assert set(parameters) == {"athlete_pk", "page", "page_size", "setup", "type", "applicable"}


def test_get_calibrations_filter_types_and_optionality(openapi_schema):
    """Chaque filtre a le bon type OpenAPI et reste optionnel (pas de ``required``)."""
    parameters = _get_parameters(openapi_schema)

    # Paramètre de chemin existant : inchangé, toujours requis.
    assert parameters["athlete_pk"]["in"] == "path"
    assert parameters["athlete_pk"].get("required") is True

    # Filtres optionnels : types attendus, jamais ``required``.
    assert parameters["setup"]["schema"] == {"type": "string", "format": "uuid"}
    assert "required" not in parameters["setup"]

    assert parameters["applicable"]["schema"] == {"type": "boolean"}
    assert "required" not in parameters["applicable"]


def test_get_calibrations_type_parameter_carries_choices(openapi_schema):
    """Le paramètre ``type`` émet bien ses choices (``mvc`` / ``rest_baseline``)."""
    parameters = _get_parameters(openapi_schema)
    schema = parameters["type"]["schema"]
    assert schema["type"] == "string"
    assert schema["enum"] == ["mvc", "rest_baseline"]
    assert "required" not in parameters["type"]
