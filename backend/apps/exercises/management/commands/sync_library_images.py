"""Télécharge et extrait les illustrations RepDB (free tier) dans MEDIA_ROOT.

Usage : ``python manage.py sync_library_images [--zip <chemin>]``

Les fichiers ``*.webp`` ne sont jamais embarqués dans le repo (licence 3 du
Free tier RepDB — pas de redistribution du dataset) : cette commande les tire
du ZIP officiel (ou d'un fichier local avec ``--zip``) et les dépose sous
``MEDIA_ROOT/exercise-images/library/``. La migration ``0008`` a créé les
lignes de la bibliothèque à partir du manifest committé — la commande ici ne
touchant pas la base, les deux ne peuvent dériver que si le ZIP change.

Comportement :

- extraction des fichiers ``images/flat/*.webp`` uniquement (aucune image
  hors free tier, aucune copie du JSON du dataset : l'extrait est servi in-app
  sous ``/media/``, jamais ré-publié) ;
- chaque fichier pertinent du manifest (``library_manifest.json``) doit
  exister dans le ZIP — sinon échec explicite (manifest périmé ou ZIP corrompu) ;
- les fichiers du ZIP absents du manifest sont signalés sans échec : le manifest
  committé borne la bibliothèque servie par l'app, même si RepDB enrichit le free tier ;
- extraction idempotente : un fichier identique présent à l'issue de l'extraction
  est laissé tel quel (écrasé uniquement s'il diffère).
"""

import json
import tempfile
import urllib.request
import zipfile
from pathlib import Path

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError

# URL officielle du ZIP Free tier RepDB (README du dépôt du dataset).
REPDB_ZIP_URL = "https://cdn.repdb.co/repdb-assets/site/repdb-free.zip"
DOWNLOAD_TIMEOUT_SECONDS = 120


class Command(BaseCommand):
    help = "Télécharge et extrait les illustrations du free tier RepDB (jamais embarquées dans le repo)."

    def add_arguments(self, parser):
        parser.add_argument(
            "--zip",
            dest="zip_path",
            metavar="CHEMIN",
            help="Utilise ce ZIP local au lieu du ZIP officiel (test hors ligne).",
        )

    def handle(self, *args, **options):
        manifest = self._load_manifest()
        slugs_by_basename = {}
        for entry in manifest:
            slugs_by_basename[Path(entry["file"]).name] = entry["slug"]

        if options["zip_path"]:
            self._extract_from_local_zip(Path(options["zip_path"]), slugs_by_basename)
        else:
            self._extract_from_official_zip(slugs_by_basename)

    # -- interne ------------------------------------------------------------

    def _load_manifest(self):
        manifest_path = Path(self._app_path()) / "library_manifest.json"
        entries = []
        with open(manifest_path, encoding="utf-8") as fh:
            for line in fh:
                line = line.strip()
                if not line:
                    continue
                entries.append(json.loads(line))
        if not entries:
            raise CommandError(f"manifest vide ou illisible : {manifest_path}")
        return entries

    def _app_path(self):
        from django.apps import apps

        return apps.get_app_config("exercises").path

    def _extract_from_official_zip(self, slugs_by_basename):
        self.stdout.write(f"Téléchargement de {REPDB_ZIP_URL} …")
        try:
            # Le CDN bloque le User-Agent par défaut de urllib (403) — on envoie
            # un UA identifiant explicite (GET public, ressource officielle).
            request = urllib.request.Request(
                REPDB_ZIP_URL,
                headers={"User-Agent": "emg-backend/0.1 (sync_library_images)"},
            )
            with urllib.request.urlopen(request, timeout=DOWNLOAD_TIMEOUT_SECONDS) as response:
                data = response.read()
        except Exception as exc:  # noqa: BLE001 - message explicite pour l'exploitant
            raise CommandError(
                f"Téléchargement impossible du ZIP RepDB ({exc}). "
                "Utilisez --zip <fichier> pour extraire depuis une copie locale."
            ) from exc
        with tempfile.TemporaryDirectory(prefix="repdb-free-") as tmpdir:
            zip_file = Path(tmpdir) / "repdb-free.zip"
            zip_file.write_bytes(data)
            self._extract_from_local_zip(zip_file, slugs_by_basename)

    def _extract_from_local_zip(self, zip_path: Path, slugs_by_basename):
        if not zip_path.exists():
            raise CommandError(f"Fichier ZIP introuvable : {zip_path}")
        try:
            archive = zipfile.ZipFile(zip_path)
        except zipfile.BadZipFile as exc:
            raise CommandError(f"Fichier ZIP illisible : {zip_path} ({exc})") from exc

        with archive:
            names = [n for n in archive.namelist() if n.startswith("images/flat/")]
            flat_names = set(n.split("/")[-1] for n in names)

            missing = [basename for basename in slugs_by_basename if basename not in flat_names]
            if missing:
                raise CommandError(
                    "manifest périmé ou ZIP corrompu — fichiers du manifest absents du ZIP :\n"
                    + "\n".join(f"  - images/flat/{m}" for m in missing)
                )

            media_dir = Path(settings.MEDIA_ROOT) / "exercise-images" / "library"
            media_dir.mkdir(parents=True, exist_ok=True)

            extracted = 0
            skipped_changed = 0
            kept_identical = 0
            for n in names:
                basename = n.split("/")[-1]
                if basename not in slugs_by_basename:
                    continue  # hors manifest : signalé à la fin, jamais copié
                target = media_dir / basename
                content = archive.read(n)
                if target.exists():
                    if target.read_bytes() == content:
                        kept_identical += 1
                        continue
                    skipped_changed += 1
                target.write_bytes(content)
                extracted += 1

            extra = sorted(flat_names - set(slugs_by_basename))
            if extra:
                self.stdout.write(
                    self.style.WARNING(
                        f"{len(extra)} fichiers du ZIP absents du manifest (ignorés) : "
                        + ", ".join(extra[:10])
                        + (" …" if len(extra) > 10 else "")
                    )
                )

        self.stdout.write(
            self.style.SUCCESS(
                f"sync_library_images : {extracted} fichier(s) extrait(s) "
                f"({kept_identical} identique(s) laissé(s), {skipped_changed} remplacé(s), {len(slugs_by_basename)} en attente)"
            )
        )
