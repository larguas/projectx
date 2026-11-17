"""Tests de CONCURRENCE de l'ingestion (feature 07 §concurrence).

Deux requêtes simultanées sur la même séance : sérialisées par le verrou de
ligne ``select_for_update`` posé sur la séance (la contrainte unique de
``DataBlock`` reste le filet de sécurité — jamais d'erreur 500 en production).
Cas couverts :

- même bloc envoyé deux fois en parallèle → une réception + un doublon accusé
  (jamais de double append dans le segment) ;
- même séquence avec contenu différent, envoyées en parallèle → ``409`` conflit
  pour les deux (pas de fuite d'``IntegrityError``) ;
- charge légère : plusieurs centaines de blocs groupés (rôlage des segments).

Tous ces tests exigent des verrous RÉELS, hors de la transaction de rollback de
pytest-django → ``transaction=True`` (vrai ``TransactionTestCase``). Le flush
post-test efface les données seedées : le conftest racine ré-applique le seed,
et ``serialized_rollback=True`` redonne à chaque test un état propre.
"""

import threading
from concurrent.futures import ThreadPoolExecutor

import pytest
from django.test import Client

from apps.accounts.tests.helpers import auth_headers, post_json
from apps.measurements.models import DataBlock, IngestionStats, RawSegment
from apps.measurements.tests.helpers import make_block, setup_session


def _post(client, session, payload):
    return post_json(
        client,
        f"/api/v1/sessions/{session.pk}/data/",
        payload,
        **auth_headers(session.athlete.user),
    )


class TestConcurrentIngest:
    @pytest.mark.django_db(transaction=True, serialized_rollback=True)
    def test_same_block_concurrently_one_received_one_duplicate(self, device):
        """Même bloc en parallèle : une réception + un doublon, jamais deux appends."""
        session = setup_session(devices_channels={device: [(1, "emg_raw"), (2, "emg_raw")]})
        block = make_block(session, device, sequence_number=7)
        url = f"/api/v1/sessions/{session.pk}/data/"
        headers = auth_headers(session.athlete.user)
        barrier = threading.Barrier(2)
        responses: list = []

        def worker():
            barrier.wait()  # départ synchronisé des deux threads
            responses.append(post_json(Client(), url, block, **headers))

        with ThreadPoolExecutor(max_workers=2) as pool:
            futures = [pool.submit(worker) for _ in range(2)]
            for future in futures:
                future.result()

        assert all(response.status_code == 200 for response in responses), responses
        bodies = sorted(
            (response.json() for response in responses), key=lambda b: bool(b["received"])
        )
        assert bodies[0]["duplicates"] == [7] and bodies[0]["received"] == []
        assert bodies[1]["received"] == [7] and bodies[1]["duplicates"] == []

        # Une seule ligne, un seul append dans le segment.
        assert (
            DataBlock.objects.filter(session=session, device=device, sequence_number=7).count() == 1
        )
        stats = IngestionStats.objects.get(session=session, device=device, data_type="emg_raw")
        assert stats.blocks_received == 1
        segments = list(RawSegment.objects.filter(session=session))
        assert len(segments) == 1 and segments[0].n_blocks == 1

    @pytest.mark.django_db(transaction=True, serialized_rollback=True)
    def test_concurrent_conflict_returns_409_not_500(self, device):
        """Même séquence, contenu différent : ``409`` propre (jamais d'``IntegrityError``)."""
        session = setup_session(devices_channels={device: [(1, "emg_raw"), (2, "emg_raw")]})
        block_a = make_block(session, device, sequence_number=5)
        block_b = make_block(session, device, sequence_number=5, n_samples=8)  # checksum divergent
        url = f"/api/v1/sessions/{session.pk}/data/"
        headers = auth_headers(session.athlete.user)

        first = _post(Client(), session, block_a)
        assert first.status_code == 200 and first.json()["received"] == [5]
        checksum_a = DataBlock.objects.get(
            session=session, device=device, sequence_number=5
        ).checksum

        barrier = threading.Barrier(2)
        responses: list = []

        def worker():
            barrier.wait()
            responses.append(post_json(Client(), url, block_b, **headers))

        with ThreadPoolExecutor(max_workers=2) as pool:
            futures = [pool.submit(worker) for _ in range(2)]
            for future in futures:
                future.result()

        for response in responses:
            assert response.status_code == 409, response.content
            # Le rapport complet est renvoyé : le bloc B est rejeté (conflit),
            # sans fuite d'erreur interne.
            body = response.json()
            assert body["rejected"][0]["reason"] == "conflict"
            assert body["received"] == [] and body["duplicates"] == []

        # Le bloc A subsiste intact (B n'a ni remplacé ni corrompu quoi que ce soit).
        winner = DataBlock.objects.get(session=session, device=device, sequence_number=5)
        assert winner.checksum == checksum_a
        assert (
            IngestionStats.objects.get(
                session=session, device=device, data_type="emg_raw"
            ).blocks_received
            == 1
        )

    @pytest.mark.django_db(transaction=True, serialized_rollback=True)
    def test_light_load_hundreds_of_blocks(self, device):
        """Charge légère : 300 blocs groupés par 20 (limite par requête)."""
        session = setup_session(devices_channels={device: [(1, "emg_raw"), (2, "emg_raw")]})
        url = f"/api/v1/sessions/{session.pk}/data/"
        headers = auth_headers(session.athlete.user)
        client = Client()

        total, batch = 300, 20
        received_total = 0
        for start in range(0, total, batch):
            payload = [make_block(session, device, sequence_number=start + i) for i in range(batch)]
            response = post_json(client, url, payload, **headers)
            assert response.status_code == 200, f"lot {start}: {response.data}"
            received_total += len(response.json()["received"])

        assert received_total == total
        stats = IngestionStats.objects.get(session=session, device=device, data_type="emg_raw")
        assert stats.blocks_received == total
        assert stats.last_sequence == total - 1
        # Rôlage des segments (limite 100 blocs/segment) : tous les appends comptés.
        segments = list(RawSegment.objects.filter(session=session))
        assert len(segments) > 1
        assert sum(segment.n_blocks for segment in segments) == total
