"""Nullabilité des références dans le schéma OpenAPI (doc de correction 12).

Des FK ``null=True`` doivent être émises ``nullable: true`` dans le schéma :
sinon les valeurs ``null`` renvoyées à l'exécution cassent le client frontend
généré depuis ``openapi.yaml``. Le test génère le schéma en direct (la dérive
sur le fichier committé est par ailleurs détectée par ``make schema-check``).

Les références NON nullables sont aussi verrouillées : la correction ne devait
toucher que les 6 FK concernées (pas d'élargissement de la nullabilité).
"""

import pytest
from drf_spectacular.generators import SchemaGenerator

# (composant, champ) — les 6 FK ``null=True`` exposées en lecture.
NULLABLE_REFERENCES = [
    ("SessionList", "setup"),
    ("SessionList", "exercise"),
    ("SessionList", "workout"),
    ("SessionDetail", "setup"),
    ("SessionDetail", "exercise"),
    ("SessionDetail", "workout"),
    ("SensorSetup", "parent"),
    ("SetupChannel", "device"),
    ("Workout", "athlete"),
]

# (composant, champ) — FK ``null=False`` : la nullabilité ne doit PAS y apparaître.
NON_NULLABLE_REFERENCES = [
    ("SessionList", "athlete"),
    ("SessionDetail", "athlete"),
    ("SensorSetup", "athlete"),
    ("SetupChannel", "muscle"),
    ("WorkoutExercise", "exercise"),
]


@pytest.fixture(scope="module")
def openapi_schema():
    return SchemaGenerator().get_schema(request=None, public=True)


def _property(schema: dict, component: str, field: str) -> dict:
    return schema["components"]["schemas"][component]["properties"][field]


@pytest.mark.parametrize(("component", "field"), NULLABLE_REFERENCES)
def test_nullable_fk_is_nullable_in_schema(openapi_schema, component, field):
    assert _property(openapi_schema, component, field).get("nullable") is True


@pytest.mark.parametrize(("component", "field"), NON_NULLABLE_REFERENCES)
def test_non_nullable_ref_stays_non_nullable(openapi_schema, component, field):
    assert "nullable" not in _property(openapi_schema, component, field)
