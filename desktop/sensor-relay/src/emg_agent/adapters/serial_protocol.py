"""Encadrement série pur (P11) : ``bytes → [payloads]``, sans I/O.

⚠️ Protocole HYPOTHETIQUE (spike 06b non mesuré — voir
``documentation/acquisition-protocol/SENSOR_FINDINGS.md``), à confirmer avec le
vrai capteur :

- trame = ``[sync A5 5A][longueur u16 LE][payload N octets][CRC16-CCITT u16 LE]`` ;
- le CRC porte sur ``longueur + payload`` (polynôme 0x1021, init 0xFFFF) ;
- le payload a l'agencement du profil capteur (compteur + canaux, cf. P10).

Règles de robustesse (AGENTS.md : aucune perte silencieuse) :

- octets hors trame (avant la synchro) → comptés dans ``garbage_bytes`` ;
- longueur incohérente ou CRC invalide → trame rejetée, comptée dans
  ``invalid_frames``, puis **resynchronisation** : on re-scanne à partir de
  l'octet suivant la synchro échouée (une trame valide qui suivait est reprise) ;
- le flux peut être alimenté par morceaux arbitraires (trames coupées).
"""

from __future__ import annotations

import struct
from dataclasses import dataclass, field

SYNC = b"\xa5\x5a"
_HEADER_SIZE = len(SYNC) + 2  # sync + longueur u16 LE
_MAX_PAYLOAD = 4096  # garde-fou : au-delà, la « longueur » est corrompue


def crc16_ccitt(data: bytes) -> int:
    """CRC-16/CCITT-FALSE (polynôme 0x1021, init 0xFFFF, sans réflexion)."""
    crc = 0xFFFF
    for byte in data:
        crc ^= byte << 8
        for _ in range(8):
            crc = ((crc << 1) ^ 0x1021) if (crc & 0x8000) else (crc << 1)
            crc &= 0xFFFF
    return crc


def make_frame(payload: bytes, *, corrupt_crc: bool = False) -> bytes:
    """Construit une trame encadrée (utilisé par les tests / le capteur factice)."""
    length = len(payload)
    crc = crc16_ccitt(struct.pack("<H", length) + payload)
    if corrupt_crc:
        crc ^= 0xFFFF
    return SYNC + struct.pack("<H", length) + payload + struct.pack("<H", crc)


@dataclass(slots=True)
class FramerState:
    """État du décodeur entre appels de :func:`feed` (tampon + compteurs)."""

    buf: bytearray = field(default_factory=bytearray)
    garbage_bytes: int = 0  # octets jetés avant resynchronisation
    invalid_frames: int = 0  # trames rejetées (longueur ou CRC invalide)


def make_framer_state() -> FramerState:
    """Nouvel état de décodage (à la connexion / reconnexion)."""
    return FramerState()


def feed(data: bytes, state: FramerState, *, expected_size: int | None = None) -> list[bytes]:
    """Alimente le décodeur ; retourne les payloads dont le CRC est valide.

    ``expected_size`` (taille de payload du profil) permet de rejeter d'emblée
    une longueur incohérente au lieu d'attendre un CRC qui échouerait de toute
    façon. Toute perte est comptée dans ``state``, jamais ignorée.
    """
    state.buf.extend(data)
    payloads: list[bytes] = []
    buf = state.buf

    while True:
        sync_at = buf.find(SYNC)
        if sync_at < 0:
            # Garde le dernier octet : il peut être le premier de la synchro.
            keep = 1 if len(buf) else 0
            drop = len(buf) - keep
            if drop:
                del buf[:drop]
                state.garbage_bytes += drop
            break
        if sync_at:
            del buf[:sync_at]
            state.garbage_bytes += sync_at

        if len(buf) < _HEADER_SIZE:
            break  # synchro vue, longueur pas encore complète

        (length,) = struct.unpack_from("<H", buf, len(SYNC))
        if length > _MAX_PAYLOAD or (expected_size is not None and length != expected_size):
            # Longueur corrompue : on abandonne cette synchro et on re-scanne.
            del buf[: len(SYNC)]
            state.invalid_frames += 1
            continue

        total = _HEADER_SIZE + length + 2
        if len(buf) < total:
            break  # trame incomplète, on attend la suite

        payload = bytes(buf[_HEADER_SIZE : _HEADER_SIZE + length])
        (received_crc,) = struct.unpack_from("<H", buf, _HEADER_SIZE + length)
        if crc16_ccitt(struct.pack("<H", length) + payload) != received_crc:
            # CRC invalide : on abandonne cette synchro et on re-scanne (la
            # trame valide qui suivait, si elle existe, sera reprise).
            del buf[: len(SYNC)]
            state.invalid_frames += 1
            continue

        payloads.append(payload)
        del buf[:total]

    return payloads
