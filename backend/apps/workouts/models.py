"""Modèles de la feature 05 (app ``workouts``).

- ``Workout`` : plan d'entraînement nommé, appartenant à un utilisateur
  (``owner``) et éventuellement rattaché au profil sportif d'un athlète
  (``athlete``, nullable — un plan personnel sans profil sportif reste
  possible, cas « propriétaire sans profil » identique à la feature 04).
- ``WorkoutExercise`` : ligne ordonnée du plan (``order`` 1..N, unique par
  plan) associant un exercice à sa prescription (séries, et de façon
  optionnelle reps OU durée, poids, repos — modèle openGym, cf. section
  « Ajouts » de ``docs/05-exercises-workouts.md``) et ses paramètres.

L'ordre est une donnée métier : la liste est remplacée de façon atomique via
``PUT /api/v1/workouts/{id}/exercises/`` (les lignes sont réindexées 1..N).
"""

from django.conf import settings
from django.db import models

from core.models import TimestampedModel, UUIDModel

#: Modes de circuit (openGym ``lib/circuit.js`` — « intervals »/Tabata non repris).
CIRCUIT_MODES = (
    ("circuit", "Circuit — tours par stations"),
    ("emom", "EMOM — une station par marque de temps"),
    ("amrap", "AMRAP — maximum jusqu'au temps imparti"),
)


class Workout(TimestampedModel, UUIDModel):
    """Plan d'entraînement.

    ``owner`` est l'utilisateur qui a créé le plan : seul lui (ou un lecteur
    autorisé via ``core.access``, cf. ``apps.workouts.selectors``) peut y
    accéder. ``athlete`` est le profil sportif concerné — nullable : un plan
    sans athlète n'est accessible que par son propriétaire (un coach ne peut
    pas « adopter » un plan orphelin, même avec un grant actif).

    ``athlete`` est en ``PROTECT`` : la suppression d'un profil sportif est
    refusée tant qu'il existe des plans qui y sont rattachés (les plans ont de
    la valeur métier ; on ne supprime jamais silencieusement un historique).
    """

    name = models.CharField("nom", max_length=200)
    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        verbose_name="propriétaire",
        on_delete=models.CASCADE,
        related_name="workouts",
    )
    athlete = models.ForeignKey(
        "athletes.AthleteProfile",
        verbose_name="sportif",
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="workouts",
    )
    notes = models.TextField("notes", blank=True)

    class Meta:
        verbose_name = "entraînement"
        verbose_name_plural = "entraînements"
        ordering = ("created_at",)

    def __str__(self) -> str:
        return self.name


class WorkoutExercise(TimestampedModel, UUIDModel):
    """Ligne d'un plan : un exercice ordonné avec ses cibles.

    ``order`` est 1-based et UNIQUE par plan (contrainte en base) — deux
    lignes ne peuvent pas partager la même position. La validation de
    l'ordre est portée par :
    - la contrainte ``unique_order_per_workout`` (filet de sécurité base) ;
    - le service ``workouts.services.replace_workout_exercises`` qui réindexe
      la liste 1..N et refuse les exercices en double dans la demande.

    ``exercise`` est en ``CASCADE`` : la suppression d'un exercice personnel
    retire les lignes des plans de son créateur (seul celui-ci pouvait y
    référencer un exercice personnel, cf. visibilité de la feature 05).

    Prescription optionnelle (modèle openGym recopié) : hormis ``target_sets``
    (requis), tous les champs de cible sont nullable — ``target_reps``
    (1–100) OU ``target_seconds`` (5–3600, mode « hold »/isométrique),
    ``target_weight`` (kg) et ``rest_seconds``. Le XOR reps/durée et les
    plages sont validés au SÉRIALISEUR (visibles OpenAPI), pas en base ;
    les deux cibles à ``NULL`` est autorisé (ligne « séries seules »).

    Prescription PAR série (« pyramid sets » openGym) : ``pyramid`` porte les
    cibles de reps d'une série à l'autre (entier 1–100 ou « max »), et
    ``pyramid_weight`` / ``pyramid_rest`` les poids/repos prévus par série.
    Une série sans valeur propre (cellule 0/vide ou index absent) retombe sur
    la valeur UNIFORME de la ligne (``target_weight`` / ``rest_seconds``) —
    jamais de valeur inventée (cf. ``pyramidWeightAt`` d'openGym). La
    validation (longueurs, XOR avec le mode temps, normalisation « tout à
    zéro = NULL ») vit au sérialiseur.

    Circuits (openGym ``sgCircuit``) : ``circuit`` (jeton de groupe) +
    ``circuit_mode`` et les champs de configuration propres à chaque mode
    (tours/repos pour « circuit », marque de temps/minutes pour « emom »,
    temps imparti pour « amrap »). Un circuit = des lignes CONSÉCUTIVES (≥ 2)
    au jeton partagé portant la même configuration — règles croisées validées
    au sérialiseur, comme l'ordre (réindexation) et les doublons.
    """

    workout = models.ForeignKey(
        Workout,
        verbose_name="entraînement",
        on_delete=models.CASCADE,
        related_name="exercises",
    )
    exercise = models.ForeignKey(
        "exercises.Exercise",
        verbose_name="exercice",
        on_delete=models.CASCADE,
        related_name="workout_lines",
    )
    order = models.PositiveIntegerField("ordre", help_text="Position 1-based dans le plan.")
    target_sets = models.PositiveIntegerField("séries cibles")
    target_reps = models.PositiveIntegerField(
        "reps cibles",
        null=True,
        blank=True,
        help_text="Répétitions par série (1–100, standard openGym) ; exclusif avec la durée cible.",
    )
    target_seconds = models.PositiveIntegerField(
        "durée cible (s)",
        null=True,
        blank=True,
        help_text="Mode temps (isométriques, standard openGym 5–3600 s) ; exclusif avec les reps cibles.",
    )
    target_weight = models.DecimalField(
        "poids cible (kg)",
        max_digits=6,
        decimal_places=2,
        null=True,
        blank=True,
        help_text="Poids en kg (0 = poids du corps). NULL = non prescrit.",
    )
    rest_seconds = models.PositiveIntegerField(
        "repos (s)",
        null=True,
        blank=True,
        help_text="Secondes entre les séries. NULL = défaut 90 s (standard openGym).",
    )
    pyramid = models.JSONField(
        "pyramide de reps",
        null=True,
        blank=True,
        help_text=(
            "Cibles de reps PAR série (openGym « pyramid sets ») : liste de 1 à 10 "
            "éléments, chaque élément = entier 1–100 ou la chaîne « max » (autant que "
            "possible). Présente = mode reps uniquement (target_seconds null) et "
            "target_sets égal à sa longueur. NULL = reps uniformes (target_reps)."
        ),
    )
    pyramid_weight = models.JSONField(
        "poids par série (kg)",
        null=True,
        blank=True,
        help_text=(
            "Poids prévus par série (kg) alignés sur les séries ; 0 = « pas de plan » "
            "→ repli sur target_weight. Liste vide ou tout à zéro normalisé NULL "
            "(convention openGym)."
        ),
    )
    pyramid_rest = models.JSONField(
        "repos par série (s)",
        null=True,
        blank=True,
        help_text=(
            "Repos prévus par série (secondes) alignés sur les séries ; 0 = « le repos "
            "de l'exercice » → repli sur rest_seconds. Liste vide ou tout à zéro "
            "normalisé NULL (convention openGym)."
        ),
    )
    # Circuits / EMOM / AMRAP (openGym ``sgCircuit``) : un circuit est un
    # GROUPE de lignes consécutives d'un plan qui s'enchaînent tour après
    # tour au lieu d'être jouées série par série. Pas d'entité séparée
    # (modèle openGym) : chaque membre du groupe porte le MÊME jeton
    # ``circuit`` et la MÊME configuration ; continuité, taille (≥ 2) et
    # cohérence du groupe sont validées au sérialiseur (règles croisées).
    # ``null=True`` volontaire sur les deux champs texte (DJ001 recommande la
    # chaîne vide) : « hors circuit » est une ABSENCE de prescription (NULL),
    # pas une valeur — même convention que les champs optionnels ci-dessus et
    # que ``Exercise.source_id`` / ``latin_name``.
    circuit = models.CharField(  # noqa: DJ001
        "circuit (jeton de groupe)",
        max_length=40,
        null=True,
        blank=True,
        help_text=(
            "Jeton partagé par les lignes consécutives d'un même circuit "
            "(openGym). NULL = ligne hors circuit. Un groupe compte au moins "
            "2 lignes et tous ses membres portent la même configuration."
        ),
    )
    circuit_mode = models.CharField(  # noqa: DJ001
        "mode du circuit",
        max_length=10,
        choices=CIRCUIT_MODES,
        null=True,
        blank=True,
        help_text=(
            "« circuit » (tours par stations), « emom » (une station par "
            "marque de temps) ou « amrap » (maximum jusqu'au temps imparti). "
            "NULL = hors circuit."
        ),
    )
    circuit_rounds = models.PositiveSmallIntegerField(
        "tours (circuit)",
        null=True,
        blank=True,
        help_text=(
            "Mode « circuit » : nombre de tours complets par les stations "
            "(1–50, openGym LIMITS.rounds). NULL = hors mode."
        ),
    )
    circuit_gap = models.PositiveIntegerField(
        "repos entre stations (s)",
        null=True,
        blank=True,
        help_text=(
            "Mode « circuit » : secondes de repos ENTRE deux stations ; 0 (ou "
            "NULL) = enchaînement sans pause. Plage 0–300 (openGym LIMITS.gap)."
        ),
    )
    circuit_rest = models.PositiveIntegerField(
        "repos entre tours (s)",
        null=True,
        blank=True,
        help_text=(
            "Mode « circuit » : secondes de repos entre deux tours "
            "(0–600 ; NULL = 0, comme le ``sgRest`` d'openGym)."
        ),
    )
    circuit_every = models.PositiveIntegerField(
        "marque de temps (s, EMOM)",
        null=True,
        blank=True,
        help_text=(
            "Mode « emom » : secondes séparant le départ de chaque station "
            "(10–600, openGym LIMITS.every)."
        ),
    )
    circuit_count = models.PositiveSmallIntegerField(
        "minutes (EMOM)",
        null=True,
        blank=True,
        help_text="Mode « emom » : durée totale en minutes (1–99, openGym LIMITS.count).",
    )
    circuit_cap = models.PositiveIntegerField(
        "temps imparti (s, AMRAP)",
        null=True,
        blank=True,
        help_text=(
            "Mode « amrap » : secondes maximales de la séance (60–3600, openGym LIMITS.cap)."
        ),
    )
    parameters = models.JSONField(
        "paramètres",
        default=dict,
        help_text='JSON : tempo, repos, notes par exercice… (ex. {"tempo": "3-1-2"}).',
    )

    class Meta:
        verbose_name = "exercice d'un entraînement"
        verbose_name_plural = "exercices des entraînements"
        ordering = ("workout_id", "order")
        constraints = [
            models.UniqueConstraint(fields=("workout", "order"), name="unique_order_per_workout")
        ]

    def __str__(self) -> str:
        return f"{self.workout} #{self.order} : {self.exercise}"
