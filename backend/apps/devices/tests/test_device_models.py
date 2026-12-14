"""Tests du catalogue : ``GET /api/v1/device-models/`` (lecture seule).

Le catalogue est visible par tout utilisateur authentifié ; il est géré en
admin et n'admet aucune écriture via l'API (405 sur POST/PUT/PATCH/DELETE).
"""

from apps.accounts.tests.factories import UserFactory
from apps.accounts.tests.helpers import auth_headers, post_json
from apps.devices.tests.factories import DeviceModelFactory


class TestDeviceModelCatalog:
    def test_anonymous_refused(self, client):
        response = client.get("/api/v1/device-models/")
        assert response.status_code == 401

    def test_seed_prototype_v1_present(self, client):
        """Le modèle seedé par la migration de données est présent dans le catalogue."""
        user = UserFactory()
        response = client.get("/api/v1/device-models/", **auth_headers(user))
        assert response.status_code == 200
        results = response.json()["results"]
        prototype = next(d for d in results if d["name"] == "prototype_v1")
        assert prototype["manufacturer"] == "EMG"
        assert prototype["connection_types"] == ["ble"]
        assert prototype["capabilities"]["emg_channels_max"] == 8

    def test_lists_all_models(self, client):
        user = UserFactory()
        model_a = DeviceModelFactory()
        model_b = DeviceModelFactory()
        response = client.get("/api/v1/device-models/", **auth_headers(user))
        ids = {d["id"] for d in response.json()["results"]}
        assert {str(model_a.pk), str(model_b.pk)} <= ids

    def test_filter_by_manufacturer(self, client):
        user = UserFactory()
        model = DeviceModelFactory(manufacturer="Acme")
        DeviceModelFactory(manufacturer="Autre")
        response = client.get("/api/v1/device-models/?manufacturer=Acme", **auth_headers(user))
        assert [d["id"] for d in response.json()["results"]] == [str(model.pk)]

    def test_catalog_is_read_only(self, client):
        user = UserFactory()
        response = post_json(
            client,
            "/api/v1/device-models/",
            {"manufacturer": "X", "name": "y"},
            **auth_headers(user),
        )
        assert response.status_code == 405


class TestDeviceModelTemporary:
    """P08 — modèle temporaire (capteur de test) : flag explicite, exposé en lecture."""

    def test_temporary_flag_exposed_readonly(self, client):
        user = UserFactory()
        model = DeviceModelFactory(temporary=True)
        response = client.get("/api/v1/device-models/", **auth_headers(user))
        assert response.status_code == 200
        entry = next(d for d in response.json()["results"] if d["id"] == str(model.pk))
        assert entry["temporary"] is True

    def test_non_temporary_default_false(self, client):
        user = UserFactory()
        model = DeviceModelFactory(temporary=False)
        response = client.get("/api/v1/device-models/", **auth_headers(user))
        assert response.status_code == 200
        entry = next(d for d in response.json()["results"] if d["id"] == str(model.pk))
        assert entry["temporary"] is False

    def test_myo_ware_seeded_model_is_temporary_with_331hz(self):
        """Le modèle MyoWare 2.0 seedé (capteur de test) est marqué temporaire."""
        from apps.devices.models import DeviceModel

        model = DeviceModel.objects.get(manufacturer="SparkFun", name="MyoWare 2.0")
        assert model.temporary is True
        assert model.capabilities["sample_rates"] == [331]


class TestMyoXSeedModel:
    """MyoX (capteur maison sEMG 2 canaux + IMU) — seedé non temporaire (P08)."""

    def test_myo_x_seeded_model_present_with_expected_capabilities(self):
        """Le modèle MyoX seedé existe, non temporaire, avec les capacités du contrat fil."""
        from apps.devices.models import DeviceModel

        model = DeviceModel.objects.get(manufacturer="EMG", name="MyoX")
        # Non temporaire : le MyoX fournit un vrai numéro de série (DIS 0x180A).
        assert model.temporary is False
        assert model.protocol_version == 1
        assert model.connection_types == ["ble"]
        capabilities = model.capabilities
        assert capabilities["emg_channels_max"] == 2
        assert capabilities["imu"] is True
        assert capabilities["sample_rates"] == [2000, 500]
        assert capabilities["resolution_bits"] == 16

    def test_myo_x_visible_in_read_only_catalog(self, client):
        """MyoX apparaît dans le catalogue en lecture seule avec ses capacités."""
        user = UserFactory()
        response = client.get("/api/v1/device-models/", **auth_headers(user))
        assert response.status_code == 200
        myox = next(d for d in response.json()["results"] if d["name"] == "MyoX")
        assert myox["manufacturer"] == "EMG"
        assert myox["temporary"] is False
        assert myox["capabilities"]["emg_channels_max"] == 2
        assert myox["capabilities"]["imu"] is True
        assert myox["capabilities"]["sample_rates"] == [2000, 500]
