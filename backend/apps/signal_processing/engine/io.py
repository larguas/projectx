"""Lecture de signaux depuis CSV / npz vers :class:`Signal`.

Format CSV (une ligne par échantillon, valeurs séparées par des virgules) :

- la première colonne nommée ``timestamp`` (ou ``time``/``t``) est optionnelle et
  contient le temps absolu en secondes de chaque échantillon ;
- les colonnes numériques restantes sont les canaux, dans l'ordre de l'en-tête ;
- une cellule vide = échantillon manquant (NaN), détecté ensuite par la qualité.

Format npz : un signal est identifié par sa clé ``K`` accompagnée de métadonnées —
deux conventions sont reconnues :

- ``K_sample_rate``, ``K_units``, ``K_channel_ids``/``K_axis_ids``, ``K_timestamps``
  (fichiers consolidés fin de séance, feature 07) ;
- le préfixe raccourci ``P_*`` où ``P`` est ``K`` sans son dernier segment
  (ex. ``emg_raw`` → ``emg_sample_rate``, ``imu_accel`` → ``imu_axis_ids``),
  utilisé par les fixtures ``backend/tests/data/``.
"""

from __future__ import annotations

import csv
import zipfile
from pathlib import Path

import numpy as np

from .types import Signal, SignalError

#: Noms reconnus pour la colonne d'horodatage.
TIMESTAMP_COLUMN_NAMES: frozenset[str] = frozenset({"timestamp", "time", "t"})

#: Suffixes des clés de métadonnées npz (une clé portant l'un d'eux n'est jamais un signal).
_METADATA_SUFFIXES: tuple[str, ...] = (
    "_sample_rate",
    "_units",
    "_channel_ids",
    "_axis_ids",
    "_timestamps",
)


def load_csv(
    path: str | Path,
    *,
    data_type: str,
    sample_rate: float,
    units: str = "",
    channel_ids: tuple[str, ...] | None = None,
) -> Signal:
    """Lit un CSV en :class:`Signal` (voir le docstring du module pour le format)."""
    path = Path(path)
    try:
        handle = path.open(newline="", encoding="utf-8")
    except OSError as exc:
        raise SignalError(f"impossible d'ouvrir {path} : {exc}") from exc

    with handle:
        reader = csv.reader(handle)
        try:
            header = next(reader)
        except StopIteration:
            raise SignalError(f"{path} : fichier vide (pas d'en-tête)") from None

        if not header or all(not name.strip() for name in header):
            raise SignalError(f"{path} : en-tête vide")

        timestamp_idx: int | None = None
        for i, name in enumerate(header):
            if name.strip().lower() in TIMESTAMP_COLUMN_NAMES:
                timestamp_idx = i
                break

        channel_names = [name.strip() for i, name in enumerate(header) if i != timestamp_idx]
        if not channel_names:
            raise SignalError(f"{path} : aucune colonne de canal dans l'en-tête {header!r}")

        rows: list[list[float]] = []
        for line_no, row in enumerate(reader, start=2):
            if not row or all(not cell.strip() for cell in row):
                continue  # ligne blanche en fin de fichier
            values: list[float] = []
            for col, cell in enumerate(row):
                cell = cell.strip()
                if cell == "":
                    values.append(float("nan"))
                    continue
                try:
                    values.append(float(cell))
                except ValueError as exc:
                    raise SignalError(
                        f"{path} ligne {line_no}, colonne {header[col]!r} : valeur non numérique {cell!r}"
                    ) from exc
            if len(values) != len(header):
                raise SignalError(
                    f"{path} ligne {line_no} : {len(values)} valeurs, attendu {len(header)}"
                )
            rows.append(values)

    if not rows:
        raise SignalError(f"{path} : aucune ligne de données")

    matrix = np.array(rows, dtype=np.float64).T  # (canaux × temps)
    timestamps = None
    if timestamp_idx is not None:
        ts = matrix[timestamp_idx]
        if not np.all(np.diff(ts) > 0):
            raise SignalError(f"{path} : colonne d'horodatage non strictement croissante")
        timestamps = ts
        matrix = np.delete(matrix, timestamp_idx, axis=0)

    ids = tuple(channel_ids) if channel_ids is not None else tuple(channel_names)
    return Signal(
        samples=matrix,
        sample_rate=sample_rate,
        data_type=data_type,
        units=units,
        channel_ids=ids,
        timestamps=timestamps,
    )


def write_csv(path: str | Path, signal_data: Signal, *, include_timestamps: bool = True) -> None:
    """Écrit un :class:`Signal` au format CSV de :func:`load_csv` (aller-retour fidèle)."""
    path = Path(path)
    ids = signal_data.channel_ids or tuple(f"channel_{i}" for i in range(signal_data.n_channels))
    times = signal_data.time_axis()

    with path.open("w", newline="", encoding="utf-8") as handle:
        writer = csv.writer(handle)
        if include_timestamps and signal_data.timestamps is not None:
            writer.writerow(["timestamp", *ids])
            for i in range(signal_data.n_samples):
                writer.writerow(
                    [f"{times[i]:.6f}", *(f"{v:.6f}" for v in signal_data.samples[:, i])]
                )
        else:
            writer.writerow(list(ids))
            for i in range(signal_data.n_samples):
                writer.writerow([f"{v:.6f}" for v in signal_data.samples[:, i]])


def load_npz(path: str | Path) -> dict[str, Signal]:
    """Lit un ``.npz`` multi-signaux : retourne ``{data_type: Signal}``.

    Chaque clé ``K`` accompagnée de sa fréquence (conventions dans le docstring du
    module) est interprétée comme un signal de type ``K``. Lève
    :class:`SignalError` (avec le chemin du fichier) si le fichier est absent,
    illisible ou corrompu, ou si aucun signal n'y est reconnu.
    """
    path = Path(path)
    try:
        archive = np.load(path, allow_pickle=False)
    except (OSError, ValueError, zipfile.BadZipFile) as exc:
        # Fichier absent, illisible ou CORROMPU : le ValueError de numpy sur un
        # fichier poubelle (« pickled data ») et le BadZipFile d'un zip tronqué
        # échappaient au seul ``OSError`` — le SignalError portait alors un
        # message opaque SANS le chemin du fichier fautif (diagnostic impossible).
        raise SignalError(f"impossible d'ouvrir {path} : {exc}") from exc

    with archive:
        keys = set(archive.files)
        signals: dict[str, Signal] = {}
        for key in sorted(keys):
            if key.endswith(_METADATA_SUFFIXES):
                continue  # clé de métadonnées, pas un signal
            prefix = _metadata_prefix(key)
            rate_key = _first_existing(keys, f"{key}_sample_rate", f"{prefix}_sample_rate")
            if rate_key is None:
                continue

            samples = archive[key]
            if samples.ndim != 2:
                raise SignalError(
                    f"{path} : {key!r} doit être 2D (canaux × temps), shape={samples.shape}"
                )

            channel_ids = None
            ids_key = _first_existing(
                keys,
                f"{key}_channel_ids",
                f"{prefix}_channel_ids",
                f"{key}_axis_ids",
                f"{prefix}_axis_ids",
            )
            if ids_key is not None:
                channel_ids = tuple(str(v) for v in archive[ids_key].tolist())

            timestamps = None
            ts_key = _first_existing(keys, f"{key}_timestamps", f"{prefix}_timestamps")
            if ts_key is not None:
                timestamps = np.asarray(archive[ts_key], dtype=np.float64)

            units_key = _first_existing(keys, f"{key}_units", f"{prefix}_units")
            units = str(archive[units_key]) if units_key is not None else ""

            signals[key] = Signal(
                samples=samples,
                sample_rate=float(archive[rate_key]),
                data_type=key,
                units=units,
                channel_ids=channel_ids,
                timestamps=timestamps,
            )

    if not signals:
        raise SignalError(
            f"{path} : aucun signal reconnu (attendu ex. emg_raw + emg_raw_sample_rate)"
        )
    return signals


def _metadata_prefix(key: str) -> str:
    """Préfixe de métadonnées raccourci : ``emg_raw`` → ``emg``, ``imu_accel`` → ``imu``."""
    return key.rsplit("_", 1)[0] if "_" in key else key


def _first_existing(keys: set[str], *candidates: str) -> str | None:
    for candidate in candidates:
        if candidate in keys:
            return candidate
    return None
