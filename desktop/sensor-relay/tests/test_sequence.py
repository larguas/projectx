"""Tests des compteurs de séquence par flux (P02).

Un flux = ``(session, device, data_type)`` : numéros strictement croissants sans
trou pour un même flux, indépendance entre flux, reprise après « redémarrage »
(nouveau compteur sur le même store) — jamais de retour à zéro.
"""

from __future__ import annotations

import threading

from emg_agent.protocol.models import DataType
from emg_agent.protocol.sequence import InMemorySequenceStore, SequenceCounter


def test_starts_at_zero_for_new_stream() -> None:
    counter = SequenceCounter(InMemorySequenceStore())
    assert [counter.next("ses_1", "dev_1", "emg_raw") for _ in range(3)] == [0, 1, 2]


def test_strictly_increasing_without_gaps() -> None:
    counter = SequenceCounter(InMemorySequenceStore())
    numbers = [counter.next("ses_1", "dev_1", "emg_raw") for _ in range(100)]
    assert numbers == list(range(100))


def test_streams_are_independent() -> None:
    counter = SequenceCounter(InMemorySequenceStore())
    emg = [counter.next("ses_1", "dev_1", "emg_raw") for _ in range(3)]
    imu = [counter.next("ses_1", "dev_1", "imu_accel") for _ in range(2)]
    other_session = [counter.next("ses_2", "dev_1", "emg_raw") for _ in range(2)]
    assert emg == [0, 1, 2]
    assert imu == [0, 1]
    assert other_session == [0, 1]


def test_resume_after_simulated_restart() -> None:
    store = InMemorySequenceStore()
    first_run = SequenceCounter(store)
    for _ in range(5):
        first_run.next("ses_1", "dev_1", "emg_raw")  # délivre 0..4, le store garde 4
    # « Redémarrage » : nouveau compteur sur le même store → reprise à 5.
    second_run = SequenceCounter(store)
    assert [second_run.next("ses_1", "dev_1", "emg_raw") for _ in range(3)] == [5, 6, 7]


def test_resume_keeps_other_streams_neutral() -> None:
    store = InMemorySequenceStore()
    first_run = SequenceCounter(store)
    first_run.next("ses_1", "dev_1", "emg_raw")  # 0
    second_run = SequenceCounter(store)
    assert second_run.next("ses_1", "dev_1", "emg_raw") == 1  # repris à 1
    assert second_run.next("ses_2", "dev_1", "emg_raw") == 0  # flux neuf : 0


def test_enum_and_str_share_the_same_stream() -> None:
    # DataType (Enum str) et sa valeur fil doivent désigner le même flux.
    counter = SequenceCounter(InMemorySequenceStore())
    assert counter.next("ses_1", "dev_1", DataType.EMG_RAW) == 0
    assert counter.next("ses_1", "dev_1", "emg_raw") == 1


def test_concurrent_access_no_duplicates_no_gaps() -> None:
    store = InMemorySequenceStore()
    counter = SequenceCounter(store)
    per_thread: list[list[int]] = [[] for _ in range(8)]

    def worker(worker_id: int) -> None:
        for _ in range(250):
            per_thread[worker_id].append(counter.next("ses_1", "dev_1", "emg_raw"))

    threads = [threading.Thread(target=worker, args=(i,)) for i in range(8)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()

    all_numbers = [number for chunk in per_thread for number in chunk]
    assert sorted(all_numbers) == list(range(2000))
