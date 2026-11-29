"""Registre des parsers purs : profil → (fonction parse, fabrique de state).

Comme le reste du code (AGENTS.md), le reste de l'agent reste sans connaissance
du modèle de capteur : seul ce registre y fait référence, et il est explicite —
un nouveau capteur = un profil TOML + un parser pur + une ligne ici.
"""

from __future__ import annotations

from collections.abc import Callable
from typing import Any

from emg_agent.adapters.profiles import SensorProfile

# ``state`` est le type d'état du parser (Protocol-style) : volontaire ``Any``
# pour rester indépendant du registre interne des parsers.
ParseFn = Callable[..., list[Any]]
StateFactory = Callable[[], Any]


def parser_for(profile: SensorProfile) -> tuple[ParseFn, StateFactory]:
    """Retourne le parser pur associé au profil (aucun parsing implicite)."""
    if profile.code == "myoware_2_0":
        from emg_agent.adapters.myoware.parser import (
            make_parser_state as make_myoware_state,
        )
        from emg_agent.adapters.myoware.parser import parse as parse_myoware

        return parse_myoware, make_myoware_state

    from emg_agent.adapters.prototype_v1.parser import (
        make_parser_state as make_prototype_state,
    )
    from emg_agent.adapters.prototype_v1.parser import parse as parse_prototype

    return parse_prototype, make_prototype_state
