"""Aides aux tests de la feature 07 (app ``measurements``).

Construit des séances COHÉRENTES (appareils + canaux déclarés, statut) et des
blocs du protocole v1.0 DÉTERMINISTES (mêmes entrées → mêmes échantillons,
donc même checksum — indispensable aux tests d'idempotence).
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

from apps.accounts.tests.factories import UserFactory
from apps.devices.models import Device
from apps.devices.tests.factories import DeviceFactory, DeviceModelFactory
from apps.exercises.tests.factories import MuscleFactory
from apps.sessions.models import Session, SessionChannel, SessionDevice
from apps.sessions.tests.factories import SessionFactory

#: Instant de référence des horodatages de bloc (déterministe).
BASE_TIME = datetime(2026, 11, 9, 10, 0, 0, tzinfo=UTC)


def _iso(value: datetime) -> str:
    return value.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"


def setup_session(
    *,
    devices_channels: dict[Device, list[tuple[int, str]]],
    status: str = Session.Status.RECORDING,
    user=None,
) -> Session:
    """Séance avec appareils et canaux déclarés (invariant « appareils == canaux »).

    ``devices_channels`` : appareil → liste de ``(channel_id, data_type)``. Le
    premier appareil déclaré prend le rôle ``primary`` (même règle que la
    création d'une séance). ``user`` : utilisateur du profil sportif
    (propriétaire → tous les droits sur la séance).
    """
    if user is None:
        user = UserFactory()
    session = SessionFactory(athlete__user=user, status=status)
    muscle = MuscleFactory()
    for i, (device, channels) in enumerate(devices_channels.items()):
        role = SessionDevice.Role.PRIMARY if i == 0 else SessionDevice.Role.SECONDARY
        SessionDevice.objects.create(session=session, device=device, role=role)
        SessionChannel.objects.bulk_create(
            SessionChannel(
                session=session,
                device=device,
                channel_id=channel_id,
                data_type=data_type,
                muscle=muscle,
                side=SessionChannel.Side.NA,
            )
            for channel_id, data_type in channels
        )
    return session


def imu_device() -> Device:
    """Capteur dont le modèle du catalogue est IMU-capable (``imu_v1`` seedé)."""
    model = DeviceModelFactory(
        manufacturer="EMG",
        name="imu_test_model",
        capabilities={
            "emg_channels_max": 8,
            "imu": True,
            "sample_rates": [50, 100, 250, 500, 1000],
            "resolution_bits": 16,
        },
    )
    return DeviceFactory(device_model=model)


def make_block(
    session: Session,
    device: Device,
    *,
    sequence_number: int = 0,
    data_type: str = SessionChannel.DataType.EMG_RAW,
    channel_ids: list[int] | None = None,
    units: str = "raw",
    n_samples: int = 16,
    sample_rate: float = 500.0,
    protocol_version: str = "1.0",
    sent_offset_ms: int = 0,
    **overrides,
) -> dict:
    """Un bloc du protocole v1.0, DÉTERMINISTE pour ``(session, device, seq, …)``.

    Les échantillons sont une fonction pure des paramètres (aucun aléa) :
    renvoyer le même bloc produit le même checksum — c'est ce que testent les
    cas d'idempotence. ``sent_offset_ms`` décale ``client_sent_at`` par rapport
    à l'instant de référence (tests d'horloge).
    """
    if channel_ids is None:
        channel_ids = [1, 2]
    channels = []
    for ch in channel_ids:
        samples = [
            round((sequence_number * 7 + ch * 13 + i) % 97 / 10.0, 6) for i in range(n_samples)
        ]
        channels.append({"channel_id": f"ch_{ch:02d}", "units": units, "samples": samples})
    block = {
        "protocol_version": protocol_version,
        "session_id": str(session.pk),
        "device_id": str(device.pk),
        "sequence_number": sequence_number,
        "acquisition_timestamp": _iso(BASE_TIME + timedelta(milliseconds=sequence_number * 20)),
        "client_sent_at": _iso(
            BASE_TIME + timedelta(milliseconds=sequence_number * 20 + sent_offset_ms)
        ),
        "sample_rate": sample_rate,
        "data_type": data_type,
        "channels": channels,
    }
    block.update(overrides)
    return block
