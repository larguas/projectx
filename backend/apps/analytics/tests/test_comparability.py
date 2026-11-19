"""Comparabilité de deux séances (``GET /api/v1/athletes/{id}/comparability/?a=&b=``).

Les cinq niveaux de ``compare_setups`` + caveats stables :
- ``identical`` : même setup ;
- ``equivalent`` : deux setups détaillés alignés (muscle/côté, distances, modèle) ;
- ``approximate`` : correspondance identique mais au moins un setup simple ;
- ``different`` : correspondance muscle/côté différente ;
- ``unknown`` : une séance sans setup déclaré (+ caveat ``setup_not_declared_*``).
"""

from apps.accounts.tests.helpers import auth_headers
from apps.athletes.tests.factories import AthleteProfileFactory
from apps.devices.tests.factories import DeviceFactory, DeviceModelFactory
from apps.exercises.tests.factories import MuscleFactory
from apps.sessions.models import Session
from apps.sessions.tests.factories import SessionFactory
from apps.setups.models import SensorSetup, SetupChannel
from apps.setups.tests.factories import SensorSetupFactory


def _detailed_setup(profile, name, device, pairs, distance=20):
    """Setup détaillé : un canal par (muscle, côté), distance + capteur déclarés."""
    setup = SensorSetupFactory(
        athlete=profile, name=name, detail_level=SensorSetup.DetailLevel.DETAILED
    )
    for channel_id, (muscle, side) in enumerate(pairs, start=1):
        SetupChannel.objects.create(
            setup=setup,
            device=device,
            channel_id=channel_id,
            muscle=muscle,
            side=side,
            inter_electrode_distance_mm=distance,
        )
    return setup


def _session(profile, setup, device=None):
    session = SessionFactory(
        athlete=profile,
        created_by=profile.user,
        status=Session.Status.RECORDING,
        setup=setup,
    )
    if device is not None:
        from apps.sessions.models import SessionDevice

        SessionDevice.objects.create(
            session=session, device=device, role=SessionDevice.Role.PRIMARY
        )
    return session


def _compare(client, profile, a_pk, b_pk):
    response = client.get(
        f"/api/v1/athletes/{profile.pk}/comparability/?a={a_pk}&b={b_pk}",
        **auth_headers(profile.user),
    )
    assert response.status_code == 200, response.data
    return response.data


class TestComparabilityLevels:
    def test_identical_same_setup(self, client):
        profile = AthleteProfileFactory()
        setup = SensorSetupFactory(athlete=profile)
        a, b = _session(profile, setup), _session(profile, setup)

        data = _compare(client, profile, a.pk, b.pk)
        assert data["setup_comparison"]["level"] == "identical"

    def test_equivalent_two_detailed_aligned(self, client):
        """Deux setups détaillés de lignées différentes mais alignés."""
        profile = AthleteProfileFactory()
        device = DeviceFactory()
        muscle = MuscleFactory()
        pairs = [(muscle, SetupChannel.Side.LEFT)]
        setup_a = _detailed_setup(profile, "Épaule A", device, pairs)
        setup_b = _detailed_setup(profile, "Épaule B", device, pairs)
        a, b = _session(profile, setup_a, device), _session(profile, setup_b, device)

        data = _compare(client, profile, a.pk, b.pk)
        assert data["setup_comparison"]["level"] == "equivalent"
        assert data["device_model_match"] is True
        # Aucun des deux setups n'est calibré : caveat stable de chaque côté.
        assert "no_applicable_calibration_a" in data["caveats"]
        assert "no_applicable_calibration_b" in data["caveats"]

    def test_approximate_one_simple(self, client):
        """Correspondance identique mais un setup en mode simple."""
        profile = AthleteProfileFactory()
        device = DeviceFactory()
        muscle = MuscleFactory()
        side = SetupChannel.Side.RIGHT
        detailed = _detailed_setup(profile, "Cuisse X", device, [(muscle, side)])
        simple = SensorSetupFactory(
            athlete=profile, name="Cuisse Y", detail_level=SensorSetup.DetailLevel.SIMPLE
        )
        SetupChannel.objects.create(setup=simple, channel_id=1, muscle=muscle, side=side)
        a, b = _session(profile, detailed), _session(profile, simple)

        data = _compare(client, profile, a.pk, b.pk)
        assert data["setup_comparison"]["level"] == "approximate"

    def test_different_muscle_mapping(self, client):
        """Correspondance muscle/côté différente."""
        profile = AthleteProfileFactory()
        device = DeviceFactory()
        muscle_a, muscle_b = MuscleFactory(), MuscleFactory()
        setup_a = _detailed_setup(profile, "M1", device, [(muscle_a, SetupChannel.Side.LEFT)])
        setup_b = _detailed_setup(profile, "M2", device, [(muscle_b, SetupChannel.Side.LEFT)])
        a, b = _session(profile, setup_a), _session(profile, setup_b)

        data = _compare(client, profile, a.pk, b.pk)
        assert data["setup_comparison"]["level"] == "different"

    def test_unknown_session_without_setup(self, client):
        """Séance sans setup : niveau ``unknown`` + caveat ``setup_not_declared_*``."""
        profile = AthleteProfileFactory()
        setup = SensorSetupFactory(athlete=profile)
        a = _session(profile, setup)
        b = SessionFactory(
            athlete=profile, created_by=profile.user, status=Session.Status.RECORDING
        )

        data = _compare(client, profile, a.pk, b.pk)
        assert data["setup_comparison"]["level"] == "unknown"
        assert "setup_not_declared_b" in data["caveats"]
        assert "no_applicable_calibration_a" in data["caveats"]


class TestComparabilityCaveats:
    def test_device_model_mismatch(self, client):
        """Même setup, deux modèles d'appareil différents : caveat explicite."""
        profile = AthleteProfileFactory()
        model_a = DeviceModelFactory(manufacturer="EMG", name="model_x")
        model_b = DeviceModelFactory(manufacturer="IMU", name="model_y")
        setup = SensorSetupFactory(athlete=profile)
        a = _session(profile, setup)
        b = _session(profile, setup)
        from apps.sessions.models import SessionDevice

        SessionDevice.objects.create(
            session=a, device=DeviceFactory(device_model=model_a), role=SessionDevice.Role.PRIMARY
        )
        SessionDevice.objects.create(
            session=b, device=DeviceFactory(device_model=model_b), role=SessionDevice.Role.PRIMARY
        )

        data = _compare(client, profile, a.pk, b.pk)
        assert data["setup_comparison"]["level"] == "identical"
        assert data["device_model_match"] is False
        assert "device_model_mismatch" in data["caveats"]

    def test_missing_params_rejected(self, client):
        """Sans ``a``/``b`` : 400."""
        profile = AthleteProfileFactory()
        response = client.get(
            f"/api/v1/athletes/{profile.pk}/comparability/", **auth_headers(profile.user)
        )
        assert response.status_code == 400

    def test_other_athlete_session_invisible(self, client):
        """Séance d'un autre sportif : 404 (l'existence n'est pas révélée)."""
        from apps.accounts.tests.factories import UserFactory

        profile = AthleteProfileFactory()
        other_profile = AthleteProfileFactory(user=UserFactory())
        setup = SensorSetupFactory(athlete=profile)
        a = _session(profile, setup)
        b = _session(other_profile, SensorSetupFactory(athlete=other_profile))

        response = client.get(
            f"/api/v1/athletes/{profile.pk}/comparability/?a={a.pk}&b={b.pk}",
            **auth_headers(profile.user),
        )
        assert response.status_code == 404
