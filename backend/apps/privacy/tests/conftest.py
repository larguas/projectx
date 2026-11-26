"""Configuration des tests de la feature 14 (app ``privacy``).

Accès BDD actif par défaut + cache vidé entre les tests (throttlage).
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
