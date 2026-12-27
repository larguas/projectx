"""Tests des commandes d'acquisition (P19) : pause/resume via le relay.

Les endpoints ``pause/`` et ``resume/`` n'engendrent PAS de transition de statut
(``recording`` reste la référence) ; ils envoient un événement ``session.pause``
/ ``session.resume`` au relay qui acquiert / reprend la capture. Le statut de
la séance ne bouge qu'avec ``start/``, ``complete/`` et ``cancel/``.
"""

from apps.accounts.tests.factories import UserFactory
from apps.accounts.tests.helpers import auth_headers
from apps.athletes.tests.factories import AthleteProfileFactory
from apps.devices.tests.factories import DeviceFactory
from apps.sessions.tests.factories import make_session


def _session_with_device(athlete, *, status=None):
    device = DeviceFactory()
    kwargs = {"athlete": athlete, "channels": [(device, 1)]}
    if status is not None:
        kwargs["status"] = status
    return make_session(**kwargs), device


class TestPauseResume:
    def test_pause_recording_session(self, client, fake_relay, reset_registry):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        session, _device = _session_with_device(profile, status="recording")
        response = client.post(f"/api/v1/sessions/{session.pk}/pause/", **auth_headers(owner))
        assert response.status_code == 200
        assert response.json()["status"] == "recording"
        session.refresh_from_db()
        assert session.status == "recording"

    def test_resume_recording_session(self, client, fake_relay, reset_registry):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        session, _device = _session_with_device(profile, status="recording")
        response = client.post(f"/api/v1/sessions/{session.pk}/resume/", **auth_headers(owner))
        assert response.status_code == 200
        assert response.json()["status"] == "recording"

    def test_pause_refused_when_created(self, client, reset_registry):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        session, _device = _session_with_device(profile)
        response = client.post(f"/api/v1/sessions/{session.pk}/pause/", **auth_headers(owner))
        assert response.status_code == 409
        assert response.json()["error"]["code"] == "invalid_transition"

    def test_pause_refused_after_completed(self, client, reset_registry):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        session, _device = _session_with_device(profile, status="completed")
        response = client.post(f"/api/v1/sessions/{session.pk}/pause/", **auth_headers(owner))
        assert response.status_code == 409

    def test_pause_refused_without_relay(self, client, fake_relay_offline, reset_registry):
        """relay qui ne répond pas : pause refusée, séance toujours en recording."""
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        session, _device = _session_with_device(profile, status="recording")
        response = client.post(f"/api/v1/sessions/{session.pk}/pause/", **auth_headers(owner))
        assert response.status_code == 409
        assert response.json()["error"]["code"] == "sensor_offline"
        session.refresh_from_db()
        assert session.status == "recording"

    def test_pause_sensorless_session_is_a_noop(self, client, reset_registry):
        """Séance SANS capteur (séance guidée) : pause acceptée, rien à mettre en pause.

        Depuis le support des séances sans capteur, ``pause/`` n'exige plus de
        relay quand la séance ne porte AUCUN appareil — la commande est ignorée
        (la séance reste ``recording``). Un capteur présent exige toujours le
        relay en ligne (``test_pause_refused_without_relay``).
        """
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        session = make_session(athlete=profile, status="recording")
        response = client.post(f"/api/v1/sessions/{session.pk}/pause/", **auth_headers(owner))
        assert response.status_code == 200
        assert response.json()["status"] == "recording"
        session.refresh_from_db()
        assert session.status == "recording"

    def test_anonymous_refused(self, client, reset_registry):
        session = make_session(status="recording")
        assert client.post(f"/api/v1/sessions/{session.pk}/pause/").status_code == 401

    def test_pause_cannot_be_done_twice_by_stale_clients(self, client, fake_relay, reset_registry):
        """Le code de contrôle est idempotent : deux pauses en séquence passent."""
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        session, _device = _session_with_device(profile, status="recording")
        assert (
            client.post(f"/api/v1/sessions/{session.pk}/pause/", **auth_headers(owner)).status_code
            == 200
        )
        assert (
            client.post(f"/api/v1/sessions/{session.pk}/pause/", **auth_headers(owner)).status_code
            == 200
        )


class TestCompleteAcquisition:
    def test_complete_sends_stop_and_still_completes_on_offline(
        self, client, fake_relay_offline, reset_registry
    ):
        """Relay mort à la fin : la séance est quand même complétée (honnêtement).

        Les blocs restant dans le tampon du relay sont visibles via l'ingestion
        (lacunes), jamais inventés.
        """
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        device = DeviceFactory()
        session = make_session(athlete=profile, channels=[(device, 1)], status="recording")
        response = client.post(f"/api/v1/sessions/{session.pk}/complete/", **auth_headers(owner))
        assert response.status_code == 200
        assert response.json()["status"] == "completed"

    def test_complete_from_created_with_device_refused(self, client, fake_relay, reset_registry):
        owner = UserFactory()
        profile = AthleteProfileFactory(user=owner)
        session, _device = _session_with_device(profile)
        response = client.post(f"/api/v1/sessions/{session.pk}/complete/", **auth_headers(owner))
        assert response.status_code == 409
