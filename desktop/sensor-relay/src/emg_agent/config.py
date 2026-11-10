"""Configuration du module : variables ``EMGAGENT_*`` + fichier TOML utilisateur.

Priorité (de la plus forte à la plus faible) :

1. arguments passés explicitement à ``load_config()`` (kwargs),
2. variables d'environnement préfixées ``EMGAGENT_`` (ex. ``EMGAGENT_API_BASE_URL``),
3. fichier TOML dans le dossier de configuration utilisateur
   (``paths.config_file_path()``, optionnel — clés racine ou table ``[emgagent]``),
4. valeurs par défaut.

Aucun secret ne vit ici : les jetons vont dans le trousseau OS (P06).
"""

from __future__ import annotations

import tomllib
from typing import Any, Literal

from pydantic import Field, HttpUrl, field_validator
from pydantic.fields import FieldInfo
from pydantic_settings import BaseSettings, PydanticBaseSettingsSource, SettingsConfigDict

from emg_agent import paths

LogLevel = Literal["DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL"]


class TomlFileSource(PydanticBaseSettingsSource):
    """Lit la configuration depuis le fichier TOML du dossier de config utilisateur.

    Le fichier est optionnel. S'il existe, les clés sont lues au niveau racine ou
    dans une table ``[emgagent]`` (celle-ci prioritaire si les deux coexistent).
    Un fichier illisible ou invalide lève : la configuration cassée doit être
    visible (``doctor``), jamais avalée.
    """

    def get_field_value(self, field: FieldInfo, field_name: str) -> tuple[Any, str, bool]:
        # Non utilisé : ``__call__`` est surchargé pour lire le fichier en une fois.
        raise NotImplementedError

    def __call__(self) -> dict[str, Any]:
        path = paths.config_file_path()
        if not path.is_file():
            return {}
        with path.open("rb") as fh:
            data = tomllib.load(fh)
        section = data.get("emgagent")
        if isinstance(section, dict):
            return {k: v for k, v in section.items() if not isinstance(v, (dict, list))}
        return {k: v for k, v in data.items() if not isinstance(v, (dict, list))}


class Settings(BaseSettings):
    """Configuration de ``emg-agent`` (voir module docstring pour la priorité)."""

    model_config = SettingsConfigDict(env_prefix="EMGAGENT_", extra="ignore")

    #: URL racine de l'API backend.
    api_base_url: HttpUrl = Field(default=HttpUrl("http://localhost:8000"))
    #: URL du frontend web (liens partagés avec l'utilisateur) ; optionnel.
    web_base_url: HttpUrl | None = None
    #: Durée d'un bloc d'échantillons en millisecondes (protocole, P02).
    block_duration_ms: int = Field(default=200, gt=0)
    #: Taille maximale du spool local en Mo avant purge (P05).
    spool_max_mb: int = Field(default=2048, gt=0)
    #: Niveau de log (console + fichier JSON).
    log_level: LogLevel = "INFO"
    #: Port de l'API de contrôle locale (127.0.0.1, P09).
    control_port: int = Field(default=8420, ge=1, le=65535)

    @field_validator("log_level", mode="before")
    @classmethod
    def _normalize_log_level(cls, value: object) -> str:
        return str(value).upper()

    @classmethod
    def settings_customise_sources(
        cls,
        settings_cls: type[BaseSettings],
        init_settings: PydanticBaseSettingsSource,
        env_settings: PydanticBaseSettingsSource,
        dotenv_settings: PydanticBaseSettingsSource,
        file_secret_settings: PydanticBaseSettingsSource,
    ) -> tuple[PydanticBaseSettingsSource, ...]:
        # Pas de .env ni de secrets de fichiers : init > environnement > TOML.
        return (init_settings, env_settings, TomlFileSource(settings_cls=settings_cls))


def load_config(**overrides: Any) -> Settings:
    """Charge la configuration (défauts < fichier TOML < variables ``EMGAGENT_*``).

    :param overrides: valeurs passées explicitement (priorité maximale ; tests,
        et points d'entrée qui construisent une config ad hoc).
    """
    return Settings(**overrides)
