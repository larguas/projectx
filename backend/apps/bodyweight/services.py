"""Services de la feature 15 : suivi du poids de corps.

Toute la logique métier vit ici (vues fines) :

- CRUD des pesées (``create_entry`` / ``update_entry`` / ``delete_entry``) —
  une pesée par jour (409 ``entry_exists``), jamais de date future ; chaque
  mutation resynchronise ``AthleteProfile.weight_kg`` (scalar hérité de la
  feature 03) depuis la pesée la plus récente ;
- synchronisation inverse (``record_profile_weight``) : une saisie du champ
  poids du profil devient la pesée du jour (créée ou mise à jour) — les deux
  sens laissent le profil à jour, sans double saisie ;
- plan de suivi (``get_plan`` / ``update_plan``) : objectif + fréquence +
  rappels, un plan par profil (défauts : hebdomadaire, rappels activés) ;
- lecture : ``check_in_status`` (une pesée est-elle « due » selon la
  fréquence ?) et ``progress_summary`` (poids courant, écart et direction
  par rapport à l'objectif, tendance hebdomadaire par régression linéaire,
  série de points pour le graphique) ;
- rappels périodiques (``send_due_checkin_reminders``, appelé par la tâche
  Celery ``bodyweight.send_checkin_reminders`` — beat quotidien) : une
  notification ``weight_checkin`` par sportif dont la pesée est due, bornée
  par ``last_reminder_at`` (jamais deux rappels en dessous de l'intervalle).

Les erreurs métier passent par ``BodyWeightServiceError`` (code stable +
message) ; les vues les mapent vers le format d'erreur unique.
"""

from __future__ import annotations

from datetime import timedelta

import structlog
from django.utils import timezone

from apps.bodyweight.models import WEIGHT_MAX_KG, WEIGHT_MIN_KG, WeightEntry, WeightPlan

logger = structlog.get_logger(__name__)


class BodyWeightServiceError(Exception):
    """Erreur métier du suivi pondéral (code stable + message)."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


# ---------------------------------------------------------------------------
# Plan de suivi


def get_plan(profile) -> WeightPlan:
    """Plan de suivi du profil (créé avec les défauts au premier accès)."""
    plan, _created = WeightPlan.objects.get_or_create(athlete=profile)
    return plan


def update_plan(profile, data: dict):
    """Met à jour (ou crée) le plan de suivi de ``profile``.

    ``data`` : champs validés par ``WeightPlanInputSerializer``
    (``target_weight_kg``, ``frequency``, ``custom_interval_days``,
    ``reminders_enabled``). Changer de fréquence réinitialise l'intervalle
    personnalisé (mis à ``None`` par le sérialiseur pour les fréquences
    prédéfinies).
    """
    plan = get_plan(profile)
    for field in ("target_weight_kg", "frequency", "custom_interval_days", "reminders_enabled"):
        if field in data:
            setattr(plan, field, data[field])
    plan.save()
    return plan


# ---------------------------------------------------------------------------
# Pesées


def _check_not_future(measured_on) -> None:
    if measured_on > timezone.localdate():
        raise BodyWeightServiceError(
            "validation_error",
            "La date de pesée ne peut pas être dans le futur.",
        )


def _sync_profile_weight(profile) -> None:
    """Recopie la dernière pesée dans ``AthleteProfile.weight_kg`` (int).

    Sans pesée, la valeur existante du profil est CONSERVÉE (saisie manuelle
    historique éventuelle) — on n'efface jamais une donnée par omission.
    """
    latest = (
        WeightEntry.objects.filter(athlete=profile)
        .only("weight_kg")
        .order_by("-measured_on")
        .first()
    )
    if latest is None:
        return
    profile.weight_kg = int(latest.weight_kg.to_integral_value(rounding="ROUND_HALF_UP"))
    profile.save(update_fields=["weight_kg", "updated_at"])


def record_profile_weight(profile, *, previous_weight_kg) -> None:
    """Propage une saisie du champ poids du PROFIL vers les pesées.

    Le champ « poids » du profil sportif (feature 03) et le suivi pondéral
    (feature 15) portent la même donnée : une saisie du profil devient la
    pesée du jour — première saisie : création (la section « Poids » se
    remplit sans double saisie) ; saisie modifiée : mise à jour de la pesée
    du jour si elle existe, sinon création.

    Aucune pesée n'est créée si :

    - la valeur est identique à celle déjà portée par le profil — une
      sauvegarde de formulaire sans changement de poids n'est pas une
      nouvelle pesée (le formulaire envoie toujours le jeu complet) ;
    - la valeur est vide (le profil peut rester sans poids) ;
    - la valeur est hors bornes physiologiquement plausibles (20–400 kg :
      la pesée ne peut pas la porter — le profil la conserve, comme une
      saisie manuelle historique).

    La synchronisation inverse (pesée → profil) est faite par
    ``_sync_profile_weight`` à chaque mutation de pesée ; les deux sens
    laissent donc le profil à jour sans double saisie.
    """
    weight = profile.weight_kg
    if weight is None or weight == previous_weight_kg:
        return
    if not WEIGHT_MIN_KG <= weight <= WEIGHT_MAX_KG:
        return
    today = timezone.localdate()
    entry = WeightEntry.objects.filter(athlete=profile, measured_on=today).first()
    if entry is None:
        WeightEntry.objects.create(athlete=profile, measured_on=today, weight_kg=weight)
    elif entry.weight_kg != weight:
        entry.weight_kg = weight
        entry.save(update_fields=["weight_kg", "updated_at"])


def create_entry(profile, *, measured_on=None, weight_kg, notes: str = ""):
    """Enregistre une pesée ; resynchronise le poids du profil."""
    measured_on = measured_on or timezone.localdate()
    _check_not_future(measured_on)
    if WeightEntry.objects.filter(athlete=profile, measured_on=measured_on).exists():
        raise BodyWeightServiceError(
            "entry_exists",
            "Une pesée existe déjà pour cette date — modifiez-la depuis l'historique.",
        )
    entry = WeightEntry.objects.create(
        athlete=profile, measured_on=measured_on, weight_kg=weight_kg, notes=notes
    )
    _sync_profile_weight(profile)
    return entry


def update_entry(entry, *, measured_on=None, weight_kg=None, notes=None):
    """Met à jour une pesée (champs optionnels) ; resynchronise le profil."""
    if measured_on is not None:
        _check_not_future(measured_on)
        clash = (
            WeightEntry.objects.filter(athlete=entry.athlete, measured_on=measured_on)
            .exclude(pk=entry.pk)
            .exists()
        )
        if clash:
            raise BodyWeightServiceError(
                "entry_exists",
                "Une pesée existe déjà pour cette date — modifiez-la depuis l'historique.",
            )
        entry.measured_on = measured_on
    if weight_kg is not None:
        entry.weight_kg = weight_kg
    if notes is not None:
        entry.notes = notes
    entry.save()
    _sync_profile_weight(entry.athlete)
    return entry


def delete_entry(entry) -> None:
    """Supprime une pesée ; resynchronise le profil depuis la restante."""
    athlete = entry.athlete
    entry.delete()
    _sync_profile_weight(athlete)


# ---------------------------------------------------------------------------
# Check-in (invité à peser) et progression


def check_in_status(profile, *, plan=None, today=None) -> dict:
    """État du « check-in » pondéral : la prochaine pesée est-elle due ?

    Règle : la pesée est due à partir de ``dernière_pesée + intervalle``
    (intervalle = fréquence du plan). Sans aucune pesée, le premier
    enregistrement est immédiatement dû (``next_due_on`` = aujourd'hui,
    ``days_overdue`` = 0 — pas de pénalité pour un nouveau suivi).
    """
    today = today or timezone.localdate()
    plan = plan if plan is not None else get_plan(profile)
    interval = plan.interval_days
    last = (
        WeightEntry.objects.filter(athlete=profile)
        .only("measured_on")
        .order_by("-measured_on")
        .first()
    )
    if last is None:
        return {
            "due": True,
            "next_due_on": today,
            "days_overdue": 0,
            "interval_days": interval,
            "reminders_enabled": plan.reminders_enabled,
        }
    next_due_on = last.measured_on + timedelta(days=interval)
    due = today >= next_due_on
    return {
        "due": due,
        "next_due_on": next_due_on,
        "days_overdue": (today - next_due_on).days if due else 0,
        "interval_days": interval,
        "reminders_enabled": plan.reminders_enabled,
    }


def _trend_per_week(entries: list) -> tuple[float | None, float | None]:
    """Tendance hebdomadaire (kg/semaine et %/semaine) par régression linéaire.

    ``None`` s'il faut au moins deux pesées (sinon pas de pente). Le % est
    rapporté à la masse moyenne de la série (≈ lecture openGym :
    « -0.33 kg a week (-0.41 %) »).
    """
    if len(entries) < 2:
        return None, None
    origin = entries[0].measured_on
    xs = [(entry.measured_on - origin).days for entry in entries]
    ys = [float(entry.weight_kg) for entry in entries]
    count = len(xs)
    sum_x = sum(xs)
    sum_y = sum(ys)
    sum_xx = sum(x * x for x in xs)
    sum_xy = sum(x * y for x, y in zip(xs, ys, strict=True))
    denominator = count * sum_xx - sum_x * sum_x
    if denominator == 0:  # toutes sur le même jour — impossible (unicité), garde-fou
        return None, None
    slope_per_day = (count * sum_xy - sum_x * sum_y) / denominator
    mean_y = sum_y / count
    kg_per_week = round(slope_per_day * 7, 2)
    pct_per_week = round(slope_per_day * 7 / mean_y * 100, 2) if mean_y else None
    return kg_per_week, pct_per_week


def progress_summary(profile, *, plan=None, today=None) -> dict:
    """Synthèse de progression : poids courant, objectif, tendance, check-in.

    - ``distance_to_goal_kg`` = poids courant − objectif (positif : il faut
      PERDRE ; négatif : il faut PRENDRE) ; ``direction`` : ``lose`` /
      ``gain`` / ``maintain`` (écart nul) / ``None`` (objectif ou poids
      courant manquant) ;
    - ``trend_kg_per_week`` / ``trend_percent_per_week`` : régression linéaire
      sur toute la série (``None`` si moins de deux pesées) ;
    - ``points`` : série complète (date + poids) pour le graphique, du plus
      ancien au plus récent ;
    - ``check_in`` : voir ``check_in_status``.
    """
    plan = plan if plan is not None else get_plan(profile)
    entries = list(
        WeightEntry.objects.filter(athlete=profile).order_by("measured_on", "created_at")
    )
    current = entries[-1].weight_kg if entries else None
    target = plan.target_weight_kg
    distance = (current - target) if (current is not None and target is not None) else None
    if distance is None:
        direction = None
    elif distance == 0:
        direction = "maintain"
    elif distance > 0:
        direction = "lose"
    else:
        direction = "gain"
    kg_per_week, pct_per_week = _trend_per_week(entries)
    return {
        "current_weight_kg": current,
        "target_weight_kg": target,
        "distance_to_goal_kg": distance,
        "direction": direction,
        "trend_kg_per_week": kg_per_week,
        "trend_percent_per_week": pct_per_week,
        "entry_count": len(entries),
        "first_logged_on": entries[0].measured_on if entries else None,
        "last_logged_on": entries[-1].measured_on if entries else None,
        "points": [{"date": entry.measured_on, "weight_kg": entry.weight_kg} for entry in entries],
        "check_in": check_in_status(profile, plan=plan, today=today),
    }


# ---------------------------------------------------------------------------
# Rappels périodiques (tâche Celery — beat quotidien)


def send_due_checkin_reminders(*, now=None) -> int:
    """Notifie les sportifs dont la pesée est due ; retourne le nombre envoyé.

    Idempotence : jamais deux rappels en dessous de l'intervalle du plan
    (``last_reminder_at``). Les comptes désactivés et les rappels désactivés
    sont exclus. Les notifications sont créées via le service best-effort de
    la feature 10 (émission WS incluse).
    """
    from apps.notifications.models import Notification
    from apps.notifications.services import create_notification

    now = now or timezone.now()
    today = now.date()
    sent = 0
    plans = WeightPlan.objects.filter(reminders_enabled=True).select_related(
        "athlete", "athlete__user"
    )
    for plan in plans.iterator():
        user = plan.athlete.user
        if not user.is_active:
            continue
        status = check_in_status(plan.athlete, plan=plan, today=today)
        if not status["due"]:
            continue
        interval = timedelta(days=plan.interval_days)
        if plan.last_reminder_at is not None and now - plan.last_reminder_at < interval:
            continue
        days = plan.interval_days
        message = (
            "Selon votre fréquence de pesée "
            f"({days} jour{'' if days == 1 else 's'}), une pesée est attendue. "
            "Enregistrez-la pour maintenir le suivi de votre progression."
        )
        if plan.target_weight_kg is not None:
            message += f" Objectif : {plan.target_weight_kg} kg."
        created = create_notification(
            user,
            type=Notification.Type.WEIGHT_CHECKIN,
            title="Pesée à enregistrer",
            message=message,
            object_type=Notification.ObjectType.BODYWEIGHT,
            object_id=plan.athlete_id,
        )
        if created is None:
            continue  # best-effort : échec de création loggé par le service
        plan.last_reminder_at = now
        plan.save(update_fields=["last_reminder_at", "updated_at"])
        sent += 1
    logger.info("bodyweight.reminders_sent", count=sent)
    return sent
