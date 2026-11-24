"""Aides aux tests de la feature 11 (app ``imports``).

CSV d'acquisition DÉTERMINISTES et requêtes multipart de
``POST /api/v1/imports/``. La task Celery ``imports.process_import`` tourne
EAGER (``CELERY_TASK_ALWAYS_EAGER`` des settings de test) : un POST accepté a
déjà été traité au retour de la requête — le statut final se lit directement
sur le job, sans polling.

Les fichiers d'upload et les segments bruts vont dans des répertoires
temporaires (settings/testing) : aucun nettoyage à prévoir côté dépôt.
"""

from __future__ import annotations

import json
from collections.abc import Iterable, Sequence
from datetime import UTC, datetime, timedelta

from django.core.files.uploadedfile import SimpleUploadedFile

from apps.accounts.tests.helpers import auth_headers
from apps.measurements.tests.helpers import BASE_TIME  # noqa: F401  (re-exporté)

#: Route de création des jobs d'import.
IMPORTS_URL = "/api/v1/imports/"

#: En-tête par défaut (2 canaux) et mapping colonne → canal correspondant.
DEFAULT_HEADER = ("timestamp", "ch_a", "ch_b")
DEFAULT_MAPPING = [{"column": "ch_a", "channel_id": 1}, {"column": "ch_b", "channel_id": 2}]

_BOM_UTF8 = b"\xef\xbb\xbf"


def iso_utc(value: datetime) -> str:
    """Instant → ISO-8601 UTC à la milliseconde (format des blocs du protocole)."""
    return value.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"


def data_row(
    index: int, *, base: datetime = BASE_TIME, sample_rate: float = 500.0, n_channels: int = 2
) -> list[str]:
    """Ligne de données déterministe : timestamp ISO à l'intervalle exact 1/sample_rate."""
    stamp = iso_utc(base + timedelta(seconds=index / sample_rate))
    values = [f"{((index * 7 + channel * 13) % 97) / 10.0:.1f}" for channel in range(n_channels)]
    return [stamp] + values


def relative_row(index: int, *, sample_rate: float = 500.0, n_channels: int = 2) -> list[str]:
    """Ligne de données à timestamp RELATIF (secondes depuis le début)."""
    stamp = f"{index / sample_rate:.6f}"
    values = [f"{((index * 7 + channel * 13) % 97) / 10.0:.1f}" for channel in range(n_channels)]
    return [stamp] + values


def csv_bytes(
    header: Sequence[str],
    rows: Iterable[Sequence[str]],
    *,
    separator: str = ",",
    bom: bool = False,
) -> bytes:
    """Contenu CSV UTF-8 (BOM optionnel) — ``rows`` peut être un générateur.

    Une ligne vide (``[]``) produit une ligne blanche dans le fichier
    (ignorée par le parser, ni comptée ni rejetée).
    """
    text = separator.join(header) + "\n"
    for row in rows:
        text += separator.join(row) + "\n"
    content = text.encode("utf-8")
    return _BOM_UTF8 + content if bom else content


def post_import(
    client,
    user,
    content: bytes,
    *,
    athlete,
    mapping=None,
    file_name: str = "import.csv",
    device_id=None,
    setup_id=None,
    sample_rate: str = "500",
    data_type: str = "emg_raw",
    units: str = "raw",
    timestamp_base: str | None = None,
    notes: str = "",
):
    """POST multipart de ``/api/v1/imports/`` pour ``user`` (auth Bearer)."""
    payload = {
        "file": SimpleUploadedFile(file_name, content, content_type="text/csv"),
        "athlete_id": str(athlete.pk),
        "sample_rate": sample_rate,
        "data_type": data_type,
        "units": units,
        "channel_mapping": json.dumps(mapping if mapping is not None else DEFAULT_MAPPING),
    }
    if device_id is not None:
        payload["device_id"] = str(device_id)
    if setup_id is not None:
        payload["setup_id"] = str(setup_id)
    if timestamp_base is not None:
        payload["timestamp_base"] = timestamp_base
    if notes:
        payload["notes"] = notes
    return client.post(IMPORTS_URL, payload, **auth_headers(user))


def assert_error(response, status_code: int, code: str) -> None:
    """Réponse d'erreur au format unique : statut HTTP + ``error.code`` stable."""
    assert response.status_code == status_code, response.data
    body = response.json()
    assert body["error"]["code"] == code, body
