"""Configuration des tests de la feature 16 (app ``coach_ai``).

Même pattern que ``apps/bodyweight/tests/conftest.py`` : marqueur
``django_db`` appliqué à tous les tests du paquet, cache de throttling vidé
entre les tests.

Le Coach IA est activé par défaut en mode ``fixture`` (réponses
déterministes, AUCUN réseau) — les tests du pipeline réel (client LLM,
réparation) injectent un ``httpx.MockTransport`` (voir ``test_llm.py``).
"""

import pytest
from django.core.cache import cache


def pytest_collection_modifyitems(items):
    for item in items:
        item.add_marker(pytest.mark.django_db)


@pytest.fixture(autouse=True)
def _clear_throttle_cache():
    """Évite la contamination entre tests du cache de throttling (locmem)."""
    cache.clear()
    yield
    cache.clear()


@pytest.fixture(autouse=True)
def _coach_ai_fixture_mode(settings):
    """Feature activée + mode fixture (déterministe, sans réseau)."""
    settings.AI_COACH_ENABLED = True
    settings.AI_COACH_FIXTURE = True
