"""Parser pur du capteur « MyoWare 2.0 Wireless Shield » (DEV-23387).

⚠️ Agencement validé par POC (2026-11-29), PAS par une mesure prolongée du
relay — voir documentation/acquisition-protocol/SENSOR_FINDINGS.md et
docs/P16-capture-myo-ware.md.

Le firmware du shield (`MyoWareBLEPeripheral`) envoie, par notification BLE,
une chaîne ASCII avec UNE mesure (``String(myoware.readSensorOutput(outputType))``),
p. ex. ``"12.34"`` ou ``"12.34\\n"``. Le parser tolère l'échappement des
caractères de contrôle (POC : ``strip("\\x00 \\r\\n")``), ignore et compte les
payloads illisibles, et ne génère aucune trame avec un compteur/horodatage
(le shield n'en expose pas).

Règles (AGENTS.md) : aucune perte silencieuse — chaque payload illisible est
compté dans :class:`ParserState` ; l'horodatage vient de l'horloge monotone de
l'hôte (jamais de l'heure d'arrivée « seule » quand mieux existe ; ici, rien
n'existe côté capteur).
"""

from __future__ import annotations

import math
import time
from dataclasses import dataclass

from emg_agent.adapters.profiles import SensorProfile
from emg_agent.adapters.types import SampleFrame

_MAX_TEXT_LENGTH = 64  # une mesure en ASCII tient largement en 32 octets


@dataclass(slots=True)
class ParserState:
    """État du parser entre notifications (aucune perte silencieuse).

    ``duplicates`` et ``lost_samples`` sont gardés (à 0) pour garder la même
    interface que le parser du prototype (l'adaptateur les relaie dans ses
    stats) : le MyoWare n'expose ni compteur ni horodatage, donc aucun n'est
    jamais émis — toute perte éventuelle est visible via ``invalid_payloads``.
    """

    last_counter: int | None = None  # toujours None (pas de compteur capteur)
    duplicates: int = 0
    lost_samples: int = 0
    invalid_payloads: int = 0


def make_parser_state() -> ParserState:
    """Nouvel état de parser (utilisé à la connexion / reconnexion)."""
    return ParserState()


def parse(payload: bytes, profile: SensorProfile, state: ParserState) -> list[SampleFrame]:
    """Décode UNE notification ; retourne 0 ou 1 trame à **1 échantillon**.

    - payload illisible (vide, trop long, non flottant) → compté dans
      ``invalid_payloads``, aucune trame (le flux reste exploitable ensuite) ;
    - valeur non finie (NaN/Inf) → comptée comme invalide ;
    - sinon → 1 trame dont ``values`` = ``{channel_id: (valeur_échellee,)}``.
    """
    text = payload.decode(errors="ignore").strip("\x00 \t\r\n\v\f")
    if not text or len(text) > _MAX_TEXT_LENGTH:
        state.invalid_payloads += 1
        return []

    try:
        value = float(text)
    except ValueError:
        state.invalid_payloads += 1
        return []
    if not math.isfinite(value):
        state.invalid_payloads += 1
        return []

    channel = profile.channels[0]
    if channel.scale is not None:
        scale, offset = channel.scale, channel.offset or 0.0
        physical = value * scale + offset
    else:
        physical = value

    state.last_counter = None  # le MyoWare n'expose pas de compteur
    return [
        SampleFrame(
            values={channel.id: (physical,)},
            host_monotonic_ns=time.monotonic_ns(),
            device_counter=None,
            device_timestamp=None,
        )
    ]
