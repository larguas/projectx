"""Tests de la synchronisation d'horloge (feature 07 §horloges).

Couvre ``estimate_clock_offset_ms`` (formule déterministe sur horodatages
contrôlés), l'écriture de ``SessionDevice.clock_offset_ms`` pendant l'ingestion
(≥ 2 blocs, jamais avec un seul), le partage d'une seule estimation par
APPAREIL (EMG + IMU du même capteur partagent l'horloge — jamais deux offsets)
et la récupération du décalage RELATIF entre deux appareils.

Convention : ``t_serveur ≈ t_appareil + clock_offset_ms``. L'estimateur ne peut
pas séparer le décalage d'horloge de la latence unidirectionnelle minimale —
le recalage précis passe par les annotations ``sync_pulse`` (feature 09).
"""

from datetime import timedelta

import pytest

from apps.measurements.models import DataBlock, RawSegment
from apps.measurements.services import estimate_clock_offset_ms
from apps.measurements.tests.helpers import BASE_TIME, imu_device, make_block, setup_session
from apps.sessions.models import SessionDevice


def _make_blocks(session, device, skew_ms: int, n: int = 4) -> None:
    """Lignes ``DataBlock`` à horodatages CONTRÔLÉS (pas d'API, pas de réseau).

    Les deux horloges avancent au même rythme (10 ms par séquence — comme en
    acquisition réelle) ; seule la latence unidirectionnelle varie : [0, 3, 1, 2]
    ms. La formule ``offset = round(médiane(raws) - (médiane(raws) - min(raws)))``
    se réduit à ``round(min(raws))`` et retrouve donc exactement ``skew_ms``
    (le plus petit écart porte ici une latence nulle — le cas idéal documenté).
    """
    segment = RawSegment.objects.create(
        session=session, device=device, data_type="emg_raw", index=0, storage_path="test.seg"
    )
    latencies = [0, 3, 1, 2]
    for i in range(n):
        DataBlock.objects.create(
            session=session,
            device=device,
            sequence_number=i,
            data_type="emg_raw",
            sample_rate=500.0,
            acquired_at=BASE_TIME + timedelta(milliseconds=10 * i),
            client_sent_at=BASE_TIME + timedelta(milliseconds=10 * i),
            received_at=BASE_TIME + timedelta(milliseconds=skew_ms + 10 * i + latencies[i]),
            n_samples=16,
            channel_ids=["ch_01"],
            checksum=f"test-{i}",
            segment=segment,
            offset=i * 100,
            length=100,
        )


class TestEstimateClockOffset:
    """Formule : ``offset = round(médiane(raws) - (médiane(raws) - min(raws)))``."""

    def test_exact_recovery_with_integer_skew(self, device):
        session = setup_session(devices_channels={device: [(1, "emg_raw")]})
        _make_blocks(session, device, skew_ms=1234)

        assert estimate_clock_offset_ms(session, str(device.pk)) == 1234

    def test_negative_skew(self, device):
        """Appareil EN RETARD sur le serveur : offset négatif."""
        session = setup_session(devices_channels={device: [(1, "emg_raw")]})
        _make_blocks(session, device, skew_ms=-500)

        assert estimate_clock_offset_ms(session, str(device.pk)) == -500

    @pytest.mark.parametrize("n_blocks", [0, 1])
    def test_never_with_less_than_two_blocks(self, device, n_blocks):
        """Moins de deux blocs : pas d'estimation (la correction est sans sens)."""
        session = setup_session(devices_channels={device: [(1, "emg_raw")]})
        _make_blocks(session, device, skew_ms=100, n=n_blocks)

        assert estimate_clock_offset_ms(session, str(device.pk)) is None

    def test_per_device_not_per_stream(self, device):
        """L'estimation porte sur TOUS les blocs de l'appareil (tous flux confondus)."""
        imu = imu_device()
        session = setup_session(
            devices_channels={
                device: [(1, "emg_raw")],
                imu: [(1, "imu_accel"), (2, "imu_accel"), (3, "imu_accel")],
            }
        )
        _make_blocks(session, device, skew_ms=100)
        _make_blocks(session, imu, skew_ms=900)

        assert estimate_clock_offset_ms(session, str(device.pk)) == 100
        assert estimate_clock_offset_ms(session, str(imu.pk)) == 900


class TestClockOffsetDuringIngestion:
    """Écriture de ``SessionDevice.clock_offset_ms`` pendant la séance."""

    def test_set_after_two_blocks(self, client, owner, device):
        from django.utils import timezone

        user, session = owner
        # Blocs horodatés « maintenant » (comme en production) : l'écart brut
        # reste borné par la latence réelle.
        now_offset_ms = int((timezone.now() - BASE_TIME).total_seconds() * 1000)
        for seq in range(2):
            response = _post(
                client,
                session,
                make_block(session, device, sequence_number=seq, sent_offset_ms=now_offset_ms),
            )
            assert response.status_code == 200, response.data

        offset = SessionDevice.objects.get(session=session, device=device).clock_offset_ms
        assert offset is not None
        # Borné par la latence LAN réelle — jamais une valeur fantaisiste.
        assert abs(offset) < 60_000

    def test_refused_for_implausible_timestamps(self, client, owner, device):
        """Horodatages absurdes (``client_sent_at`` loin dans le passé) : l'estimation est refusée.

        Ni une valeur inventée, ni un dépassement de type entier : l'écart est
        au-delà de tout ce qui est plausible en LAN → ``None`` et aucune écriture.
        """
        user, session = owner
        for seq in range(2):
            response = _post(client, session, make_block(session, device, sequence_number=seq))
            assert response.status_code == 200, response.data

        assert SessionDevice.objects.get(session=session, device=device).clock_offset_ms is None

    def test_none_with_single_block(self, client, owner, device):
        user, session = owner
        response = _post(client, session, make_block(session, device, sequence_number=0))
        assert response.status_code == 200, response.data

        assert SessionDevice.objects.get(session=session, device=device).clock_offset_ms is None

    def test_relative_skew_between_devices(self, client, device, settings):
        """Deux appareils dont l'un a une horloge en avance de 4200 ms.

        L'offset ABSOLU n'est pas observable (il mélange le décalage et la
        latence unidirectionnelle minimale) ; la DIFFÉRENCE entre les deux
        estimations doit retrouver le décalage relatif.
        """
        # fsync coupé : l'écart relatif s'ancre sur l'intervalle de traitement
        # entre les deux premiers blocs entrelacés (≈ 1 écriture fichier +
        # quelques requêtes SQL). Un stall de fsync sous charge (VM de dev)
        # ferait dépasser la tolérance sans rien dire de l'estimation d'horloge.
        settings.RAW_STORE_FSYNC = False
        skewed = imu_device()
        session = setup_session(
            devices_channels={
                device: [(1, "emg_raw")],
                skewed: [(1, "imu_accel"), (2, "imu_accel"), (3, "imu_accel")],
            }
        )
        from django.utils import timezone

        # Les deux dispositifs sont horodatés « maintenant » ; le décalage
        # relatif 4,2 s est simulé par ``sent_offset_ms``.
        now_offset_ms = int((timezone.now() - BASE_TIME).total_seconds() * 1000)
        payload = []
        for seq in range(5):
            payload.append(
                make_block(
                    session,
                    device,
                    sequence_number=seq,
                    channel_ids=[1],
                    sent_offset_ms=now_offset_ms,
                )
            )
            payload.append(
                make_block(
                    session,
                    skewed,
                    sequence_number=seq,
                    data_type="imu_accel",
                    channel_ids=[1, 2, 3],
                    sample_rate=100.0,
                    units="m/s^2",
                    sent_offset_ms=now_offset_ms + 4200,
                )
            )

        response = _post(client, session, payload)

        assert response.status_code == 200, response.data
        offsets = {
            str(sd.device_id): sd.clock_offset_ms
            for sd in SessionDevice.objects.filter(session=session)
        }
        # Une seule ligne d'offset PAR APPAREIL (EMG et IMU du même capteur
        # partagent l'horloge — jamais de correction entre les deux flux).
        assert len(offsets) == 2
        delta = offsets[str(device.pk)] - offsets[str(skewed.pk)]
        # L'offset d'un appareil s'ancre sur le MIN des écarts bruts de ses
        # blocs, donc sur le ``received_at`` du PREMIER bloc traité pour cet
        # appareil. Les deux flux étant entrelacés dans la même requête
        # (A0, B0, A1, …), les deux ancrages sont séparés d'un intervalle de
        # traitement (quelques dizaines de ms sans fsync) : l'erreur relative
        # est bornée par cet intervalle. Le point du test est que chaque
        # appareil suit sa propre horloge et que le décalage relatif de 4,2 s
        # est retrouvé.
        assert abs(delta - 4200) < 500, f"décalage relatif attendu ~4200 ms, obtenu {delta}"

    def test_reestimated_on_each_request(self, client, owner, device):
        """L'estimation est REFITE à chaque bloc reçu (elle converge).

        Les blocs sont horodatés « maintenant » (``sent_offset_ms`` ramène
        ``client_sent_at`` sur l'instant courant) : comme en production, les
        écarts bruts restent bornés par la latence réelle — l'estimation doit
        rester stable au fil des blocs.
        """
        from django.utils import timezone

        user, session = owner
        now_offset_ms = int((timezone.now() - BASE_TIME).total_seconds() * 1000)

        _post(
            client,
            session,
            make_block(session, device, sequence_number=0, sent_offset_ms=now_offset_ms),
        )
        first = SessionDevice.objects.get(session=session, device=device).clock_offset_ms
        assert first is None  # un seul bloc : pas encore d'estimation

        _post(
            client,
            session,
            make_block(session, device, sequence_number=1, sent_offset_ms=now_offset_ms),
        )
        second = SessionDevice.objects.get(session=session, device=device).clock_offset_ms
        assert second is not None

        _post(
            client,
            session,
            make_block(session, device, sequence_number=2, sent_offset_ms=now_offset_ms),
        )
        third = SessionDevice.objects.get(session=session, device=device).clock_offset_ms
        # Convergence : latence LAN quasi nulle en test → stable à quelques ms.
        assert abs(third - second) <= 5


def _post(client, session, payload):
    from apps.accounts.tests.helpers import auth_headers, post_json

    return post_json(
        client,
        f"/api/v1/sessions/{session.pk}/data/",
        payload,
        **auth_headers(session.athlete.user),
    )
