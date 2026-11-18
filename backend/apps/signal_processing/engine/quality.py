"""Qualité du signal : NaN/trous, saturation, fréquence réelle vs déclarée.

Produit un :class:`QualityReport` structuré (score 0–100, alertes typées, plages
problématiques). Le score est ``max(0, 100 - Σ poids(alerte))`` avec les poids
documentés dans :data:`ALERT_WEIGHTS`. Les vérifications applicables dépendent de
ce que le signal fournit (ex. la fréquence réelle n'est estimable qu'avec des
horodatages) ; celles réellement exécutées sont listées dans ``checks_run``.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np

from .types import ProcessingParams, Signal

#: Poids déduits du score (100) par alerte émise.
ALERT_WEIGHTS: dict[str, float] = {
    "missing_values": 5.0,  # par canal concerné
    "saturation": 10.0,  # par canal saturé
    "timestamp_gap": 5.0,  # par gap détecté (plafonné à 5 gaps dans le score)
    "sample_rate_mismatch": 20.0,
}

#: Plus de gaps que ça ne réduisent plus le score (le rapport reste exhaustif).
_MAX_SCORED_GAPS = 5


@dataclass(frozen=True)
class QualityAlert:
    """Alerte de qualité : code stable + message lisible + localisation."""

    code: str
    message: str
    severity: str  # "warning" | "error"
    channel: int | None = None
    start_idx: int | None = None
    end_idx: int | None = None  # exclusif
    value: float | None = None  # mesure associée (fraction, durée, fréquence...)


@dataclass(frozen=True)
class QualityReport:
    """Rapport de qualité structuré d'un signal."""

    score: float
    alerts: tuple[QualityAlert, ...]
    n_channels: int
    n_samples: int
    duration_s: float
    checks_run: tuple[str, ...]

    @property
    def ok(self) -> bool:
        """Vrai si aucune alerte d'erreur."""
        return not any(alert.severity == "error" for alert in self.alerts)

    def to_dict(self) -> dict:
        return {
            "score": self.score,
            "ok": self.ok,
            "alerts": [
                {
                    "code": a.code,
                    "message": a.message,
                    "severity": a.severity,
                    "channel": a.channel,
                    "start_idx": a.start_idx,
                    "end_idx": a.end_idx,
                    "value": a.value,
                }
                for a in self.alerts
            ],
            "n_channels": self.n_channels,
            "n_samples": self.n_samples,
            "duration_s": self.duration_s,
            "checks_run": list(self.checks_run),
        }


def assess_quality(signal: Signal, params: ProcessingParams) -> QualityReport:
    """Évalue la qualité de ``signal`` selon les paramètres configurables."""
    alerts: list[QualityAlert] = []
    checks: list[str] = []

    _check_missing_values(signal, alerts)
    checks.append("missing_values")

    if params.saturation_range is not None:
        _check_saturation(signal, params.saturation_range, alerts)
        checks.append("saturation")

    if signal.timestamps is not None:
        _check_timestamps(signal, params, alerts)
        checks.append("timestamps")

    score = max(0.0, 100.0 - _total_weight(alerts))
    return QualityReport(
        score=score,
        alerts=tuple(alerts),
        n_channels=signal.n_channels,
        n_samples=signal.n_samples,
        duration_s=signal.duration_s,
        checks_run=tuple(checks),
    )


def _check_missing_values(signal: Signal, alerts: list[QualityAlert]) -> None:
    """Échantillons manquants/corrompus (NaN ou infini) par canal."""
    for channel in range(signal.n_channels):
        bad = np.flatnonzero(~np.isfinite(signal.samples[channel]))
        if bad.size == 0:
            continue
        fraction = float(bad.size) / signal.n_samples
        severity = "error" if fraction >= 0.1 else "warning"
        alerts.append(
            QualityAlert(
                code="missing_values",
                message=(
                    f"canal {channel} : {bad.size} échantillon(s) non fini(s) "
                    f"({fraction:.1%} du signal)"
                ),
                severity=severity,
                channel=channel,
                start_idx=int(bad[0]),
                end_idx=int(bad[-1]) + 1,
                value=fraction,
            )
        )


def _check_saturation(
    signal: Signal, range_: tuple[float, float], alerts: list[QualityAlert]
) -> None:
    """Échantillons hors de la plage ``(low, high)`` (saturation ADC)."""
    low, high = range_
    for channel in range(signal.n_channels):
        row = signal.samples[channel]
        saturated = np.flatnonzero((row <= low) | (row >= high))
        if saturated.size == 0:
            continue
        fraction = float(saturated.size) / signal.n_samples
        severity = "error" if fraction >= 0.05 else "warning"
        alerts.append(
            QualityAlert(
                code="saturation",
                message=(
                    f"canal {channel} : {saturated.size} échantillon(s) saturés hors plage "
                    f"[{low}, {high}] ({fraction:.1%})"
                ),
                severity=severity,
                channel=channel,
                start_idx=int(saturated[0]),
                end_idx=int(saturated[-1]) + 1,
                value=fraction,
            )
        )


def _check_timestamps(signal: Signal, params: ProcessingParams, alerts: list[QualityAlert]) -> None:
    """Gaps d'horodatage et fréquence d'échantillonnage réelle vs déclarée."""
    assert signal.timestamps is not None
    diffs = np.diff(signal.timestamps)
    median_diff = float(np.median(diffs))

    estimated_rate = 1.0 / median_diff if median_diff > 0 else float("inf")
    declared = signal.sample_rate
    relative_error = abs(estimated_rate - declared) / declared
    if relative_error > params.sample_rate_tolerance:
        alerts.append(
            QualityAlert(
                code="sample_rate_mismatch",
                message=(
                    f"fréquence estimée {estimated_rate:.3f} Hz (horodatages) vs "
                    f"{declared:g} Hz déclarés ({relative_error:.1%} d'écart, "
                    f"tolérance {params.sample_rate_tolerance:.0%})"
                ),
                severity="error",
                value=estimated_rate,
            )
        )

    gap_threshold = params.max_gap_factor * median_diff
    gaps = np.flatnonzero(diffs > gap_threshold)
    for index in gaps:
        alerts.append(
            QualityAlert(
                code="timestamp_gap",
                message=(
                    f"gap d'horodatage de {diffs[index]:.3f} s entre les échantillons "
                    f"{index} et {index + 1} (seuil {gap_threshold:.3f} s)"
                ),
                severity="warning",
                start_idx=int(index),
                end_idx=int(index) + 1,
                value=float(diffs[index]),
            )
        )


def _total_weight(alerts: list[QualityAlert]) -> float:
    weight = 0.0
    scored_gaps = 0
    for alert in alerts:
        if alert.code == "timestamp_gap":
            if scored_gaps >= _MAX_SCORED_GAPS:
                continue
            scored_gaps += 1
        weight += ALERT_WEIGHTS[alert.code]
    return weight
