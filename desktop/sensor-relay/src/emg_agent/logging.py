"""Logs structurés (structlog).

Deux sorties à partir d'un même flux :

- **console** (stderr) : lisible en dev (``ConsoleRenderer``),
- **fichier** JSON rotatif dans le dossier de logs (``paths.log_dir()``).

Règle absolue du module : les logs ne contiennent **jamais** d'échantillons,
de jetons ni d'en-têtes d'autorisation — le processeur ``mask_sensitive``
remplace par ``<masked>`` toute valeur dont la clé est sensible.
"""

from __future__ import annotations

import logging
import sys
from logging.handlers import RotatingFileHandler
from pathlib import Path
from typing import Any, TextIO

import structlog
from structlog.dev import ConsoleRenderer
from structlog.processors import JSONRenderer, TimeStamper, format_exc_info
from structlog.stdlib import BoundLogger, ProcessorFormatter

from emg_agent import paths

#: Nom du fichier de log JSON dans le dossier de logs.
LOG_FILE_NAME: str = "emg-agent.jsonl"

#: Clés (minuscules) dont la valeur est toujours masquée.
SENSITIVE_KEYS: frozenset[str] = frozenset(
    {"samples", "token", "access", "refresh", "authorization", "device_code"}
)

#: Sous-chaînes rendant une clé sensible (ex. ``access_token``, ``x-authorization``).
_SENSITIVE_SUBSTRINGS: tuple[str, ...] = ("token", "authorization")

#: Valeur de remplacement dans les logs.
MASKED: str = "<masked>"

DEFAULT_MAX_BYTES: int = 5_000_000
DEFAULT_BACKUP_COUNT: int = 3


def _is_sensitive_key(key: object) -> bool:
    lowered = str(key).lower()
    if lowered in SENSITIVE_KEYS:
        return True
    return any(sub in lowered for sub in _SENSITIVE_SUBSTRINGS)


def _scrub(value: Any) -> Any:
    """Masque récursivement les valeurs sensibles dans dicts/lists (sans toucher aux scalaires)."""
    if isinstance(value, dict):
        return {k: MASKED if _is_sensitive_key(k) else _scrub(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [_scrub(item) for item in value]
    return value


def mask_sensitive(logger: object, method_name: str, event_dict: dict[str, Any]) -> dict[str, Any]:
    """Processeur structlog : masque les champs sensibles avant tout rendu.

    Appliqué à la racine de l'événement et récursivement dans les dicts/lists
    imbriqués. La clé ``event`` (le message) n'est jamais masquée.
    """
    return {k: MASKED if _is_sensitive_key(k) else _scrub(v) for k, v in event_dict.items()}


class _StderrHandler(logging.StreamHandler[TextIO]):
    """Écrit sur le ``sys.stderr`` **courant** (résolu à l'émission).

    Un handler classique fige le stream au moment de la construction : sous
    pytest, c'est alors l'objet de capture du test en cours, fermé à la fin du
    test — toute émission ultérieure (thread daemon…) levait ``ValueError``.
    """

    def emit(self, record: logging.LogRecord) -> None:
        self.stream = sys.stderr
        super().emit(record)


def _pre_chain() -> list[Any]:
    """Processeurs communs aux événements natifs (structlog) et étrangers (stdlib)."""
    return [
        structlog.contextvars.merge_contextvars,
        structlog.stdlib.add_log_level,
        TimeStamper(fmt="iso", utc=True),
        mask_sensitive,
    ]


def setup_logging(
    level: str = "INFO",
    log_dir: Path | None = None,
    max_bytes: int = DEFAULT_MAX_BYTES,
    backup_count: int = DEFAULT_BACKUP_COUNT,
) -> Path:
    """Configure structlog + stdlib : console lisible (stderr) + fichier JSON rotatif.

    À appeler une fois au démarrage du processus ; rappelable (les handlers racine
    sont remplacés). Retourne le chemin du fichier de log.
    """
    numeric_level = logging.getLevelNamesMapping().get(level.upper())
    if numeric_level is None:
        raise ValueError(f"niveau de log inconnu : {level!r}")

    target_dir = log_dir if log_dir is not None else paths.log_dir()
    target_dir.mkdir(parents=True, exist_ok=True)
    log_file = target_dir / LOG_FILE_NAME

    chain = _pre_chain()
    structlog.configure(
        processors=[*chain, ProcessorFormatter.wrap_for_formatter],
        logger_factory=structlog.stdlib.LoggerFactory(),
        wrapper_class=BoundLogger,
        cache_logger_on_first_use=True,
    )

    root = logging.getLogger()
    for handler in list(root.handlers):
        root.removeHandler(handler)

    # ``remove_processors_meta`` purge ``_record``/``_from_structlog`` avant le rendu.
    # Ce n'est plus un argument du constructeur dans les structlog récents : c'est un
    # processeur à placer en tête de chaîne (les deux clés sont ajoutées par record).
    console_handler = _StderrHandler()
    console_handler.setFormatter(
        ProcessorFormatter(
            processors=[
                ProcessorFormatter.remove_processors_meta,
                ConsoleRenderer(colors=sys.stderr.isatty()),
            ],
            foreign_pre_chain=chain,
        )
    )

    file_handler = RotatingFileHandler(
        log_file, maxBytes=max_bytes, backupCount=backup_count, encoding="utf-8"
    )
    file_handler.setFormatter(
        ProcessorFormatter(
            processors=[
                ProcessorFormatter.remove_processors_meta,
                format_exc_info,
                JSONRenderer(ensure_ascii=False),
            ],
            foreign_pre_chain=[*chain, format_exc_info],
        )
    )

    root.addHandler(console_handler)
    root.addHandler(file_handler)
    root.setLevel(numeric_level)
    return log_file


def get_logger(name: str | None = None) -> BoundLogger:
    """Retourne un logger structlog (routé vers les handlers racine)."""
    return structlog.get_logger(name)  # type: ignore[no-any-return]


def bind_context(**context: Any) -> None:
    """Lie des champs de contexte (``session_id``, ``device_id``…) aux logs suivants.

    Utilisé par l'orchestration de séance (P08) pour étiqueter tous les logs
    d'une même séance sans passer les valeurs à chaque appel.
    """
    structlog.contextvars.bind_contextvars(**context)


def clear_context() -> None:
    """Efface le contexte lié par :func:`bind_context`."""
    structlog.contextvars.clear_contextvars()
