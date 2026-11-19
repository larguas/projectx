"""Configuration des tests de la feature 09 : accès BDD actif sur tous les items."""

import pytest


def pytest_collection_modifyitems(items):
    for item in items:
        item.add_marker(pytest.mark.django_db)
