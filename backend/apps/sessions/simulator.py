"""Données de démo DÉTERMINISTES pour la route dev-only ``POST /api/v1/sessions/simulate/``.

Copie adaptée des helpers du seed d'accounts (``seed_demo_data``, séance
analysée) — la commande de seed est volontairement laissée inchangée : ce
module appartient à l'app ``sessions``, propriétaire de la route simulate.

Mêmes règles que le seed : blocs du protocole v1.0, 5 000 échantillons à
500 Hz par bloc (10 s), 12 blocs → 120 s d'acquisition ; signal EMG
déterministe (bruit LCG filtré passe-bas du premier ordre + enveloppe
d'activation) — mêmes entrées → mêmes échantillons → même checksum.

Les deux canaux portent le biceps brachii (gauche / droite, muscle latéralisé
— même convention de côtés que ``DEMO_CHANNELS`` du seed : canal 2 à ~15 %
moins d'amplitude que le canal 1).
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

from apps.sessions.models import Session, SessionChannel

#: Blocs du protocole v1.0 : 5 000 échantillons à 500 Hz (10 s) par bloc,
#: 12 blocs → 120 s d'acquisition. 5 000 = ``INGEST_MAX_SAMPLES_PER_BLOCK`` ;
#: 12 ≤ 20 blocs/requête (``INGEST_MAX_BLOCKS_PER_REQUEST``).
SIM_SAMPLE_RATE = 500.0
SIM_SAMPLES_PER_BLOCK = 5_000
SIM_N_BLOCKS = 12

# (numéro de canal, code du muscle — bibliothèque seedée, côté) : biceps
# bilatéral sur les canaux 1 et 2 du capteur démo.
SIM_CHANNELS: tuple[tuple[int, str, str], ...] = (
    (1, "biceps_brachii", SessionChannel.Side.RIGHT),
    (2, "biceps_brachii", SessionChannel.Side.LEFT),
)


def _iso(value: datetime) -> str:
    """Instant → ISO-8601 UTC à la milliseconde (format des blocs du protocole)."""
    return value.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"


def _activation_envelope(t: float, channel_id: int) -> float:
    """Enveloppe d'activation : deux séries [0–45 s] et [60–105 s], transitions 1 s.

    Même structure que l'enveloppe du seed (la séance simulée n'a pas
    d'annotations ; les bursts donnent un profil réaliste au pipeline
    d'analyse). Le canal gauche (2) est ~15 % plus faible que le droit.
    """

    def burst(start: float, end: float) -> float:
        if t < start or t > end:
            return 0.0
        if t < start + 1.0:
            return t - start
        if t > end - 1.0:
            return end - t
        return 1.0

    value = max(burst(0.0, 45.0), burst(60.0, 105.0))
    return value * (0.85 if channel_id == 2 else 1.0)


def _sim_emg_samples(seq: int, channel_id: int) -> list[float]:
    """Signal EMG DÉTERMINISTE du bloc ``seq`` (10 s à 500 Hz).

    Bruit LCG filtré passe-bas du premier ordre (forme d'un EMG de surface) :
    repos bas (~±120 unités brutes) et bursts pendant les séries (~±4 800 —
    loin de la pleine échelle ADC ±32 768, donc pas de saturation). Mêmes
    entrées → mêmes échantillons → même checksum.
    """
    t0 = seq * (SIM_SAMPLES_PER_BLOCK / SIM_SAMPLE_RATE)
    state = (0x9E3779B9 + 7919 * seq + 104729 * channel_id) % 2**32
    filtered = 0.0
    samples = []
    for i in range(SIM_SAMPLES_PER_BLOCK):
        t = t0 + i / SIM_SAMPLE_RATE
        state = (state * 1664525 + 1013904223) % 2**32
        noise = (state & 0x7FFFFFFF) / 2**30 - 1.0
        filtered += 0.25 * (noise - filtered)
        amplitude = 120.0 + _activation_envelope(t, channel_id) * 4800.0
        samples.append(round(amplitude * filtered, 3))
    return samples


def build_demo_blocks(session: Session, device_pk: str, sent_at: datetime) -> list[dict]:
    """Blocs du protocole v1.0 DÉTERMINISTES (mêmes entrées → même checksum).

    ``acquisition_timestamp`` suit le démarrage de la séance (repère des
    données de la séance simulée) ; ``client_sent_at`` est l'instant de
    génération — la route joue le rôle d'un client qui rejoue une ancienne
    séance, et l'estimation du décalage d'horloge en sort avec une valeur
    réaliste.
    """
    started_at = session.started_at or sent_at
    blocks = []
    for seq in range(SIM_N_BLOCKS):
        blocks.append(
            {
                "protocol_version": "1.0",
                "session_id": str(session.pk),
                "device_id": device_pk,
                "sequence_number": seq,
                "acquisition_timestamp": _iso(
                    started_at + timedelta(seconds=seq * SIM_SAMPLES_PER_BLOCK / SIM_SAMPLE_RATE)
                ),
                "client_sent_at": _iso(sent_at),
                "sample_rate": SIM_SAMPLE_RATE,
                "data_type": SessionChannel.DataType.EMG_RAW,
                "channels": [
                    {
                        "channel_id": f"ch_{channel_id:02d}",
                        "units": "raw",
                        "samples": _sim_emg_samples(seq, channel_id),
                    }
                    for channel_id, _code, _side in SIM_CHANNELS
                ],
            }
        )
    return blocks
