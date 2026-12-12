"""Modèles de la feature 16 (app ``coach_ai`` : Coach IA génératif).

Cinq modèles, tous UUID + horodatés (conventions ``core.models``) :

- ``AiConversation`` : fil de discussion entre un utilisateur et le Coach pour
  un sportif donné (titre auto = première question tronquée). La conversation
  vit CÔTÉ SERVEUR (donnée de santé — interdite dans le navigateur, règle F15).
- ``AiMessage`` : un message (``user`` ou ``assistant``) d'une conversation.
  ``meta`` porte les données structurées (proposal_id, score, refusal…) ;
  ``sources`` liste les catégories de payload réellement injectées.
- ``AiJob`` : un travail asynchrone (Celery). États ``queued → running →
  succeeded|failed``. Un seul travail actif par utilisateur (409 ``busy``).
- ``AiProposal`` : une proposition applicable (plan ou review) produite par un
  travail. ``fingerprint`` = empreinte des cibles (péremètre si le plan a
  changé) ; ``undo_snapshot`` = état pré-application (review) ; expiration 14 j.
- ``AiConsent`` : consentement versionné à la divulgation des catégories de
  données envoyées au LLM (un enregistrement par utilisateur + version ; le
  plus récent fait foi).

Aucune clé LLM n'est stockée : la configuration vient de l'environnement
(``config.py``).
"""

from django.conf import settings
from django.db import models

from core.models import TimestampedModel, UUIDModel

#: Durée de vie d'une proposition en attente avant péremption (motif OpenGym).
PROPOSAL_TTL_DAYS = 14


class AiConversation(TimestampedModel, UUIDModel):
    """Fil de discussion Coach IA pour un sportif (propriétaire d'un compte)."""

    class Meta:
        verbose_name = "conversation Coach IA"
        verbose_name_plural = "conversations Coach IA"
        ordering = ("-updated_at",)
        indexes = [
            models.Index(fields=("user", "-updated_at"), name="coach_ai_conv_user_idx"),
        ]

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        verbose_name="auteur",
        on_delete=models.CASCADE,
        related_name="ai_conversations",
    )
    athlete = models.ForeignKey(
        "athletes.AthleteProfile",
        verbose_name="sportif",
        on_delete=models.CASCADE,
        related_name="ai_conversations",
    )
    title = models.CharField("titre", max_length=120, blank=True)

    def __str__(self) -> str:
        return f"Conversation {self.pk} ({self.user_id} / {self.athlete_id})"


class AiMessage(TimestampedModel, UUIDModel):
    """Message d'une conversation Coach IA."""

    class Role(models.TextChoices):
        USER = "user", "Utilisateur"
        ASSISTANT = "assistant", "Assistant"

    class Kind(models.TextChoices):
        ASK = "ask", "Question"
        DEBRIEF = "debrief", "Débrief"
        PLAN = "plan", "Programme"
        REVIEW = "review", "Revue"

    class Meta:
        verbose_name = "message Coach IA"
        verbose_name_plural = "messages Coach IA"
        ordering = ("created_at",)
        indexes = [
            models.Index(fields=("conversation", "created_at"), name="coach_ai_msg_conv_idx"),
        ]

    conversation = models.ForeignKey(
        AiConversation,
        verbose_name="conversation",
        on_delete=models.CASCADE,
        related_name="messages",
    )
    role = models.CharField("rôle", max_length=10, choices=Role.choices)
    kind = models.CharField("type", max_length=10, choices=Kind.choices, blank=True, default="")
    content = models.TextField("contenu", blank=True)
    job = models.ForeignKey(
        "coach_ai.AiJob",
        verbose_name="travail",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="messages",
    )
    meta = models.JSONField("métadonnées", default=dict, blank=True)
    sources = models.JSONField("sources de payload", default=list, blank=True)

    def __str__(self) -> str:
        return f"{self.role} ({self.conversation_id})"


class AiJob(TimestampedModel, UUIDModel):
    """Travail asynchrone du Coach IA (exécuté par Celery)."""

    class State(models.TextChoices):
        QUEUED = "queued", "En file"
        RUNNING = "running", "En cours"
        SUCCEEDED = "succeeded", "Réussi"
        FAILED = "failed", "Échoué"

    class Kind(models.TextChoices):
        ASK = "ask", "Question"
        DEBRIEF = "debrief", "Débrief"
        PLAN = "plan", "Programme"
        REVIEW = "review", "Revue"

    class Meta:
        verbose_name = "travail Coach IA"
        verbose_name_plural = "travaux Coach IA"
        ordering = ("-created_at",)
        indexes = [
            models.Index(fields=("user", "-created_at"), name="coach_ai_job_user_idx"),
            models.Index(fields=("state",), name="coach_ai_job_state_idx"),
        ]

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        verbose_name="demandeur",
        on_delete=models.CASCADE,
        related_name="ai_jobs",
    )
    athlete = models.ForeignKey(
        "athletes.AthleteProfile",
        verbose_name="sportif",
        on_delete=models.CASCADE,
        related_name="ai_jobs",
    )
    kind = models.CharField("type", max_length=10, choices=Kind.choices)
    state = models.CharField("état", max_length=10, choices=State.choices, default=State.QUEUED)
    conversation = models.ForeignKey(
        AiConversation,
        verbose_name="conversation",
        on_delete=models.CASCADE,
        related_name="jobs",
    )
    input = models.JSONField("entrée", default=dict, blank=True)
    result = models.JSONField("résultat", null=True, blank=True)
    error = models.JSONField("erreur", null=True, blank=True)
    started_at = models.DateTimeField("démarré le", null=True, blank=True)
    finished_at = models.DateTimeField("terminé le", null=True, blank=True)

    def __str__(self) -> str:
        return f"Job {self.kind} {self.state} ({self.pk})"


class AiProposal(TimestampedModel, UUIDModel):
    """Proposition applicable (plan ou revue de plan) produite par un travail."""

    class Kind(models.TextChoices):
        PLAN = "plan", "Programme"
        REVIEW = "review", "Revue"

    class Status(models.TextChoices):
        PENDING = "pending", "En attente"
        ACCEPTED = "accepted", "Appliquée"
        DISMISSED = "dismissed", "Rejetée"
        STALE = "stale", "Périmée"

    class Meta:
        verbose_name = "proposition Coach IA"
        verbose_name_plural = "propositions Coach IA"
        ordering = ("-created_at",)
        indexes = [
            models.Index(fields=("athlete", "status"), name="coach_ai_prop_athlete_idx"),
        ]

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        verbose_name="auteur",
        on_delete=models.CASCADE,
        related_name="ai_proposals",
    )
    athlete = models.ForeignKey(
        "athletes.AthleteProfile",
        verbose_name="sportif",
        on_delete=models.CASCADE,
        related_name="ai_proposals",
    )
    job = models.OneToOneField(
        AiJob,
        verbose_name="travail",
        on_delete=models.CASCADE,
        related_name="proposal",
    )
    kind = models.CharField("type", max_length=10, choices=Kind.choices)
    payload = models.JSONField("contenu", default=dict, blank=True)
    status = models.CharField("état", max_length=10, choices=Status.choices, default=Status.PENDING)
    fingerprint = models.CharField("empreinte", max_length=64, blank=True)
    undo_snapshot = models.JSONField("instantané d'annulation", null=True, blank=True)
    applied_workouts = models.JSONField("entraînements appliqués", default=list, blank=True)
    applied_at = models.DateTimeField("appliquée le", null=True, blank=True)
    undone_at = models.DateTimeField("annulée le", null=True, blank=True)
    expires_at = models.DateTimeField("expire le", null=True, blank=True)

    def __str__(self) -> str:
        return f"Proposal {self.kind} {self.status} ({self.pk})"


class AiConsent(TimestampedModel, UUIDModel):
    """Consentement versionné à la divulgation des données au LLM."""

    class Meta:
        verbose_name = "consentement Coach IA"
        verbose_name_plural = "consentements Coach IA"
        ordering = ("-created_at",)
        constraints = [
            models.UniqueConstraint(fields=("user", "version"), name="coach_ai_consent_unique"),
        ]

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        verbose_name="utilisateur",
        on_delete=models.CASCADE,
        related_name="ai_consents",
    )
    version = models.CharField("version", max_length=32)
    accepted_at = models.DateTimeField("accepté le", auto_now_add=True)

    def __str__(self) -> str:
        return f"Consentement {self.version} ({self.user_id})"
