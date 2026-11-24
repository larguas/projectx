"""Génération des rapports de séance (feature 11 — ``SessionReport``).

Le contenu est basé sur le run de référence de la séance : le run réussi
épinglé s'il en existe un, sinon le run réussi le plus récent — même règle que
l'API d'analyse (``apps.analytics.services.get_session_analytics``). Si aucun
run n'est ``succeeded``, la génération lève ``ImportsServiceError`` avec le
code stable ``no_analysis`` (même code que la création du rapport, doc 11) :
la task conserve le message dans ``SessionReport.error``.

Traçabilité (décision n°6) : la version d'algorithme et les paramètres du run
figurent dans les TROIS formats :

- JSON : objet ``run`` (``algorithm_version``, ``params``) ;
- CSV  : lignes de méta ``# algorithm_version=…`` / ``# params=<json compact>`` ;
- PDF  : bloc « Traçabilité » + pied de page scientifique avec la version.

Formats (cf. doc 11 § « Rapports : contenu de génération ») :

- JSON : objet structuré ``{session, run, indicators, generated_at}`` — dates
  ISO UTC ;
- CSV  : lignes de méta ``#`` puis colonnes
  ``metric,scope,channel_id,window_start,window_end,value`` (échappement CSV) ;
- PDF  : page titre (nom du sportif, date de la séance, durée, source), bloc
  séance (placement déclaré ou « placement non déclaré » + canaux), tableau
  des indicateurs, pied de page scientifique OBLIGATOIRE. Police Helvetica —
  encodage latin-1 (caractères français OK ; typographie normalisée via
  ``_pdf_text``, jamais d'échec sur un caractère exotique).

:func:`report_filename` fournit le nom de fichier lisible ASCII
(``rapport-<slug>-<YYYYMMDD-HHMM>-<format>.<ext>``) — réutilisé par la vue de
téléchargement pour ``Content-Disposition``.

Les briques exportables ci-dessous servent aussi les VUES (création du
rapport, exports CSV de séance) : :func:`reference_run` (règle du run de
référence + code stable ``no_analysis``), :func:`csv_meta_lines` /
:func:`result_csv_row` / :data:`METRICS_CSV_HEADER` (contenu CSV commun).
"""

from __future__ import annotations

import csv
import io
import json
from datetime import UTC, datetime

from django.utils import timezone
from django.utils.text import slugify

from apps.imports.services.import_job import ImportsServiceError

# Pied de page scientifique obligatoire du PDF (doc 11) — sur CHAQUE page.
_PDF_FOOTER_NOTE = (
    "Indicateurs issus du traitement du signal EMG. La fatigue est un indicateur "
    "indirect, pas une mesure physiologique. Aucune interprétation médicale."
)

_FORMAT_EXTENSIONS = {"json": "json", "csv": "csv", "pdf": "pdf"}


def _iso_utc(value: datetime | None) -> str | None:
    """ISO-8601 UTC (suffixe ``Z``, secondes) pour un datetime, ou ``None``."""
    if value is None:
        return None
    return value.astimezone(UTC).isoformat(timespec="seconds").replace("+00:00", "Z")


def _athlete_name(athlete) -> str | None:
    """« Prénom Nom » du sportif (même règle que ``display_name``, feature 03)."""
    parts = [part.strip() for part in (athlete.user.first_name, athlete.user.last_name)]
    name = " ".join(part for part in parts if part)
    return name or None


def reference_run(session):
    """Run de référence : réussi épinglé, sinon le plus récent réussi.

    Lève ``ImportsServiceError(400, "no_analysis")`` si aucun run n'est
    ``succeeded`` — message lisible conservé dans ``SessionReport.error``.

    Exportable : la création du rapport (vue) et les exports CSV de séance
    partagent exactement cette règle.
    """
    from apps.analytics.models import AnalysisRun

    succeeded = session.analysis_runs.filter(status=AnalysisRun.Status.SUCCEEDED)
    pinned = succeeded.filter(is_pinned=True).order_by("-created_at").first()
    run = pinned or succeeded.order_by("-created_at").first()
    if run is None:
        raise ImportsServiceError(400, "no_analysis", "Aucun run réussi pour cette séance.")
    return run


def _duration_seconds(session) -> float | None:
    """Durée de la séance en secondes (None si bornes incomplètes)."""
    if session.started_at is None or session.ended_at is None:
        return None
    return (session.ended_at - session.started_at).total_seconds()


def build_report_content(report) -> bytes:
    """Génère le contenu du rapport (bytes) selon ``report.format``.

    Charge la séance (``select_related`` athlète + compte), le run de référence
    et ses indicateurs, puis délègue au constructeur du format. Lève
    ``ImportsServiceError`` : ``no_analysis`` (aucun run réussi),
    ``session_missing`` (séance absente — défensif, la FK est PROTECT) ou
    ``unsupported_format``.
    """
    from apps.imports.models import SessionReport
    from apps.sessions.models import Session

    session = (
        Session.objects.select_related("athlete", "athlete__user")
        .filter(pk=report.session_id)
        .first()
    )
    if session is None:
        raise ImportsServiceError(
            400, "session_missing", "La séance de ce rapport est introuvable."
        )

    run = reference_run(session)
    results = list(run.results.all())  # ordre du modèle : metric / canal / fenêtre
    channels = list(session.channels.select_related("muscle").all())
    generated_at = timezone.now()

    if report.format == SessionReport.Format.JSON_:
        return _build_json(session, run, results, channels, generated_at)
    if report.format == SessionReport.Format.CSV:
        return _build_csv(run, results, generated_at)
    if report.format == SessionReport.Format.PDF:
        return _build_pdf(session, run, results, channels, generated_at)
    raise ImportsServiceError(
        500, "unsupported_format", f"Format de rapport inconnu : {report.format!r}."
    )


def report_filename(report) -> str:
    """Nom de fichier lisible ASCII (doc 11) : ``rapport-<slug>-<YYYYMMDD-HHMM>-<format>.<ext>``.

    Le slug est celui du nom du sportif (repli ``athlete`` si vide — ex. nom
    sans caractères latinisables) ; le timestamp est le démarrage de la séance
    en UTC (repli : création du rapport).
    """
    session = report.session
    name = _athlete_name(session.athlete) if session.athlete_id is not None else None
    slug = slugify(name or "") or "athlete"
    stamp_dt = session.started_at or report.created_at
    stamp = stamp_dt.astimezone(UTC).strftime("%Y%m%d-%H%M")
    return f"rapport-{slug}-{stamp}-{report.format}.{_FORMAT_EXTENSIONS[report.format]}"


# --- JSON -----------------------------------------------------------------------


def _session_payload(session, channels: list) -> dict:
    return {
        "id": str(session.pk),
        "athlete_name": _athlete_name(session.athlete),
        "session_type": session.session_type,
        "status": session.status,
        "source": session.source,
        "notes": session.notes,
        "setup_declared": session.setup_declared,
        "started_at": _iso_utc(session.started_at),
        "ended_at": _iso_utc(session.ended_at),
        "duration_s": _duration_seconds(session),
        "channels": [
            {
                "channel_id": channel.channel_id,
                "muscle": channel.muscle.name if channel.muscle is not None else None,
                "side": channel.side or None,
                "data_type": channel.data_type,
                "units": channel.units or None,
            }
            for channel in channels
        ],
    }


def _run_payload(run) -> dict:
    return {
        "id": str(run.pk),
        "algorithm_version": run.algorithm_version,
        "params": run.params or {},
        "triggered_by": run.triggered_by,
        "finished_at": _iso_utc(run.finished_at),
    }


def _indicator_payload(result) -> dict:
    return {
        "metric": result.metric,
        "scope": result.scope,
        "channel_id": result.channel_id,
        "window_start": result.window_start,
        "window_end": result.window_end,
        "value": result.value,
    }


def _build_json(session, run, results: list, channels: list, generated_at: datetime) -> bytes:
    payload = {
        "session": _session_payload(session, channels),
        "run": _run_payload(run),
        "indicators": [_indicator_payload(result) for result in results],
        "generated_at": _iso_utc(generated_at),
    }
    return json.dumps(payload, ensure_ascii=False, indent=2).encode("utf-8")


# --- CSV ------------------------------------------------------------------------


def csv_meta_lines(run, generated_at: datetime) -> list[str]:
    """Lignes de méta ``#`` (traçabilité n°6) — version, paramètres, run, date.

    Partagées par le rapport CSV et les exports CSV de séance ; écrites BRUTES
    par l'appelant : ``params`` contient des virgules et ne doit pas être «
    échappé » par le writer CSV.
    """
    return [
        f"# algorithm_version={run.algorithm_version}",
        f"# params={json.dumps(run.params or {}, separators=(',', ':'))}",
        f"# run_id={run.pk}",
        f"# generated_at={_iso_utc(generated_at)}",
    ]


def result_csv_row(result) -> list:
    """Une ligne CSV d'indicateur (``metric,scope,channel_id,…,value``).

    Les valeurs NULL deviennent des cellules vides ; l'échappement est confié
    au writer CSV de l'appelant.
    """
    return [
        result.metric,
        result.scope,
        "" if result.channel_id is None else result.channel_id,
        "" if result.window_start is None else result.window_start,
        "" if result.window_end is None else result.window_end,
        "" if result.value is None else result.value,
    ]


#: En-tête CSV des indicateurs (rapport CSV et export ``metrics.csv``).
METRICS_CSV_HEADER = ["metric", "scope", "channel_id", "window_start", "window_end", "value"]


def _build_csv(run, results: list, generated_at: datetime) -> bytes:
    buffer = io.StringIO()
    for line in csv_meta_lines(run, generated_at):
        buffer.write(line + "\n")
    writer = csv.writer(buffer)
    writer.writerow(METRICS_CSV_HEADER)
    for result in results:
        writer.writerow(result_csv_row(result))
    return buffer.getvalue().encode("utf-8")


# --- PDF ------------------------------------------------------------------------


# Les polices core de fpdf2 (Helvetica) n'encodent que le latin-1 : la
# typographie courante (tirets, guillemets « intelligents », ellipses) est
# normalisée en équivalents ASCII, et tout caractère restant hors latin-1
# devient « ? » (jamais d'échec de génération sur un nom exotique).
_PDF_CHAR_REPLACEMENTS = {
    "\u2014": "-",  # tiret long
    "\u2013": "-",  # tiret demi-cadratin
    "\u2018": "'",  # apostrophe simple « ouvrante »
    "\u2019": "'",  # apostrophe simple / fermante
    "\u201c": '"',  # guillemets doubles « ouvrants »
    "\u201d": '"',  # guillemets doubles fermants
    "\u2026": "...",  # points de suspension
}


def _pdf_text(text: str) -> str:
    """Texte sûr pour la police Helvetica (latin-1) — cf. ``_PDF_CHAR_REPLACEMENTS``."""
    for source, target in _PDF_CHAR_REPLACEMENTS.items():
        text = text.replace(source, target)
    return text.encode("latin-1", "replace").decode("latin-1")


def _format_duration(seconds: float | None) -> str:
    if seconds is None or seconds < 0:
        return "-"
    total = int(seconds)
    hours, remainder = divmod(total, 3600)
    minutes, secs = divmod(remainder, 60)
    if hours:
        return f"{hours} h {minutes:02d} min {secs:02d} s"
    return f"{minutes} min {secs:02d} s"


def _format_value(value: float | None) -> str:
    if value is None:
        return "-"
    text = f"{value:.4f}".rstrip("0").rstrip(".")
    return text or "0"


def _build_pdf(session, run, results: list, channels: list, generated_at: datetime) -> bytes:
    from fpdf import FPDF

    class ReportPDF(FPDF):
        """Rapport A4 avec le pied de page scientifique obligatoire (chaque page)."""

        def __init__(self, algorithm_version: str) -> None:
            super().__init__(orientation="P", unit="mm", format="A4")
            self.algorithm_version = algorithm_version
            # Marge inférieure élargie : le pied de page occupe ~25 mm.
            self.set_auto_page_break(auto=True, margin=30)

        def line(self, text: str, h: float = 5.0) -> None:
            """Paragraphe pleine largeur ; le curseur repart du bord gauche.

            ``multi_cell`` de fpdf2 laisse par défaut le curseur en fin de
            cellule (droite, même ligne) : sans ce retour explicite, deux
            appels consécutifs se chevauchent (« not enough horizontal
            space »).
            """
            self.multi_cell(0, h, text, new_x="LMARGIN", new_y="NEXT")

        def footer(self) -> None:
            self.set_x(self.l_margin)
            self.set_y(-27)
            self.set_font("Helvetica", "I", 7)
            self.set_text_color(110, 110, 110)
            self.multi_cell(
                0,
                3.5,
                _pdf_text(_PDF_FOOTER_NOTE),
                align="C",
                new_x="LMARGIN",
                new_y="NEXT",
            )
            self.cell(
                0,
                4,
                _pdf_text(f"Version d'algorithme : {self.algorithm_version}"),
                align="C",
                new_x="LMARGIN",
                new_y="NEXT",
            )

    pdf = ReportPDF(run.algorithm_version)
    pdf.add_page()

    # --- Page titre ---------------------------------------------------------
    athlete_name = _athlete_name(session.athlete) or "Sportif inconnu"
    date_label = (
        session.started_at.astimezone(UTC).strftime("%Y-%m-%d %H:%M UTC")
        if session.started_at is not None
        else "-"
    )
    pdf.set_font("Helvetica", "B", 18)
    pdf.cell(0, 10, "Rapport de séance EMG", new_x="LMARGIN", new_y="NEXT")
    pdf.set_font("Helvetica", "", 13)
    pdf.cell(0, 7, _pdf_text(athlete_name), new_x="LMARGIN", new_y="NEXT")
    pdf.set_font("Helvetica", "", 10)
    pdf.line(_pdf_text(f"Date de la séance : {date_label}"))
    pdf.line(
        _pdf_text(
            f"Durée : {_format_duration(_duration_seconds(session))} - Source : "
            f"{session.get_source_display()}"
        )
    )

    # --- Bloc séance ---------------------------------------------------------
    pdf.ln(4)
    pdf.set_font("Helvetica", "B", 12)
    pdf.cell(0, 7, "Séance", new_x="LMARGIN", new_y="NEXT")
    pdf.set_font("Helvetica", "", 10)
    if session.setup_declared:
        pdf.line("Placement déclaré (muscle / côté des canaux) :")
    else:
        pdf.line("Placement non déclaré.")
    for channel in channels:
        muscle = channel.muscle.name if channel.muscle is not None else "?"
        units = f" ({channel.units})" if channel.units else ""
        pdf.line(
            _pdf_text(
                f"Canal {channel.channel_id} - {muscle} ({channel.get_side_display()}) - "
                f"{channel.data_type}{units}"
            )
        )
    if not channels:
        pdf.line("Aucun canal déclaré pour cette séance.")

    # --- Traçabilité (décision n°6) ------------------------------------------
    pdf.ln(3)
    pdf.set_font("Helvetica", "B", 12)
    pdf.cell(0, 7, "Traçabilité", new_x="LMARGIN", new_y="NEXT")
    pdf.set_font("Helvetica", "", 9)
    pdf.line(_pdf_text(f"Version d'algorithme : {run.algorithm_version}"), h=4.5)
    params = json.dumps(run.params or {}, separators=(",", ":"))
    pdf.line(_pdf_text(f"Paramètres de traitement : {params}"), h=4.5)

    # --- Indicateurs -----------------------------------------------------------
    pdf.ln(3)
    pdf.set_font("Helvetica", "B", 12)
    pdf.cell(0, 7, "Indicateurs", new_x="LMARGIN", new_y="NEXT")
    if results:
        with pdf.table(text_align="LEFT", line_height=5.5) as table:
            header = table.row()
            for title in ("Métrique", "Portée", "Canal", "Valeur"):
                header.cell(title)
            for result in results:
                row = table.row()
                row.cell(_pdf_text(result.metric))
                row.cell(_pdf_text(result.get_scope_display()))
                row.cell("-" if result.channel_id is None else str(result.channel_id))
                row.cell(_format_value(result.value))
    else:
        pdf.set_font("Helvetica", "", 10)
        pdf.line("Aucun indicateur produit par ce run.")

    return pdf.output()
