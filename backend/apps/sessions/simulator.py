"""Données de démo DÉTERMINISTES pour la route dev-only ``POST /api/v1/sessions/simulate/``.

Copie adaptée des helpers du seed d'accounts (``seed_demo_data``, séance
analysée) — la commande de seed est volontairement laissée inchangée : ce
module appartient à l'app ``sessions``, propriétaire de la route simulate.

Mêmes règles que le seed : blocs du protocole v1.0, 5 000 échantillons à
500 Hz par bloc (10 s), 12 blocs → 120 s d'acquisition ; signal EMG
déterministe (bruit LCG filtré passe-bas du premier ordre + enveloppe
d'activation) — mêmes entrées → mêmes échantillons → même checksum.

Variation par séance DÉTERMINISTE, dérivée de l'index de la séance dans la
génération (LCG salée par cet index) : intensité globale ~[0,85–1,20],
amplitude progressive du premier au dernier horodatage (+~10 %) et asymétrie
du côté gauche variable ~[0,78–1,02] (le seed d'accounts applique une asymétrie
par sportif — ``SIDE_ASYMMETRY``). Sans setup, les deux canaux portent le
biceps brachii (canal 1 = droite, canal 2 = gauche) ; avec un setup, les
canaux suivent le placement déclaré (muscle/côté par canal).
"""

from __future__ import annotations

from collections.abc import Sequence
from datetime import UTC, datetime, timedelta

from apps.sessions.models import Session, SessionChannel

#: Blocs du protocole v1.0 : 5 000 échantillons à 500 Hz (10 s) par bloc,
#: 12 blocs → 120 s d'acquisition. 5 000 = ``INGEST_MAX_SAMPLES_PER_BLOCK`` ;
#: 12 ≤ 20 blocs/requête (``INGEST_MAX_BLOCKS_PER_REQUEST``).
SIM_SAMPLE_RATE = 500.0
SIM_SAMPLES_PER_BLOCK = 5_000
SIM_N_BLOCKS = 12

#: Fourchettes de variation par séance (déterministes, dérivées de l'index).
SIM_INTENSITY_RANGE: tuple[float, float] = (0.85, 1.20)  # amplitude globale de la séance
SIM_PROGRESS_GAIN = 0.10  # +~10 % d'amplitude du premier au dernier horodatage
SIM_LEFT_ASYMMETRY_RANGE: tuple[float, float] = (0.78, 1.02)  # facteur du côté gauche

#: Sels LCG par paramètre de variation (constantes fixes — pas de ``hash()``
#: Python, salé par processus, qui casserait la stabilité des checksums).
_VARIATION_SALT = {
    "intensity": 0x85EBCA6B,
    "asymmetry": 0xC2B2AE35,
}

# (numéro de canal, code du muscle — bibliothèque seedée, côté) : biceps
# bilatéral sur les canaux 1 et 2 du capteur démo.
SIM_CHANNELS: tuple[tuple[int, str, str], ...] = (
    (1, "biceps_brachii", SessionChannel.Side.RIGHT),
    (2, "biceps_brachii", SessionChannel.Side.LEFT),
)


def _iso(value: datetime) -> str:
    """Instant → ISO-8601 UTC à la milliseconde (format des blocs du protocole)."""
    return value.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"


def _lcg(state: int) -> int:
    """Pas de LCG utilisé par tout le module (mêmes constantes que le seed)."""
    return (state * 1664525 + 1013904223) % 2**32


def _unit(seed: int, salt: str) -> float:
    """Valeur pseudo-aléatoire DÉTERMINISTE dans [0, 1[, dérivée de ``seed``.

    Quelques pas de LCG amorcés par ``(seed + sel du paramètre)`` — mêmes
    entrées → même valeur (stabilité des checksums entre relances).
    """
    state = (seed + _VARIATION_SALT[salt]) % 2**32
    for _ in range(4):
        state = _lcg(state)
    return (state & 0x7FFFFFFF) / 2**31


def _session_variation(session_index: int) -> tuple[float, float]:
    """``(intensité de séance, facteur du côté gauche)``, DÉTERMINISTES par index.

    Intensité ~[0,85–1,20] (amplitude globale de la séance) et asymétrie du
    côté gauche ~[0,78–1,02] — remplace le 0,85 fixe du seed : chaque séance
    générée a un profil d'activation distinct mais reproductible.
    """
    low, high = SIM_INTENSITY_RANGE
    intensity = low + (high - low) * _unit(session_index, "intensity")
    low, high = SIM_LEFT_ASYMMETRY_RANGE
    left_factor = low + (high - low) * _unit(session_index, "asymmetry")
    return intensity, left_factor


def _activation_envelope(t: float) -> float:
    """Enveloppe d'activation : deux séries [0–45 s] et [60–105 s], transitions 1 s.

    Même structure que l'enveloppe du seed (la séance simulée n'a pas
    d'annotations ; les bursts donnent un profil réaliste au pipeline
    d'analyse). L'échelle par canal (intensité, progression, asymétrie de
    côté) est appliquée par l'appelant — pas ici.
    """

    def burst(start: float, end: float) -> float:
        if t < start or t > end:
            return 0.0
        if t < start + 1.0:
            return t - start
        if t > end - 1.0:
            return end - t
        return 1.0

    return max(burst(0.0, 45.0), burst(60.0, 105.0))


def _sim_emg_samples(
    seq: int, channel_id: int, *, session_index: int = 0, amplitude_scale: float = 1.0
) -> list[float]:
    """Signal EMG DÉTERMINISTE du bloc ``seq`` (10 s à 500 Hz).

    Bruit LCG filtré passe-bas du premier ordre (forme d'un EMG de surface),
    salé par l'index de séance : repos bas (~±120 unités brutes) et bursts
    pendant les séries (~±4 800 — loin de la pleine échelle ADC ±32 768, donc
    pas de saturation). ``amplitude_scale`` porte la variation de séance
    (intensité × progression × asymétrie de côté). Mêmes entrées → mêmes
    échantillons → même checksum.
    """
    t0 = seq * (SIM_SAMPLES_PER_BLOCK / SIM_SAMPLE_RATE)
    state = (0x9E3779B9 + 7919 * seq + 104729 * channel_id + 69621 * session_index) % 2**32
    filtered = 0.0
    samples = []
    for i in range(SIM_SAMPLES_PER_BLOCK):
        t = t0 + i / SIM_SAMPLE_RATE
        state = _lcg(state)
        noise = (state & 0x7FFFFFFF) / 2**30 - 1.0
        filtered += 0.25 * (noise - filtered)
        amplitude = (120.0 + _activation_envelope(t) * 4800.0) * amplitude_scale
        samples.append(round(amplitude * filtered, 3))
    return samples


def build_demo_blocks(
    session: Session,
    device_pk: str,
    sent_at: datetime,
    *,
    channels: Sequence[tuple[int, str, str]] | None = None,
    session_index: int = 0,
    progress: float = 0.0,
) -> list[dict]:
    """Blocs du protocole v1.0 DÉTERMINISTES (mêmes entrées → même checksum).

    ``acquisition_timestamp`` suit le démarrage de la séance (repère des
    données de la séance simulée) ; ``client_sent_at`` est l'instant de
    génération — la route joue le rôle d'un client qui rejoue une ancienne
    séance, et l'estimation du décalage d'horloge en sort avec une valeur
    réaliste.

    ``channels`` : placement à rejouer, chaque entrée ``(numéro de canal, code
    du muscle, côté)`` — par défaut ``SIM_CHANNELS`` (biceps gauche/droite,
    sans setup). Le code muscle documente le placement ; le pipeline lit les
    canaux de la séance, il n'influence pas le signal.

    Variation par séance (dérivée de ``session_index``) : intensité
    ~[0,85–1,20], progression d'amplitude ``+~10 % × progress`` (``progress`` =
    position de la séance dans la génération, 0 → premier horodatage,
    1 → dernier) et asymétrie du côté gauche ~[0,78–1,02].
    """
    started_at = session.started_at or sent_at
    channels = SIM_CHANNELS if channels is None else channels
    intensity, left_factor = _session_variation(session_index)
    scale_by_channel = {
        channel_id: intensity
        * (1.0 + SIM_PROGRESS_GAIN * progress)
        * (left_factor if side == SessionChannel.Side.LEFT else 1.0)
        for channel_id, _code, side in channels
    }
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
                        "samples": _sim_emg_samples(
                            seq,
                            channel_id,
                            session_index=session_index,
                            amplitude_scale=scale_by_channel[channel_id],
                        ),
                    }
                    for channel_id, _code, _side in channels
                ],
            }
        )
    return blocks
