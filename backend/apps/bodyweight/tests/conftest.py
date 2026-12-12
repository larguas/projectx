"""Configuration des tests de la feature 15 (app ``bodyweight``) : accès BDD actif.

Même pattern que ``apps/notifications/tests/conftest.py`` et
``apps/sessions/tests/conftest.py`` : le marqueur ``django_db`` est appliqué à
tous les tests du paquet, et le cache de throttling est vidé entre les tests
(isolation locmem).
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
