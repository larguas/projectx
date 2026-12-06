"""Types et conventions du moteur de traitement du signal (feature 08).

Package Python pur (NumPy/SciPy), sans aucune dépendance à Django : l'adaptateur
Django arrive en feature 09. Toute erreur de validation est levée via
:class:`SignalError` (sous-type de ``ValueError``) avec un message explicite.
"""

from __future__ import annotations

import json
import os
from collections.abc import Mapping
from dataclasses import asdict, dataclass, field
from typing import Any

import numpy as np

#: Version semver des algorithmes du moteur. **À incrémenter à chaque changement
#: d'algorithme** (filtre, feature, seuil de détection, formule) : c'est elle qui
#: garantit la reproductibilité et la traçabilité des résultats en aval (f. 09).
#:
#: Historique :
#: - ``1.0.0`` — implémentation initiale (feature 08).
ALGORITHM_VERSION = "1.0.0"

# --- Types de signal (protocole v1.0, voir shared/protocol/PROTOCOL.md) -------

EMG_RAW = "emg_raw"
EMG_RECTIFIED = "emg_rectified"
EMG_ENVELOPE = "emg_envelope"
IMU_ACCEL = "imu_accel"
IMU_GYRO = "imu_gyro"
IMU_ORIENTATION = "imu_orientation"

#: Types connus par le protocole. Le moteur accepte tout ``data_type`` non vide
#: (extensibilité par évolution du protocole) ; seuls les types ci-dessous sont
#: pris en charge par :func:`pipeline.run`.
KNOWN_DATA_TYPES: frozenset[str] = frozenset(
    {EMG_RAW, EMG_RECTIFIED, EMG_ENVELOPE, IMU_ACCEL, IMU_GYRO, IMU_ORIENTATION}
)


class SignalError(ValueError):
    """Erreur de validation ou d'usage du moteur (signal, paramètres, format)."""


@dataclass(frozen=True)
class Signal:
    """Signal multicanal : matrice ``(n_channels, n_samples)`` + métadonnées.

    - ``samples`` : ndarray numérique 2D (canaux × temps), converti en float64 ;
    - ``sample_rate`` : fréquence d'échantillonnage déclarée en Hz (> 0) ;
    - ``data_type`` : type du signal (``emg_raw``, ``imu_accel``, ...) — le
      pipeline adapte ses étapes à ce champ, jamais l'inverse ;
    - ``units`` : unités des échantillons (``raw``, ``mV``, ``mg``, ...), libres ;
    - ``calibration`` : métadonnées de calibration fournies par le capteur
      (facteurs d'échelle, offsets...), non interprétées par le moteur ;
    - ``channel_ids`` : identifiants des canaux (ex. ``ch_01``, ``x``/``y``/``z``) ;
    - ``timestamps`` : temps absolu (s) de chaque échantillon, strictement
      croissant — optionnel ; s'il est absent, l'axe temps est déduit de
      ``sample_rate`` (échantillon *i* à ``i / sample_rate`` secondes).
    """

    samples: np.ndarray
    sample_rate: float
    data_type: str
    units: str = ""
    calibration: dict[str, Any] | None = None
    channel_ids: tuple[str, ...] | None = None
    timestamps: np.ndarray | None = None

    def __post_init__(self) -> None:
        samples = np.asarray(self.samples, dtype=np.float64)
        if samples.ndim != 2:
            raise SignalError(
                f"samples doit être 2D (canaux × temps), reçu ndim={samples.ndim} "
                f"(shape={samples.shape})"
            )
        n_channels, n_samples = samples.shape
        if n_samples == 0:
            raise SignalError("samples ne peut pas contenir zéro échantillon")

        rate = float(self.sample_rate)
        if not np.isfinite(rate) or rate <= 0:
            raise SignalError(f"sample_rate doit être fini et > 0, reçu {self.sample_rate!r}")

        if not isinstance(self.data_type, str) or not self.data_type.strip():
            raise SignalError(f"data_type doit être une chaîne non vide, reçu {self.data_type!r}")

        object.__setattr__(self, "samples", samples)
        object.__setattr__(self, "sample_rate", rate)

        if self.channel_ids is not None:
            ids = tuple(self.channel_ids)
            if len(ids) != n_channels:
                raise SignalError(
                    f"channel_ids ({len(ids)}) doit correspondre au nombre de canaux ({n_channels})"
                )
            object.__setattr__(self, "channel_ids", ids)

        if self.calibration is not None:
            object.__setattr__(self, "calibration", dict(self.calibration))

        if self.timestamps is not None:
            ts = np.asarray(self.timestamps, dtype=np.float64)
            if ts.ndim != 1 or ts.shape[0] != n_samples:
                raise SignalError(
                    f"timestamps doit être 1D de longueur {n_samples}, reçu shape={ts.shape}"
                )
            if not np.all(np.diff(ts) > 0):
                raise SignalError("timestamps doit être strictement croissante")
            object.__setattr__(self, "timestamps", ts)

    @property
    def n_channels(self) -> int:
        return self.samples.shape[0]

    @property
    def n_samples(self) -> int:
        return self.samples.shape[1]

    def time_axis(self) -> np.ndarray:
        """Temps (s) de chaque échantillon : ``timestamps`` si fourni, sinon i/rate."""
        if self.timestamps is not None:
            return self.timestamps
        return np.arange(self.n_samples, dtype=np.float64) / self.sample_rate

    @property
    def duration_s(self) -> float:
        """Durée couverte (s) : entre le premier et le dernier échantillon."""
        axis = self.time_axis()
        return float(axis[-1] - axis[0]) if len(axis) > 1 else 0.0

    @property
    def metadata(self) -> dict[str, Any]:
        """Métadonnées d'entrée (traçabilité des résultats)."""
        return {
            "data_type": self.data_type,
            "units": self.units,
            "channel_ids": list(self.channel_ids) if self.channel_ids is not None else None,
            "n_channels": self.n_channels,
            "n_samples": self.n_samples,
            "sample_rate": self.sample_rate,
            "duration_s": self.duration_s,
            "has_timestamps": self.timestamps is not None,
        }


@dataclass(frozen=True)
class ProcessingParams:
    """Paramètres de traitement — tous configurables, sérialisables dict/JSON.

    Convention : les bornes en Hz sont validées contre la fréquence d'échantillonnage
    du signal au moment de l'application (erreur explicite si Nyquist est violé) ;
    ici on valide seulement la cohérence interne des paramètres.
    """

    # --- Filtre passe-bande Butterworth (zéro-phase, sosfiltfilt) --------------
    bandpass_enabled: bool = True
    #: Borne basse du passe-bande (Hz). Défaut 20 Hz : élimine le drift DC et les
    #: artefacts de mouvement bas.
    bandpass_low_hz: float = 20.0
    #: Borne haute du passe-bande (Hz). Défaut 200 Hz : doit rester < Nyquist.
    #: Le défaut est calibré pour le protocole v1.0 (échantillonnage 500 Hz) —
    #: les capteurs réels échantillonnent plus bas (ex. MyoWare 2.0 : ~331 Hz) ;
    #: ``apps.analytics.services._derive_bandpass_defaults`` complète alors ce
    #: défaut d'après le signal réel (marge sous Nyquist) avant validation.
    bandpass_high_hz: float = 200.0
    bandpass_order: int = 4

    # --- Notch (hum de secteur) -------------------------------------------------
    notch_enabled: bool = False
    #: Fréquence du notch (Hz) : 50 Hz (défaut, Europe), 60 Hz configurable.
    notch_freq_hz: float = 50.0
    #: Facteur Q du notch : plus c'est élevé, plus le rejet est étroit.
    notch_q: float = 30.0

    # --- Enveloppe (activation + sortie intermédiaire) --------------------------
    #: ``"rms"`` : fenêtre RMS glissante de largeur ``envelope_window_s`` ;
    #: ``"lowpass"`` : passe-bas Butterworth d'ordre 4, coupure ``1 / envelope_window_s``.
    envelope_method: str = "rms"
    #: Largeur de la fenêtre RMS (s), ou inverse de la coupure du passe-bas (s).
    envelope_window_s: float = 0.1

    # --- Fenêtrage des features par fenêtre -------------------------------------
    window_duration_s: float = 0.25
    #: Recouvrement relatif des fenêtres, dans [0, 1) : pas = durée × (1 - ratio).
    window_overlap_ratio: float = 0.5
    #: Ajoute une fenêtre partielle finale si le reste couvre ≥ 50 % d'une fenêtre
    #: (évite de tronquer la fin du signal pour l'activation).
    include_partial_tail: bool = True

    # --- Détection d'activation --------------------------------------------------
    activation_enabled: bool = True
    #: Durée (s) du début de signal utilisée comme baseline (repos supposé).
    activation_baseline_s: float = 0.5
    #: Seuil = moyenne(baseline) + k × écart-type(baseline).
    activation_k_sigma: float = 3.0
    #: Durée minimale (s) d'une phase active conservée (filtre les micro-à-coups).
    activation_min_duration_s: float = 0.1

    # --- Normalisation MVC (optionnelle, JAMAIS implicite) -----------------------
    #: Amplitude de référence (MVC) dans les unités du signal ; si fournie, les
    #: features d'amplitude (rms, mav, iemg, peak) et l'enveloppe sont rapportées
    #: en %MVC (× 100 / mvc_value). Les features spectrales ne sont pas touchées.
    mvc_value: float | None = None

    # --- Qualité du signal ---------------------------------------------------------
    #: Plage de saturation ``(low, high)`` : les échantillons hors plage sont
    #: considérés saturés (ex. pleine échelle ADC ±32768 en unités ``raw``).
    saturation_range: tuple[float, float] | None = None
    #: Tolérance relative entre la fréquence estimée (horodatages) et la déclarée.
    sample_rate_tolerance: float = 0.02
    #: Un gap d'horodatage > facteur × intervalle médian est signalé.
    max_gap_factor: float = 3.0

    # --- IMU -----------------------------------------------------------------------
    #: Axe de référence pour la détection de répétitions (doit exister dans
    #: ``channel_ids``) : ``"z"`` par défaut (axe vertical).
    imu_reference_axis: str = "z"
    #: Distance minimale entre deux pics/creux détectés (s).
    rep_min_distance_s: float = 0.5
    #: Prominence exigée = facteur × écart-type du signal de référence.
    rep_prominence_factor: float = 1.0
    #: ``"peak"`` (défaut) ou ``"valley"`` : type d'extrémum compté comme répétition.
    rep_mode: str = "peak"

    def __post_init__(self) -> None:
        if self.bandpass_low_hz <= 0 or self.bandpass_high_hz <= self.bandpass_low_hz:
            raise SignalError(
                f"passe-bande invalide : attendu 0 < bandpass_low_hz < bandpass_high_hz, "
                f"reçu {self.bandpass_low_hz}…{self.bandpass_high_hz}"
            )
        if not isinstance(self.bandpass_order, int) or isinstance(self.bandpass_order, bool):
            raise SignalError(f"bandpass_order doit être un entier, reçu {self.bandpass_order!r}")
        if self.bandpass_order < 1:
            raise SignalError(f"bandpass_order doit être ≥ 1, reçu {self.bandpass_order}")

        if not (np.isfinite(self.notch_freq_hz) and self.notch_freq_hz > 0):
            raise SignalError(f"notch_freq_hz doit être > 0, reçu {self.notch_freq_hz!r}")
        if not (np.isfinite(self.notch_q) and self.notch_q >= 1):
            raise SignalError(f"notch_q doit être ≥ 1, reçu {self.notch_q!r}")

        if self.envelope_method not in ("rms", "lowpass"):
            raise SignalError(
                f"envelope_method doit être 'rms' ou 'lowpass', reçu {self.envelope_method!r}"
            )
        if not (np.isfinite(self.envelope_window_s) and self.envelope_window_s > 0):
            raise SignalError(f"envelope_window_s doit être > 0, reçu {self.envelope_window_s!r}")

        if not (np.isfinite(self.window_duration_s) and self.window_duration_s > 0):
            raise SignalError(f"window_duration_s doit être > 0, reçu {self.window_duration_s!r}")
        if not (0.0 <= self.window_overlap_ratio < 1.0):
            raise SignalError(
                f"window_overlap_ratio doit être dans [0, 1), reçu {self.window_overlap_ratio!r}"
            )

        if not (np.isfinite(self.activation_baseline_s) and self.activation_baseline_s > 0):
            raise SignalError(
                f"activation_baseline_s doit être > 0, reçu {self.activation_baseline_s!r}"
            )
        if not (np.isfinite(self.activation_k_sigma) and self.activation_k_sigma >= 0):
            raise SignalError(f"activation_k_sigma doit être ≥ 0, reçu {self.activation_k_sigma!r}")
        if not (
            np.isfinite(self.activation_min_duration_s) and self.activation_min_duration_s >= 0
        ):
            raise SignalError(
                f"activation_min_duration_s doit être ≥ 0, reçu {self.activation_min_duration_s!r}"
            )

        if self.mvc_value is not None:
            mvc = float(self.mvc_value)
            if not np.isfinite(mvc) or mvc <= 0:
                raise SignalError(f"mvc_value doit être > 0 si fournie, reçu {self.mvc_value!r}")
            object.__setattr__(self, "mvc_value", mvc)

        if self.saturation_range is not None:
            low, high = (float(v) for v in self.saturation_range)
            if not low < high:
                raise SignalError(
                    f"saturation_range doit vérifier low < high, reçu {self.saturation_range!r}"
                )
            object.__setattr__(self, "saturation_range", (low, high))

        if not (np.isfinite(self.sample_rate_tolerance) and self.sample_rate_tolerance >= 0):
            raise SignalError(
                f"sample_rate_tolerance doit être ≥ 0, reçu {self.sample_rate_tolerance!r}"
            )
        if not (np.isfinite(self.max_gap_factor) and self.max_gap_factor >= 1.0):
            raise SignalError(f"max_gap_factor doit être ≥ 1, reçu {self.max_gap_factor!r}")

        if not isinstance(self.imu_reference_axis, str) or not self.imu_reference_axis.strip():
            raise SignalError(
                f"imu_reference_axis doit être une chaîne non vide, "
                f"reçu {self.imu_reference_axis!r}"
            )
        if not (np.isfinite(self.rep_min_distance_s) and self.rep_min_distance_s > 0):
            raise SignalError(f"rep_min_distance_s doit être > 0, reçu {self.rep_min_distance_s!r}")
        if not (np.isfinite(self.rep_prominence_factor) and self.rep_prominence_factor >= 0):
            raise SignalError(
                f"rep_prominence_factor doit être ≥ 0, reçu {self.rep_prominence_factor!r}"
            )
        if self.rep_mode not in ("peak", "valley"):
            raise SignalError(f"rep_mode doit être 'peak' ou 'valley', reçu {self.rep_mode!r}")

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)

    def to_json(self, **kwargs: Any) -> str:
        return json.dumps(self.to_dict(), **kwargs)

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> ProcessingParams:
        unknown = set(data) - set(cls.__dataclass_fields__)
        if unknown:
            raise SignalError(f"paramètres inconnus : {sorted(unknown)}")
        return cls(**dict(data))

    @classmethod
    def from_json(cls, raw: str) -> ProcessingParams:
        return cls.from_dict(json.loads(raw))


@dataclass(frozen=True)
class FeatureResult:
    """Résultat d'un calcul — valeurs + traçabilité complète.

    - ``values`` : ndarray ``(n_channels, n_windows)`` (features par canal et par
      fenêtre), ou dict JSON-sérialisable de ndarrays/scalaires/listes ;
    - ``times`` : temps de référence (s) de chaque colonne (ex. début de fenêtre),
      pour l'alignement sur le temps ;
    - ``algorithm_version`` : version des algorithmes ayant produit les valeurs ;
    - ``params`` : dictionnaire des paramètres utilisés (issue de
      :meth:`ProcessingParams.to_dict`) ;
    - ``sample_rate`` : fréquence du signal d'entrée ;
    - ``input_metadata`` : métadonnées du signal d'entrée (issue de
      :attr:`Signal.metadata`) ;
    - ``notes`` : remarques éventuelles (ex. features indisponibles pour le type).
    """

    name: str
    values: Any
    times: np.ndarray | None = None
    algorithm_version: str = ALGORITHM_VERSION
    params: dict[str, Any] = field(default_factory=dict)
    sample_rate: float | None = None
    input_metadata: dict[str, Any] = field(default_factory=dict)
    notes: tuple[str, ...] = ()

    def to_dict(self) -> dict[str, Any]:
        return {
            "name": self.name,
            "values": _jsonable(self.values),
            "times": None if self.times is None else self.times.tolist(),
            "algorithm_version": self.algorithm_version,
            "params": dict(self.params),
            "sample_rate": self.sample_rate,
            "input_metadata": _jsonable(self.input_metadata),
            "notes": list(self.notes),
        }

    def to_json(self, **kwargs: Any) -> str:
        return json.dumps(self.to_dict(), **kwargs)

    def save_npz(self, path: str | os.PathLike[str]) -> None:
        """Sérialise le résultat en ``.npz`` (arrays + métadonnées JSON)."""
        payload: dict[str, Any] = {
            "_name": np.array(self.name),
            "_algorithm_version": np.array(self.algorithm_version),
            "_params_json": np.array(json.dumps(self.params)),
            "_input_metadata_json": np.array(json.dumps(self.input_metadata)),
            "_sample_rate": np.array(self.sample_rate if self.sample_rate is not None else -1.0),
        }
        if self.times is not None:
            payload["times"] = np.asarray(self.times, dtype=np.float64)

        json_values: dict[str, Any] = {}
        values = self.values
        if isinstance(values, np.ndarray):
            payload["values"] = values
        elif isinstance(values, Mapping):
            for key, value in values.items():
                if isinstance(value, np.ndarray):
                    payload[str(key)] = value
                else:
                    json_values[str(key)] = _jsonable(value)
            if json_values:
                payload["_json_values"] = np.array(json.dumps(json_values))
        else:
            raise SignalError(
                f"values doit être un ndarray ou un dict de ndarrays/scalaires, "
                f"reçu {type(values)!r}"
            )

        np.savez_compressed(path, **payload)

    @classmethod
    def load_npz(cls, path: str | os.PathLike[str]) -> FeatureResult:
        """Inverse de :meth:`save_npz`."""
        with np.load(path, allow_pickle=False) as data:
            name = str(data["_name"])
            version = str(data["_algorithm_version"])
            params = json.loads(str(data["_params_json"]))
            metadata = json.loads(str(data["_input_metadata_json"]))
            sample_rate = float(data["_sample_rate"])
            if sample_rate < 0:
                sample_rate = None
            times = data["times"] if "times" in data else None

            json_values = json.loads(str(data["_json_values"])) if "_json_values" in data else {}
            arrays = {
                key: data[key] for key in data.files if not key.startswith("_") and key != "times"
            }
            if "values" in data:
                values: Any = data["values"]
            elif arrays or json_values:
                values = {**arrays, **json_values}
            else:
                raise SignalError(f"{path}: aucun value stocké")

        return cls(
            name=name,
            values=values,
            times=times,
            algorithm_version=version,
            params=params,
            sample_rate=sample_rate,
            input_metadata=metadata,
        )


def _jsonable(value: Any) -> Any:
    """Convertit récursivement un résultat en structures JSON-sérialisables."""
    if isinstance(value, np.ndarray):
        return value.tolist()
    if isinstance(value, np.floating):
        return float(value)
    if isinstance(value, np.integer):
        return int(value)
    if isinstance(value, Mapping):
        return {str(key): _jsonable(item) for key, item in value.items()}
    if isinstance(value, (list, tuple)):
        return [_jsonable(item) for item in value]
    if value is None or isinstance(value, (bool, int, float, str)):
        return value
    raise SignalError(f"valeur non sérialisable en JSON : {type(value)!r}")
