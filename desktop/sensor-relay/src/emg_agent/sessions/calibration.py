"""Calibration guidée (P08) : plans définis par des données, pas codés en dur.

Le module ne calcule pas la MVC (backend feature 09) ; il déroule le plan
(repos, répétitions) et pose les marqueurs ``set_start``/``set_end``.
"""

from __future__ import annotations

import asyncio
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from typing import Any, Protocol

SleepFunc = Callable[[float], Awaitable[None]]


@dataclass(frozen=True, slots=True)
class CalibrationStep:
    """Étape d'un plan guidé.

    - ``rest`` : pause de ``duration_s`` secondes ;
    - ``mvc`` : ``reps`` contractions de ``rep_s`` s avec ``rest_s`` s de repos.
    """

    kind: str  # "rest" | "mvc"
    duration_s: float = 0.0
    reps: int = 0
    rep_s: float = 0.0
    rest_s: float = 0.0


@dataclass(frozen=True, slots=True)
class CalibrationPlan:
    """Plan de calibration chargé depuis des données (JSON)."""

    name: str
    steps: tuple[CalibrationStep, ...]

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> CalibrationPlan:
        steps: list[CalibrationStep] = []
        for raw in data.get("steps", []):
            kind = str(raw.get("kind", ""))
            if kind not in ("rest", "mvc"):
                raise ValueError(f"Étape de calibration inconnue : {kind}")
            steps.append(
                CalibrationStep(
                    kind=kind,
                    duration_s=float(raw.get("duration_s", 0.0)),
                    reps=int(raw.get("reps", 0)),
                    rep_s=float(raw.get("rep_s", 0.0)),
                    rest_s=float(raw.get("rest_s", 0.0)),
                )
            )
        return cls(name=str(data.get("name", "calibration")), steps=tuple(steps))


class MarkerHost(Protocol):
    """Hôte posant des marqueurs (l'orchestrateur)."""

    async def add_marker(self, kind: str, text: str | None = None) -> int: ...


class CalibrationRunner:
    """Déroule un plan pendant l'enregistrement et pose les marqueurs."""

    def __init__(self, *, sleep: SleepFunc = asyncio.sleep) -> None:
        self._sleep = sleep

    async def run(self, host: MarkerHost, plan: CalibrationPlan) -> int:
        """Exécute le plan ; retourne le nombre de marqueurs posés."""
        placed = 0
        for step in plan.steps:
            if step.kind == "rest":
                await self._sleep(step.duration_s)
                continue
            await host.add_marker("set_start", text=f"mvc/{plan.name}")
            placed += 1
            reps = max(1, step.reps)
            for rep in range(1, reps + 1):
                await host.add_marker("rep_start", text=f"{plan.name} {rep}/{reps}")
                placed += 1
                await self._sleep(step.rep_s)
                await host.add_marker("rep_end", text=f"{plan.name} {rep}/{reps}")
                placed += 1
                if rep < reps and step.rest_s > 0:
                    await self._sleep(step.rest_s)
            await host.add_marker("set_end", text=f"mvc/{plan.name}")
            placed += 1
        return placed
