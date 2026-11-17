"""Format binaire compact des blocs dans les segments (feature 07).

Les échantillons ne sont JAMAIS écrits en JSON texte dans les segments
(décision d'architecture n°3) : chaque bloc y est encodé au format ``emgb``
(``EMG Binary``), défini ici — le transport client→API reste du JSON (cf.
``shared/protocol/PROTOCOL.md``), seul le STOCKAGE est binaire.

Format ``emgb/float64`` (little-endian, version 1) ::

    +----------------+----------------------------------------------+
    | champ          | encodage                                     |
    +----------------+----------------------------------------------+
    | magic          | 4s  = b"EMGB"                                |
    | version        | u8  = 1                                      |
    | n_channels     | u32 <                                        |
    | n_samples      | u32 < (par canal — tous de même longueur)    |
    | flags          | u8  : bit0 = sample_timestamps présent       |
    | channel_ids[i] | u16 < longueur + octets UTF-8                |
    | units[i]       | u16 < longueur + octets UTF-8                |
    | samples        | f64 × n_channels × n_samples (C, par canal)  |
    | timestamps?    | f64 × n_samples (si flags bit0)              |
    +----------------+----------------------------------------------+

``calibration`` et ``metadata`` ne sont PAS dans le segment : ce sont des
informations de contexte déjà tracées ailleurs (la calibration est figée sur
``SessionChannel``, le metadata du bloc n'a pas de valeur de relecture) — le
segment ne porte que les données brutes à rejouer.

Idempotence : ``block_checksum`` calcule le SHA-256 de la forme CANONIQUE du
bloc validé (champs de données uniquement — ``calibration``/``metadata`` exclus,
car informatifs). Le client qui reprend l'envoi d'un bloc doit renvoyer le MÊME
corps à l'identique : même séquence + même checksum = doublon accepté ; même
séquence + checksum différent = conflit (409).
"""

from __future__ import annotations

import hashlib
import json
import struct
from datetime import UTC, datetime

import numpy as np

ENCODING_EMGB_F64 = "emgb/float64"

_MAGIC = b"EMGB"
_FORMAT_VERSION = 1
_FLAG_SAMPLE_TIMESTAMPS = 0b1

_HEADER_STRUCT = struct.Struct("<4sBII B")  # magic, version, n_ch, n_samp, flags


def _iso_utc(value: datetime) -> str:
    """Représentation canonique UTC d'un instant (ISO-8601, seconde entière)."""
    return value.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"


def canonical_payload(validated: dict) -> dict:
    """Forme canonique d'un bloc VALIDÉ (deterministe, pour le checksum).

    Normalise les types (UUID → str, instants → ISO-8601 UTC, échantillons →
    float) et EXCLUT ``calibration`` / ``metadata`` (champs informatifs : une
    variation de contexte ne doit pas faire passer un doublon pour un conflit).
    """
    sample_timestamps = validated.get("sample_timestamps")
    return {
        "protocol_version": validated["protocol_version"],
        "session_id": str(validated["session_id"]),
        "device_id": str(validated["device_id"]),
        "sequence_number": int(validated["sequence_number"]),
        "acquisition_timestamp": _iso_utc(validated["acquisition_timestamp"]),
        "client_sent_at": _iso_utc(validated["client_sent_at"]),
        "sample_rate": float(validated["sample_rate"]),
        "data_type": validated["data_type"],
        "channels": [
            {
                "channel_id": channel["channel_id"],
                "units": channel["units"],
                "samples": [float(sample) for sample in channel["samples"]],
            }
            for channel in validated["channels"]
        ],
        "sample_timestamps": ([float(t) for t in sample_timestamps] if sample_timestamps else None),
        "dropped_samples": int(validated.get("dropped_samples") or 0),
    }


def block_checksum(validated: dict) -> str:
    """SHA-256 (hex) de la forme canonique du bloc validé — clé d'idempotence."""
    canonical = json.dumps(
        canonical_payload(validated), sort_keys=True, separators=(",", ":"), ensure_ascii=False
    ).encode("utf-8")
    return hashlib.sha256(canonical).hexdigest()


def _pack_str(value: str) -> bytes:
    raw = value.encode("utf-8")
    if len(raw) > 0xFFFF:
        raise ValueError(f"Chaîne trop longue pour le format emgb : {value!r}")
    return struct.pack("<H", len(raw)) + raw


def encode_block(validated: dict) -> bytes:
    """Encode un bloc validé au format ``emgb/float64`` (payload de segment).

    Args:
        validated : sortie du sérialiseur de validation (canaux avec
            ``channel_id`` / ``units`` / ``samples``, ``sample_timestamps``
            optionnel).

    Returns:
        Les octets à appender dans le segment (cf. ``RawStore.append``).
    """
    channels = validated["channels"]
    n_ch = len(channels)
    lengths = {len(channel["samples"]) for channel in channels}
    if len(lengths) != 1:
        raise ValueError("Tous les canaux d'un bloc doivent avoir la même longueur.")
    n_samp = lengths.pop()

    flags = 0
    timestamps = validated.get("sample_timestamps")
    if timestamps:
        flags |= _FLAG_SAMPLE_TIMESTAMPS

    header = _HEADER_STRUCT.pack(_MAGIC, _FORMAT_VERSION, n_ch, n_samp, flags)
    strings = b"".join(_pack_str(channel["channel_id"]) for channel in channels) + b"".join(
        _pack_str(channel["units"]) for channel in channels
    )

    samples = np.ascontiguousarray(
        [channel["samples"] for channel in channels], dtype=np.float64
    ).reshape(n_ch, n_samp)
    payload = header + strings + samples.tobytes()
    if timestamps:
        payload += np.ascontiguousarray(timestamps, dtype=np.float64).tobytes()
    return payload


def decode_block(data: bytes) -> dict:
    """Décode un payload ``emgb/float64`` lu dans un segment.

    Returns:
        Dict avec ``channel_ids`` (list[str]), ``units`` (list[str]),
        ``samples`` (ndarray float64 en forme ``(n_channels, n_samples)``) et
        ``sample_timestamps`` (ndarray float64 ou ``None``).

    Lève ``ValueError`` si le payload est tronqué, incohérent ou d'une autre
    version/magie — la relecture de finalisation doit pouvoir détecter un
    segment corrompu bloc par bloc.
    """
    if len(data) < _HEADER_STRUCT.size:
        raise ValueError("Payload emgb tronqué (en-tête incomplet).")
    magic, version, n_ch, n_samp, flags = _HEADER_STRUCT.unpack_from(data, 0)
    if magic != _MAGIC:
        raise ValueError(f"Magie emgb invalide : {magic!r}")
    if version != _FORMAT_VERSION:
        raise ValueError(f"Version emgb non supportée : {version}")

    pos = _HEADER_STRUCT.size
    channel_ids: list[str] = []
    units: list[str] = []
    for _ in range(n_ch * 2):
        if pos + 2 > len(data):
            raise ValueError("Payload emgb tronqué (longueur de chaîne).")
        (length,) = struct.unpack_from("<H", data, pos)
        pos += 2
        if pos + length > len(data):
            raise ValueError("Payload emgb tronqué (chaîne).")
        value = data[pos : pos + length].decode("utf-8")
        pos += length
        (channel_ids if len(channel_ids) < n_ch else units).append(value)

    expected = _HEADER_STRUCT.size + sum(2 + len(s.encode("utf-8")) for s in channel_ids + units)
    samples_bytes = n_ch * n_samp * 8
    timestamps_bytes = n_samp * 8 if flags & _FLAG_SAMPLE_TIMESTAMPS else 0
    total = expected + samples_bytes + timestamps_bytes
    if len(data) < total:
        raise ValueError("Payload emgb tronqué (échantillons).")

    samples = np.frombuffer(data, dtype=np.float64, count=n_ch * n_samp, offset=expected).reshape(
        n_ch, n_samp
    )
    result = {
        "channel_ids": channel_ids,
        "units": units,
        "samples": np.ascontiguousarray(samples),
        "sample_timestamps": None,
    }
    if flags & _FLAG_SAMPLE_TIMESTAMPS:
        result["sample_timestamps"] = np.frombuffer(
            data, dtype=np.float64, count=n_samp, offset=expected + samples_bytes
        ).copy()
    return result
