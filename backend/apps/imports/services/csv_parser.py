"""Parser CSV d'acquisition en streaming (feature 11 — imports).

Le fichier n'est JAMAIS chargé en mémoire : les lignes sont lues une à une
(``csv.reader`` sur un flux texte) et regroupées en blocs du protocole v1.0,
bornés à la fois par ``INGEST_MAX_SAMPLES_PER_BLOCK`` (échantillons par canal)
et par ``INGEST_MAX_BLOCK_BYTES`` (taille encodée — un fichier à beaucoup de
canaux impose des blocs plus courts).

Règles du format (cf. ``docs/11-import-reports.md`` §Format CSV) :

- encodage UTF-8, BOM toléré ; séparateur `,` ou `;` décidé sur la ligne
  d'en-tête (le plus fréquent) ; fin de ligne ``\\n`` ou ``\\r\\n`` ;
- première colonne = timestamp (``timestamp`` / ``time`` / ``t``, insensible à
  la casse) ; colonnes suivantes = canaux, toutes couvertes par le mapping ;
- timestamps ISO-8601 (offset accepté, naïf supposé UTC) OU nombre = secondes
  depuis le début de l'enregistrement (base : ``timestamp_base`` sinon
  maintenant UTC, figée au démarrage du parsing) ;
- cellule vide/illisible → ligne entière rejetée et consignée dans ``errors``
  comme ``(ligne, colonne, valeur, raison)`` — jamais de devinette ; les lignes
  valides continuent.

La sortie est un générateur de blocs (``blocks()``) : ``session_id``/
``device_id`` y sont ABSENTS (inconnus au parsing — la task les injecte).
``errors`` et ``stats`` sont remplis à la consommation ; ``duration_s`` et
l'avertissement d'intervalle médian ne sont finalisés qu'en fin d'itération.
"""

from __future__ import annotations

import csv
import io
import math
import random
import statistics
import time
from collections.abc import Iterator, Mapping, Sequence
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any

from django.conf import settings

#: Noms acceptés pour la colonne de timestamp (insensible à la casse).
TIMESTAMP_COLUMNS = frozenset({"timestamp", "time", "t"})

#: Capacité du réservoir d'intervalles pour le médian : mémoire bornée — un
#: fichier de 10 M de lignes n'en garde que 4096, échantillonnés uniformément.
_MEDIAN_RESERVOIR = 4096

_BOM_UTF8 = b"\xef\xbb\xbf"


class CsvParseError(Exception):
    """Format CSV invalide (fichier vide, en-tête ou mapping incohérent...)."""


@dataclass(frozen=True)
class CsvHeader:
    """En-tête lu : colonnes dans l'ordre du fichier + séparateur détecté."""

    columns: tuple[str, ...]
    separator: str


def parse_iso_utc(raw: str) -> datetime:
    """Instant ISO-8601 → ``datetime`` UTC (offset accepté, naïf supposé UTC).

    Lève ``ValueError`` si la chaîne n'est pas un instant lisible.
    """
    dt = datetime.fromisoformat(raw)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=UTC)
    return dt.astimezone(UTC)


def _detect_separator(header_line: str) -> str:
    """Séparateur de l'en-tête : le plus fréquent entre `,` et `;` (`,` sinon)."""
    if header_line.count(";") > header_line.count(","):
        return ";"
    return ","


def _parse_header_line(raw_line: bytes) -> CsvHeader:
    """Première ligne binaire → colonnes + séparateur (lève ``CsvParseError``)."""
    if raw_line.startswith(_BOM_UTF8):
        raw_line = raw_line[len(_BOM_UTF8) :]
    try:
        line = raw_line.decode("utf-8")
    except UnicodeDecodeError as exc:
        raise CsvParseError(f"Fichier non UTF-8 : {exc}.") from exc
    line = line.strip()
    if not line:
        raise CsvParseError("Fichier vide ou en-tête manquant.")
    separator = _detect_separator(line)
    columns = tuple(cell.strip() for cell in next(csv.reader([line], delimiter=separator)))
    return CsvHeader(columns=columns, separator=separator)


def read_header(stream) -> CsvHeader:
    """Lit la PREMIÈRE ligne (en-tête) d'un flux CSV binaire ouvert en lecture.

    Seule cette ligne est consommée — le reste du fichier reste lisible par un
    lecteur ultérieur (la task relit le fichier depuis le stockage).
    """
    return _parse_header_line(stream.readline())


def validate_mapping(columns: Sequence[str], mapping: Mapping[str, int]) -> None:
    """Vérifie la colonne de timestamp et la couverture du mapping.

    Lève ``CsvParseError`` (→ 400 ``mapping_mismatch`` à la vue) si : la
    première colonne n'est pas un timestamp, aucune colonne de données, colonnes
    en double, mapping incomplet ou inconnu par rapport à l'en-tête, ``channel_id``
    invalide, ou deux colonnes mappées sur le même canal. Le message liste les
    colonnes attendues.
    """
    if not columns:
        raise CsvParseError("En-tête vide : aucune colonne.")
    first = columns[0]
    if first.lower() not in TIMESTAMP_COLUMNS:
        raise CsvParseError(
            f"La première colonne doit être le timestamp (« timestamp », « time » "
            f"ou « t »), reçu : « {first} »."
        )
    data_columns = columns[1:]
    if not data_columns:
        raise CsvParseError("Aucune colonne de données après la colonne timestamp.")
    duplicates = sorted({c for c in data_columns if data_columns.count(c) > 1})
    if duplicates:
        raise CsvParseError(f"Colonnes en double dans l'en-tête : {', '.join(duplicates)}.")
    unknown = sorted(set(mapping) - set(data_columns))
    missing = [c for c in data_columns if c not in mapping]
    if unknown or missing:
        problems = []
        if missing:
            problems.append(f"colonnes non mappées : {', '.join(missing)}")
        if unknown:
            problems.append(f"colonnes du mapping absentes de l'en-tête : {', '.join(unknown)}")
        raise CsvParseError(
            f"Mapping incohérent avec l'en-tête ({'; '.join(problems)}) — "
            f"colonnes attendues : {', '.join(data_columns)}."
        )
    seen: dict[int, str] = {}
    for column in data_columns:
        channel_id = mapping[column]
        if isinstance(channel_id, bool) or not isinstance(channel_id, int) or channel_id < 1:
            raise CsvParseError(
                f"channel_id invalide pour la colonne « {column} » : {channel_id!r}."
            )
        if channel_id in seen:
            raise CsvParseError(
                f"Deux colonnes mappées sur le canal {channel_id} : "
                f"« {seen[channel_id]} » et « {column} »."
            )
        seen[channel_id] = column


def _parse_timestamp(raw: str, base: datetime) -> datetime | None:
    """Cellule de timestamp → instant UTC, ou ``None`` si illisible.

    ISO-8601 d'abord (offset accepté, naïf supposé UTC), sinon nombre =
    secondes depuis le début, reportées sur ``base``.
    """
    if not raw:
        return None
    try:
        return parse_iso_utc(raw)
    except ValueError:
        pass
    try:
        seconds = float(raw)
    except ValueError:
        return None
    if not math.isfinite(seconds):
        return None
    return base + timedelta(seconds=seconds)


def _iso_utc(value: datetime) -> str:
    """Instant → ISO-8601 UTC à la milliseconde (format des blocs du protocole)."""
    return value.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z"


class CsvImportParser:
    """Parse un CSV d'acquisition et émet les blocs du protocole v1.0.

    ``stream`` : flux BINAIRE ouvert en lecture (le fichier n'est jamais chargé
    en mémoire). ``mapping`` : ``{nom de colonne : channel_id}`` couvrant toutes
    les colonnes de données — re-vérifié ici pour que le parser reste autonome
    (la création du job a déjà validé l'en-tête avant acceptation).

    Usage::

        with job.file.open("rb") as stream:
            parser = CsvImportParser(stream, mapping=mapping, ...)
            for block in parser.blocks():
                block["session_id"] = ...  # injectés par l'appelant
                block["device_id"] = ...

    ``blocks()`` est un générateur à passage unique : ``errors`` et ``stats``
    sont remplis au fil de la consommation ; ``duration_s`` et l'avertissement
    d'intervalle médian ne sont posés qu'en fin d'itération.
    """

    def __init__(
        self,
        stream,
        *,
        mapping: Mapping[str, int],
        sample_rate: float,
        data_type: str,
        units: str = "",
        timestamp_base: datetime | None = None,
    ) -> None:
        if not mapping:
            raise CsvParseError("Mapping vide : aucune colonne de données.")
        self._stream = stream
        self._mapping = dict(mapping)
        self._sample_rate = float(sample_rate)
        self._data_type = data_type
        self._units = units or ""
        self._base = timestamp_base
        self._sequence = 0
        self.errors: list[tuple[int, str, str, str]] = []
        self.stats: dict[str, Any] = {
            "total_lines": 0,
            "valid_samples": 0,
            "line_errors": 0,
            "duration_s": 0.0,
            "warnings": [],
        }
        # Taille des blocs : bornée par les échantillons PAR CANAL et par la
        # taille encodée (``INGEST_MAX_BLOCK_BYTES``) — un fichier à N canaux
        # larges impose des blocs plus courts pour rester sous le plafond.
        n_channels = len(self._mapping)
        overhead = 16 + n_channels * (4 + len("ch_99") + 4 + len(self._units))
        max_by_bytes = max(1, (settings.INGEST_MAX_BLOCK_BYTES - overhead) // (8 * n_channels))
        self._samples_per_block = min(settings.INGEST_MAX_SAMPLES_PER_BLOCK, max_by_bytes)

    # --- Erreurs de lignes ---------------------------------------------------

    def _reject(self, line: int, column: str, value: str, reason: str) -> None:
        """Consigne le rejet d'une ligne (première cellule en défaut)."""
        self.errors.append((line, column, value, reason))
        self.stats["line_errors"] += 1

    # --- Blocs -----------------------------------------------------------------

    def _make_block(self, rows: list[list[float]], data_columns: Sequence[str], first_at: datetime):
        """Blocs v1.0 SANS session_id/device_id (injectés par la task)."""
        block = {
            "protocol_version": settings.PROTOCOL_CURRENT,
            "data_type": self._data_type,
            "sequence_number": self._sequence,
            "acquisition_timestamp": _iso_utc(first_at),
            "client_sent_at": _iso_utc(first_at),
            "sample_rate": self._sample_rate,
            "channels": [
                {
                    "channel_id": f"ch_{self._mapping[column]:02d}",
                    "units": self._units,
                    "samples": [row[idx] for row in rows],
                }
                for idx, column in enumerate(data_columns)
            ],
            "metadata": {"source": "import"},
        }
        self._sequence += 1
        return block

    def blocks(self) -> Iterator[dict]:
        """Générateur de blocs ; remplit ``errors``/``stats`` à la consommation."""
        started = time.monotonic()
        header = _parse_header_line(self._stream.readline())
        validate_mapping(header.columns, self._mapping)
        data_columns = header.columns[1:]
        n_channels = len(data_columns)

        # Base des secondes relatives : celle du job, sinon maintenant UTC —
        # figée UNE fois pour tout le fichier (jamais de dérive au fil des lignes).
        base = self._base if self._base is not None else datetime.now(UTC)

        text = io.TextIOWrapper(self._stream, encoding="utf-8-sig", newline="")
        reader = csv.reader(text, delimiter=header.separator)

        rows: list[list[float]] = []
        first_at: datetime | None = None
        prev_at: datetime | None = None
        reservoir: list[float] = []
        n_intervals = 0

        for line_no, row in enumerate(reader, start=2):
            if not row or all(not cell.strip() for cell in row):
                continue  # ligne blanche : ignorée (ni comptée, ni rejetée)
            self.stats["total_lines"] += 1
            if len(row) != len(header.columns):
                self._reject(
                    line_no,
                    "",
                    row[0] if row else "",
                    f"nombre de colonnes incohérent ({len(row)} au lieu de {len(header.columns)})",
                )
                continue
            stamp = _parse_timestamp(row[0].strip(), base)
            if stamp is None:
                self._reject(line_no, header.columns[0], row[0], "timestamp illisible")
                continue
            values: list[float] = []
            rejected = False
            # strict : les longueurs sont déjà vérifiées ci-dessus.
            for column, cell in zip(data_columns, row[1:], strict=True):
                text_cell = cell.strip()
                try:
                    value = float(text_cell)
                except ValueError:
                    reason = "cellule vide" if not text_cell else "valeur non numérique"
                    self._reject(line_no, column, cell, reason)
                    rejected = True
                    break
                if not math.isfinite(value):
                    self._reject(line_no, column, cell, "valeur non finie (NaN/Inf)")
                    rejected = True
                    break
                values.append(value)
            if rejected:
                continue

            if prev_at is not None:
                n_intervals += 1
                delta = (stamp - prev_at).total_seconds()
                if len(reservoir) < _MEDIAN_RESERVOIR:
                    reservoir.append(delta)
                else:
                    slot = random.randrange(n_intervals)
                    if slot < _MEDIAN_RESERVOIR:
                        reservoir[slot] = delta
            prev_at = stamp

            if first_at is None:
                first_at = stamp
            rows.append(values)
            self.stats["valid_samples"] += n_channels
            if len(rows) >= self._samples_per_block:
                yield self._make_block(rows, data_columns, first_at)
                rows.clear()
                first_at = None
        if rows and first_at is not None:
            yield self._make_block(rows, data_columns, first_at)

        # Fin d'itération : avertissement d'intervalle médian + durée du parsing.
        if len(reservoir) >= 2:
            median = statistics.median(reservoir)
            expected = 1.0 / self._sample_rate
            if abs(median - expected) > 0.2 * expected:
                self.stats["warnings"].append(
                    f"intervalle médian entre échantillons ({median:.6f} s) éloigné de "
                    f"1/sample_rate ({expected:.6f} s) de plus de 20 % — sample_rate "
                    f"déclaré : {self._sample_rate} Hz."
                )
        self.stats["duration_s"] = round(time.monotonic() - started, 3)
