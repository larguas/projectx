"""Aides aux tests de la feature 09 (app ``analytics``).

Séances COHÉRENTES et données DÉTERMINISTES : blocs du protocole v1.0 à
échantillons explicites (calibrations repos/MVC) ou via la formule de
``make_block`` (e2e, idempotence). La chaîne Celery ``finalize | dispatch``
tourne EAGER en test : ``complete()`` renvoie une séance dont le run
automatique est déjà exécuté.
"""

from __future__ import annotations

from datetime import timedelta

from apps.accounts.tests.factories import UserFactory
from apps.devices.tests.factories import DeviceFactory
from apps.measurements.tests.helpers import BASE_TIME, _iso, make_block, setup_session
from apps.sessions.models import Session, SessionChannel, SessionDevice


def custom_block(
    session,
    device,
    *,
    sequence_number=0,
    data_type="emg_raw",
    sample_rate=500.0,
    units="raw",
    channels=None,
):
    """Bloc du protocole v1.0 à échantillons EXPLICITES : ``{numéro: [valeurs]}``."""
    if channels is None:
        channels = {1: list(range(500))}
    ts = BASE_TIME + timedelta(milliseconds=sequence_number * 20)
    return {
        "protocol_version": "1.0",
        "session_id": str(session.pk),
        "device_id": str(device.pk),
        "sequence_number": sequence_number,
        "acquisition_timestamp": _iso(ts),
        "client_sent_at": _iso(ts),
        "sample_rate": sample_rate,
        "data_type": data_type,
        "channels": [
            {"channel_id": f"ch_{ch:02d}", "units": units, "samples": list(samples)}
            for ch, samples in sorted(channels.items())
        ],
    }


def ingest(client, user, session, blocks):
    """Envoie des blocs (``POST .../data/``) et vérifie l'accusé 200."""
    from apps.accounts.tests.helpers import auth_headers, post_json

    payload = blocks if len(blocks) > 1 else blocks[0]
    response = post_json(
        client, f"/api/v1/sessions/{session.pk}/data/", payload, **auth_headers(user)
    )
    assert response.status_code == 200, response.data
    return response


def complete(client, user, session):
    """Termine la séance via l'API ; la chaîne EAGER a déjà joué l'analyse."""
    from apps.accounts.tests.helpers import auth_headers

    response = client.post(f"/api/v1/sessions/{session.pk}/complete/", **auth_headers(user))
    assert response.status_code == 200, response.data
    session.refresh_from_db()
    return session


def completed_emg_session(
    client, *, user=None, device=None, n_blocks=2, n_samples=500, channels=(1, 2)
):
    """Séance ``completed`` avec EMG déterministe (2 s à 500 Hz par défaut)."""
    if user is None:
        user = UserFactory()
    if device is None:
        device = DeviceFactory()
    session = setup_session(
        devices_channels={device: [(n, "emg_raw") for n in channels]},
        status=Session.Status.RECORDING,
        user=user,
    )
    blocks = [
        make_block(
            session, device, sequence_number=seq, n_samples=n_samples, channel_ids=list(channels)
        )
        for seq in range(n_blocks)
    ]
    ingest(client, user, session, blocks)
    complete(client, user, session)
    return user, session


def calibration_session(
    *, user=None, device=None, channels=(1,), calibration_type="mvc", setup=None
):
    """Séance ``calibration`` RECORDING : setup + canaux rattachés au placement.

    Retourne ``(user, session, setup)`` — les canaux de séance portent leur
    ``setup_channel`` (condition sine qua non pour persister une calibration).
    """
    from apps.athletes.tests.factories import AthleteProfileFactory
    from apps.sessions.tests.factories import SessionFactory
    from apps.setups.tests.factories import SensorSetupFactory, SetupChannelFactory

    if user is None:
        user = UserFactory()
    profile = AthleteProfileFactory(user=user)
    if device is None:
        device = DeviceFactory()
    if setup is None:
        setup = SensorSetupFactory(athlete=profile)
    session = SessionFactory(
        athlete=profile,
        created_by=user,
        status=Session.Status.RECORDING,
        session_type=Session.SessionType.CALIBRATION,
        calibration_type=calibration_type,
        setup=setup,
    )
    SessionDevice.objects.create(session=session, device=device, role=SessionDevice.Role.PRIMARY)
    for number in channels:
        sc = SetupChannelFactory(setup=setup, channel_id=number)
        SessionChannel.objects.create(
            session=session,
            device=device,
            channel_id=number,
            data_type="emg_raw",
            muscle=sc.muscle,
            side=sc.side,
            setup_channel=sc,
        )
    return user, session, setup


def mvc_samples(n: int = 2000) -> list[float]:
    """Signal de calibration MVC : repos bas (80 %) puis contraction forte (20 %).

    Pic du RMS glissant ≫ moyenne (ratio > 3, porte de qualité franchie) ;
    amplitudes bien loin de la pleine échelle ADC ±32768.
    """
    split = int(n * 0.8)
    low = [((i * 7) % 201) - 100 for i in range(split)]
    high = [4000 + ((i * 13) % 8001) for i in range(n - split)]
    return low + high


def weak_samples(n: int = 2000) -> list[float]:
    """Signal à amplitude constante : pic ≈ repos → effort « trop faible »."""
    return [((i * 7) % 1001) - 500 for i in range(n)]


def saturated_samples(n: int = 2000) -> list[float]:
    """≥ 5 % des échantillons hors pleine échelle ADC → canal saturé."""
    return [32768 if i % 7 == 0 else ((i * 7) % 1001) - 500 for i in range(n)]
