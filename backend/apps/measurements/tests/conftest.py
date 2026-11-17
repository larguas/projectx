"""Configuration des tests de la feature 07 (app ``measurements``) : accès BDD actif."""

import pytest
from django.core.cache import cache

from apps.devices.tests.factories import DeviceFactory
from apps.measurements.tests.helpers import setup_session


def pytest_collection_modifyitems(items):
    for item in items:
        item.add_marker(pytest.mark.django_db)


@pytest.fixture(autouse=True)
def _clear_throttle_cache():
    """Évite la contamination entre tests du cache de throttling (scope ``ingest``)."""
    cache.clear()
    yield
    cache.clear()


@pytest.fixture()
def device():
    return DeviceFactory()


@pytest.fixture()
def owner(device):
    """Séance ``recording`` à un appareil EMG 2 canaux ; ``(user, session)``."""
    session = setup_session(devices_channels={device: [(1, "emg_raw"), (2, "emg_raw")]})
    return session.athlete.user, session
