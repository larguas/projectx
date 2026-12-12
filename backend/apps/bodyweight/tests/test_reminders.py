"""Tests des rappels de pesée périodiques (feature 15).

Couvre le service ``send_due_checkin_reminders`` (appelé par la tâche Celery
``bodyweight.send_checkin_reminders``, planifiée par celery-beat) : notification
``weight_checkin`` pour les sportifs dont la pesée est due, idempotence par
``last_reminder_at``, exclusions (rappels désactivés, comptes désactivés).
"""

from datetime import timedelta
from decimal import Decimal

from django.utils import timezone

from apps.accounts.tests.factories import UserFactory
from apps.athletes.tests.factories import AthleteProfileFactory
from apps.bodyweight.models import WeightPlan
from apps.bodyweight.services import send_due_checkin_reminders
from apps.bodyweight.tasks import send_checkin_reminders
from apps.bodyweight.tests.factories import WeightEntryFactory, WeightPlanFactory
from apps.notifications.models import Notification


def _weight_checkin_notifications(user):
    return Notification.objects.filter(user=user, type=Notification.Type.WEIGHT_CHECKIN)


class TestSendDueCheckinReminders:
    def test_notifies_athlete_with_due_check_in(self):
        profile = AthleteProfileFactory()
        WeightEntryFactory(
            athlete=profile,
            measured_on=timezone.localdate() - timedelta(days=8),
            weight_kg=Decimal("80"),
        )
        WeightPlanFactory(athlete=profile, frequency="weekly")

        sent = send_due_checkin_reminders()

        assert sent == 1
        notification = _weight_checkin_notifications(profile.user).get()
        assert notification.object_type == Notification.ObjectType.BODYWEIGHT
        assert notification.object_id == profile.pk
        assert "7 jours" in notification.message
        plan = WeightPlan.objects.get(athlete=profile)
        assert plan.last_reminder_at is not None

    def test_message_includes_target(self):
        profile = AthleteProfileFactory()
        WeightPlanFactory(athlete=profile, target_weight_kg=Decimal("75"))

        assert send_due_checkin_reminders() == 1
        notification = _weight_checkin_notifications(profile.user).get()
        assert "75" in notification.message

    def test_skips_athlete_not_due(self):
        profile = AthleteProfileFactory()
        WeightEntryFactory(
            athlete=profile,
            measured_on=timezone.localdate() - timedelta(days=1),
            weight_kg=Decimal("80"),
        )
        WeightPlanFactory(athlete=profile, frequency="weekly")

        assert send_due_checkin_reminders() == 0
        assert not _weight_checkin_notifications(profile.user).exists()

    def test_skips_reminders_disabled(self):
        profile = AthleteProfileFactory()
        WeightPlanFactory(athlete=profile, reminders_enabled=False)

        assert send_due_checkin_reminders() == 0
        assert not _weight_checkin_notifications(profile.user).exists()

    def test_idempotent_within_interval(self):
        profile = AthleteProfileFactory()
        WeightPlanFactory(athlete=profile, frequency="weekly")
        now = timezone.now()

        # Premier rappel : envoyé, horodaté.
        assert send_due_checkin_reminders(now=now) == 1
        # Une seconde passe dans l'intervalle : plus rien à envoyer.
        assert send_due_checkin_reminders(now=now + timedelta(days=1)) == 0
        assert _weight_checkin_notifications(profile.user).count() == 1
        # Au-delà de l'intervalle (toujours dû) : nouveau rappel.
        assert send_due_checkin_reminders(now=now + timedelta(days=8)) == 1
        assert _weight_checkin_notifications(profile.user).count() == 2

    def test_skips_inactive_user(self):
        profile = AthleteProfileFactory()
        profile.user.is_active = False
        profile.user.save(update_fields=["is_active"])
        WeightPlanFactory(athlete=profile)

        assert send_due_checkin_reminders() == 0
        assert not _weight_checkin_notifications(profile.user).exists()

    def test_plan_without_entries_is_due(self):
        profile = AthleteProfileFactory()
        WeightPlanFactory(athlete=profile)

        assert send_due_checkin_reminders() == 1
        assert _weight_checkin_notifications(profile.user).count() == 1

    def test_task_wrapper_runs_service(self):
        profile = AthleteProfileFactory()
        WeightPlanFactory(athlete=profile)

        result = send_checkin_reminders.apply()

        assert result.successful()
        assert result.get() == 1
        assert _weight_checkin_notifications(profile.user).count() == 1

    def test_beat_schedule_registered(self, settings):
        from celery.schedules import crontab

        # La tâche périodique est bien planifiée (une passe quotidienne).
        entry = settings.CELERY_BEAT_SCHEDULE["bodyweight-checkin-reminders"]
        assert entry["task"] == "bodyweight.send_checkin_reminders"
        assert isinstance(entry["schedule"], crontab)

    def test_notification_type_length(self):
        # ``weight_checkin`` (14 caractères) tient dans ``Notification.type``
        # (max_length=16 depuis la feature 15).
        user = UserFactory()
        notification = Notification.objects.create(
            user=user,
            type=Notification.Type.WEIGHT_CHECKIN,
            title="Pesée à enregistrer",
        )
        assert notification.type == "weight_checkin"
        notification.full_clean()  # valide max_length
