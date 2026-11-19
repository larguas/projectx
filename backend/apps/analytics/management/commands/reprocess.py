"""Commande ``manage.py reprocess`` : retraitement en masse (feature 09).

Exemples::

    make reprocess ARGS="--algorithm-version-below 1.2.0"
    manage.py reprocess --athlete <uuid> --since 2026-01-01 --until 2026-06-30
    manage.py reprocess --resume <job_id>   # reprise d'un job interrompu

Le demandeur du job est le premier superutilisateur de la base (le retraitement
en masse est une action admin). Les runs sont expédiés par lots avec rate limit
; en mode Celery eager (tests), l'exécution est synchrone et le rapport final
est affiché directement.
"""

from django.core.management.base import BaseCommand, CommandError

from apps.analytics import services


class Command(BaseCommand):
    help = "Retraitement en masse des séances terminées (feature 09)."

    def add_arguments(self, parser):
        parser.add_argument(
            "--algorithm-version-below",
            default=None,
            help="Version d'algorithme cible : les séances dont le dernier run est "
            "en dessous (ou sans run) sont sélectionnées.",
        )
        parser.add_argument("--athlete", default=None, help="UUID du sportif à retraiter.")
        parser.add_argument(
            "--session-type",
            choices=["training", "calibration", "test"],
            default=None,
            help="Type de séance (défaut : tous).",
        )
        parser.add_argument(
            "--since", default=None, help="Borne basse de période (date ou datetime ISO)."
        )
        parser.add_argument(
            "--until", default=None, help="Borne haute de période (date ou datetime ISO)."
        )
        parser.add_argument(
            "--resume",
            default=None,
            help="UUID d'un job existant à reprendre (les critères sont ignorés).",
        )

    def handle(self, *args, **options):
        if options["resume"]:
            try:
                report = services.resume_reprocess_job(options["resume"])
            except services.AnalyticsServiceError as exc:
                raise CommandError(exc.message) from None
        else:
            criteria = {
                key: value
                for key, value in {
                    "algorithm_version_below": options["algorithm_version_below"],
                    "athlete": options["athlete"],
                    "session_type": options["session_type"],
                    "since": options["since"],
                    "until": options["until"],
                }.items()
                if value is not None
            }
            from apps.accounts.models import User

            user = User.objects.filter(is_superuser=True).order_by("created_at").first()
            if user is None:
                raise CommandError("Aucun superutilisateur : impossible de créer le job.")
            try:
                job = services.create_reprocess_job(user, criteria)
                report = services.reprocess_report(str(job.pk))
            except services.AnalyticsServiceError as exc:
                raise CommandError(exc.message) from None
        self.stdout.write(
            self.style.SUCCESS(
                f"Job {report['id']} ({report['status']}) : total={report['total']} "
                f"dispatched={report['dispatched']} succeeded={report['succeeded']} "
                f"failed={report['failed']}"
            )
        )
