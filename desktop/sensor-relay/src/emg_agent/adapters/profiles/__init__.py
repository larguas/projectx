"""Profils capteur : description déclarative d'un modèle de capteur.

Un capteur = un profil TOML (ce package) + un parser pur (``bytes → frames``)
+ un transport (BLE, série…). Le reste du code ne connaît jamais le modèle de
capteur : il ne voit que le profil et les trames produites.

Voir ``docs/P10-ble-adapter-macos.md`` et
``documentation/acquisition-protocol/SENSOR_FINDINGS.md``.
"""

from __future__ import annotations

import tomllib
from dataclasses import dataclass
from pathlib import Path

from emg_agent.protocol.models import ConnectionType, DataType

__all__ = [
    "ProfileChannel",
    "SensorProfile",
    "SerialParams",
    "default_profile_path",
    "default_serial_profile_path",
    "list_profiles",
    "load_profile",
    "profile_path",
]

_PROFILES_DIR = Path(__file__).resolve().parent


@dataclass(frozen=True, slots=True)
class ProfileChannel:
    """Un canal tel que le capteur l'expose dans ses trames."""

    id: str
    data_type: DataType
    units: str
    resolution: int | None = None
    scale: float | None = None
    offset: float | None = None


@dataclass(frozen=True, slots=True)
class SerialParams:
    """Paramètres du port série (transport USB/série, P11)."""

    baud_rate: int
    bytesize: int = 8
    parity: str = "N"  # N, E, O, M, S (codes pyserial)
    stopbits: float = 1.0


@dataclass(frozen=True, slots=True)
class SensorProfile:
    """Profil complet d'un modèle de capteur (transport + échantillonnage)."""

    code: str
    name: str
    connection_type: ConnectionType
    service_uuid: str | None
    data_characteristic_uuid: str | None
    advertisement_name_prefix: str | None
    sample_rate: float
    samples_per_frame: int
    counter_bit_width: int | None
    has_device_timestamp: bool
    channels: tuple[ProfileChannel, ...]
    serial: SerialParams | None = None  # requis si le transport est série (P11)
    usb_vids: tuple[int, ...] = ()  # filtre de découverte (P11), vide = pas de filtre
    usb_pids: tuple[int, ...] = ()

    @property
    def counter_modulus(self) -> int | None:
        """Période de bouclage du compteur d'échantillons (2^largeur)."""
        if self.counter_bit_width is None:
            return None
        return 1 << self.counter_bit_width

    @property
    def frame_payload_size(self) -> int:
        """Taille attendue d'une trame brute en octets."""
        counter_bytes = (self.counter_bit_width + 7) // 8 if self.counter_bit_width else 0
        total = counter_bytes
        for channel in self.channels:
            sample_bytes = max((channel.resolution or 16) // 8, 1)
            total += sample_bytes * self.samples_per_frame
        return total


def default_profile_path() -> Path:
    """Chemin du profil par défaut embarqué (prototype_v1, hypothétique)."""
    return _PROFILES_DIR / "prototype_v1.toml"


def default_serial_profile_path() -> Path:
    """Chemin du profil série par défaut embarqué (prototype_v1, hypothétique)."""
    return _PROFILES_DIR / "prototype_v1_serial.toml"


def list_profiles() -> list[Path]:
    """Tous les profils TOML disponibles dans le package."""
    return sorted(_PROFILES_DIR.glob("*.toml"))


def profile_path(code: str) -> Path:
    """Chemin du profil TOML associé à un code de capteur connu.

    Raises ``ValueError`` si le profil n'existe pas : un code inconnu ne doit
    pas tomber sur un profil "défaut" silencieusement.
    """
    path = _PROFILES_DIR / f"{code}.toml"
    if not path.is_file():
        raise ValueError(f"Profil capteur inconnu : {code!r} ({path}) — cf. list_profiles()")
    return path


def load_profile(path: Path) -> SensorProfile:
    """Charge et valide un profil TOML.

    Lève ``ValueError`` si le fichier est illisible ou incohérent : un profil
    invalide doit être détecté au démarrage, pas en pleine séance.
    """
    try:
        raw = tomllib.loads(path.read_text(encoding="utf-8"))
    except (OSError, tomllib.TOMLDecodeError) as exc:
        raise ValueError(f"Profil illisible ({path}): {exc}") from exc

    model = raw.get("model", {})
    code = model.get("code")
    if not isinstance(code, str) or not code:
        raise ValueError(f"Profil invalide ({path}) : [model].code manquant")

    try:
        connection_type = ConnectionType(model.get("connection_type", "ble"))
    except ValueError as exc:
        raise ValueError(f"Profil invalide ({path}) : connection_type inconnu") from exc

    ble = raw.get("ble", {})
    sampling = raw.get("sampling", {})
    sample_rate = float(sampling.get("sample_rate", 0.0))
    if sample_rate <= 0:
        raise ValueError(f"Profil invalide ({path}) : [sampling].sample_rate doit être > 0")
    samples_per_frame = int(sampling.get("samples_per_frame", 0))
    if samples_per_frame <= 0:
        raise ValueError(f"Profil invalide ({path}) : [sampling].samples_per_frame doit être > 0")

    channels_raw = raw.get("channels", [])
    channels: list[ProfileChannel] = []
    for i, ch in enumerate(channels_raw):
        try:
            data_type = DataType(ch.get("data_type"))
        except ValueError as exc:
            raise ValueError(f"Profil invalide ({path}) : channels[{i}].data_type inconnu") from exc
        channels.append(
            ProfileChannel(
                id=str(ch["id"]),
                data_type=data_type,
                units=str(ch.get("units", "raw")),
                resolution=ch.get("resolution"),
                scale=ch.get("scale"),
                offset=ch.get("offset"),
            )
        )
    if not channels:
        raise ValueError(f"Profil invalide ({path}) : au moins un canal est requis")

    serial: SerialParams | None = None
    serial_raw = raw.get("serial", {})
    if isinstance(serial_raw, dict) and serial_raw:
        baud_rate = serial_raw.get("baud_rate", 0)
        if not isinstance(baud_rate, int) or baud_rate <= 0:
            raise ValueError(f"Profil invalide ({path}) : [serial].baud_rate doit être > 0")
        parity = str(serial_raw.get("parity", "N"))
        if parity not in ("N", "E", "O", "M", "S"):
            raise ValueError(f"Profil invalide ({path}) : [serial].parity inconnue ({parity!r})")
        serial = SerialParams(
            baud_rate=baud_rate,
            bytesize=int(serial_raw.get("bytesize", 8)),
            parity=parity,
            stopbits=float(serial_raw.get("stopbits", 1.0)),
        )

    usb_raw = raw.get("usb", {})
    usb_vids = tuple(int(v) for v in usb_raw.get("vids", []))
    usb_pids = tuple(int(p) for p in usb_raw.get("pids", []))

    return SensorProfile(
        code=code,
        name=str(model.get("name", code)),
        connection_type=connection_type,
        service_uuid=ble.get("service_uuid"),
        data_characteristic_uuid=ble.get("data_characteristic_uuid"),
        advertisement_name_prefix=ble.get("advertisement_name_prefix"),
        sample_rate=sample_rate,
        samples_per_frame=samples_per_frame,
        counter_bit_width=sampling.get("counter_bit_width"),
        has_device_timestamp=bool(sampling.get("has_device_timestamp", False)),
        channels=tuple(channels),
        serial=serial,
        usb_vids=usb_vids,
        usb_pids=usb_pids,
    )
