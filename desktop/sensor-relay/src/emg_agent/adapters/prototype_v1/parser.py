"""Parser pur du capteur ``prototype_v1`` : ``bytes → [SampleFrame]``, sans I/O.

⚠️ Agencement HYPOTHETIQUE (spike 06b non mesuré — voir
``documentation/acquisition-protocol/SENSOR_FINDINGS.md``) :

- trame = ``[compteur u32 LE]`` puis, pour chaque canal du profil dans l'ordre,
  ``samples_per_frame`` échantillons ``i16 LE`` ;
- le compteur est un index d'échantillon commun à tous les canaux : il avance
  de ``samples_per_frame`` par trame et boucle à ``2**counter_bit_width``.

Règles (AGENTS.md) : l'horodatage d'acquisition vient du compteur, jamais de
l'heure d'arrivée seule ; toute perte (trou, trame invalide, doublon) est
comptée dans :class:`ParserState`, jamais ignorée silencieusement.
"""

from __future__ import annotations

import struct
import time
from dataclasses import dataclass

from emg_agent.adapters.profiles import SensorProfile
from emg_agent.adapters.types import SampleFrame


@dataclass(slots=True)
class ParserState:
    """État du parser entre trames (compteur vu + compteurs de pertes)."""

    last_counter: int | None = None
    duplicates: int = 0
    lost_samples: int = 0
    invalid_payloads: int = 0


def parse(payload: bytes, profile: SensorProfile, state: ParserState) -> list[SampleFrame]:
    """Décode une trame brute ; met à jour ``state`` et retourne 0 ou 1 trame.

    - taille inattendue → comptée dans ``invalid_payloads``, aucune trame ;
    - compteur en double (notification dupliquée) → compté, aucune trame ;
    - trou dans le compteur (bouclage géré) → échantillons perdus comptés.
    """
    expected_size = profile.frame_payload_size
    if len(payload) != expected_size:
        state.invalid_payloads += 1
        return []

    counter_bytes = (profile.counter_bit_width + 7) // 8 if profile.counter_bit_width else 0
    modulus = profile.counter_modulus
    counter = int.from_bytes(payload[:counter_bytes], "little") if counter_bytes else None

    step = profile.samples_per_frame
    if counter is not None and state.last_counter is not None:
        if modulus is not None:
            delta = (counter - state.last_counter) % modulus
        else:
            delta = counter - state.last_counter
        if delta == 0:
            # Notification dupliquée : même compteur que la trame précédente.
            state.duplicates += 1
            return []
        if delta < step:
            # Compteur en arrière ou incohérent : trame corrompue, on resynchronise
            # sur la suivante (pas de « retour dans le temps » possible).
            state.invalid_payloads += 1
            return []
        if delta > step:
            state.lost_samples += delta - step
    elif counter is None and state.last_counter is not None:
        state.invalid_payloads += 1
        return []

    values: dict[str, tuple[float, ...]] = {}
    offset_bytes = counter_bytes
    for channel in profile.channels:
        sample_bytes = max((channel.resolution or 16) // 8, 1)
        fmt_char = "h" if sample_bytes == 2 else ("b" if sample_bytes == 1 else "i")
        chunk = payload[offset_bytes : offset_bytes + step * sample_bytes]
        raw_values = struct.unpack(f"<{step}{fmt_char}", chunk)
        if channel.scale is not None:
            scale, offset = channel.scale, channel.offset or 0.0
            values[channel.id] = tuple(float(r) * scale + offset for r in raw_values)
        else:
            values[channel.id] = tuple(float(r) for r in raw_values)
        offset_bytes += step * sample_bytes

    state.last_counter = counter
    return [
        SampleFrame(
            values=values,
            host_monotonic_ns=time.monotonic_ns(),
            device_counter=counter,
            device_timestamp=None,  # profil sans horodatage capteur
        )
    ]


def make_parser_state() -> ParserState:
    """Nouvel état de parser (utilisé à la connexion / reconnexion)."""
    return ParserState()
