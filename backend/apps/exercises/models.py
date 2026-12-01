"""Modèles de la feature 05 (app ``exercises``).

Taxonomie en deux niveaux (revue de roadmap « niveau muscle ») :
- ``MuscleGroup`` : groupe musculaire grossier (code machine, nom, région du
  corps) ;
- ``Muscle`` : muscle précis (biceps brachii, vastus lateralis…), rattaché à
  son groupe. Les features 05b (setups) et 06 (canaux de séance) référencent
  ``Muscle``, jamais ``MuscleGroup`` directement.

Bibliothèque d'exercices :
- ``Exercise`` : exercice global (bibliothèque partagée, ``is_global=True``,
  écriture réservée au staff) ou personnel (``is_global=False``, visible et
  éditable par son créateur uniquement) ;
- ``ExerciseMuscle`` : table intermédiaire portant le rôle du muscle dans
  l'exercice (``primary`` / ``secondary`` / ``stabilizer``).

Les catalogues (groupes, muscles) sont gérés en admin et seedés par une
migration de données idempotente ; les utilisateurs n'y ont accès qu'en
lecture seule via l'API.
"""

import uuid
from pathlib import Path

from django.conf import settings
from django.db import models

from core.models import TimestampedModel, UUIDModel


class MuscleGroup(TimestampedModel, UUIDModel):
    """Groupe musculaire grossier (ex. « bras », « cuisse »).

    ``code`` est l'identifiant machine stable (snake_case, unique) ; ``name``
    est le nom d'affichage. ``body_region`` est la région du corps au sens
    large (convention : snake_case, ex. ``upper_limb``, ``lower_limb``,
    ``trunk``).
    """

    code = models.CharField("code", max_length=50, unique=True)
    name = models.CharField("nom", max_length=100)
    body_region = models.CharField(
        "région du corps",
        max_length=50,
        help_text="Région au sens large (convention snake_case : upper_limb, lower_limb, trunk…).",
    )

    class Meta:
        verbose_name = "groupe musculaire"
        verbose_name_plural = "groupes musculaires"
        ordering = ("code",)

    def __str__(self) -> str:
        return self.name


class Muscle(TimestampedModel, UUIDModel):
    """Muscle précis référencé par les exercices (et, plus tard, setups/canaux).

    ``code`` est l'identifiant machine stable (snake_case, unique) ;
    ``latin_name`` est le nom anatomique latin (nullable). ``region`` précise
    la localisation du muscle au sein de son groupe (ex. face antérieure de la
    cuisse). ``side_relevant`` indique que le muscle existe en version
    gauche/droite (essentiel pour le placement des capteurs, feature 05b/06) ;
    un muscle médian (rectus abdominis) a ``side_relevant=False``.
    """

    code = models.CharField("code", max_length=50, unique=True)
    name = models.CharField("nom", max_length=100)
    # Nullable d'après la spec (feature 05) ; DJ001 recommande la chaîne vide
    # mais le NULL base est ici sémantiquement significatif (« nom latin inconnu »).
    latin_name = models.CharField(  # noqa: DJ001
        "nom latin", max_length=150, null=True, blank=True
    )
    muscle_group = models.ForeignKey(
        MuscleGroup,
        verbose_name="groupe musculaire",
        on_delete=models.PROTECT,
        related_name="muscles",
    )
    region = models.CharField(
        "région",
        max_length=100,
        blank=True,
        help_text="Localisation précise au sein du groupe (ex. face antérieure de la cuisse).",
    )
    side_relevant = models.BooleanField(
        "latéralisé",
        default=True,
        help_text="Le muscle a une version gauche/droite (False pour les muscles médians).",
    )

    class Meta:
        verbose_name = "muscle"
        verbose_name_plural = "muscles"
        ordering = ("muscle_group__code", "code")
        constraints = [
            models.UniqueConstraint(
                fields=("muscle_group", "name"), name="unique_muscle_name_per_group"
            )
        ]

    def __str__(self) -> str:
        return self.name


def _upload_path(instance, filename: str) -> str:
    """Nom de fichier aléatoire (aucune identité dans le chemin)."""
    return f"exercise-images/upload/{uuid.uuid4().hex}{Path(filename).suffix.lower() or '.jpg'}"


def _animation_upload_path(instance, filename: str) -> str:
    """Chemin d'une animation uploadée (boucle mp4/webm), nom aléatoire."""
    suffix = Path(filename).suffix.lower() or ".mp4"
    return f"exercise-media/clip/{uuid.uuid4().hex}{suffix}"


class ExerciseImageLibrary(TimestampedModel, UUIDModel):
    """Entrée de la bibliothèque de photos d'exercices (stockée backend).

    Bibliothèque partagée, gérée par le staff (admin) et seedée par une
    migration (cf. ``apps.exercises.migrations.0004_seed_exercise_image_library``).
    Chaque exercice peut choisir une photo de la bibliothèque ou uploader la
    sienne (``Exercise.image_upload``) — les deux sont jamais simultanées.

    ``slug`` est l'identifiant machine stable (URL-safe, unique) ; ``label`` est
    le texte affiché dans le picker ; ``file`` est le chemin relatif stocké dans
    ``MEDIA_ROOT`` (``exercise-images/library/…``) — jamais une URL absolue.
    """

    slug = models.SlugField("slug", max_length=100, unique=True)
    label = models.CharField("libellé", max_length=200)
    file = models.FileField("fichier", upload_to="exercise-images/library/")
    order = models.PositiveIntegerField("ordre", default=0)

    class Meta:
        verbose_name = "image de bibliothèque"
        verbose_name_plural = "images de la bibliothèque"
        ordering = ("order", "label")

    def __str__(self) -> str:
        return self.label


class Exercise(TimestampedModel, UUIDModel):
    """Exercice de la bibliothèque (globale ou personnelle).

    - ``is_global=True`` : exercice de la bibliothèque partagée, lisible par
      tout utilisateur authentifié, écriture réservée au staff (Django
      ``is_staff`` — administrateur plateforme, cf. ``accounts.User``) ;
    - ``is_global=False`` : exercice personnel, créé et visible/modifiable par
      son créateur (``created_by``) uniquement.

    ``default_parameters`` est un JSON documentant les paramètres par défaut
    de l'exercice (forme attendue par la plateforme ::

        {"target_reps": 10, "target_sets": 3, "tempo": "3-1-2"}

    ). Les muscles sollicités sont portés par ``ExerciseMuscle`` avec un rôle.
    """

    class MovementType(models.TextChoices):
        COMPOUND = "compound", "Polyarticulaire"
        ISOLATION = "isolation", "Monoarticulaire"
        ISOMETRIC = "isometric", "Isométrique"

    name = models.CharField("nom", max_length=200)
    description = models.TextField("description", blank=True)
    movement_type = models.CharField(
        "type de mouvement",
        max_length=16,
        choices=MovementType.choices,
        default=MovementType.COMPOUND,
    )
    default_parameters = models.JSONField(
        "paramètres par défaut",
        default=dict,
        help_text='JSON : reps cibles, séries, tempo… (ex. {"target_reps": 10}).',
    )
    is_global = models.BooleanField("global", default=False)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        verbose_name="créateur",
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name="exercises",
    )
    is_archived = models.BooleanField("archivé", default=False)
    # Photo optionnelle : soit une entrée de la bibliothèque d'images (choix
    # d'une photo partagée), soit un fichier uploadé (visible par ses droits).
    # Les deux jamais en même temps ; un exercice peut n'avoir aucune des deux.
    image_library = models.ForeignKey(
        "ExerciseImageLibrary",
        verbose_name="image de bibliothèque",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="exercises",
    )
    image_upload = models.FileField(
        "image",
        upload_to=_upload_path,
        null=True,
        blank=True,
    )
    # Animation optionnelle (boucle mp4/webm) : jouée en lecture continue dans
    # l'interface à la place de la photo statique. Le fichier est stocké backend
    # sous ``exercise-media/clip/`` (jamais embarqué dans le repo). Absente pour
    # la plupart des exercices — l'interface retombe alors sur la photo.
    animation_upload = models.FileField(
        "animation",
        upload_to=_animation_upload_path,
        null=True,
        blank=True,
    )
    # Données de détail issues du catalogue (feature F08) : pas d'image ni
    # d'animation ne les empêche. ``instructions`` est la liste ordonnée des
    # étapes (« comment faire ») ; ``equipment``/``body_part``/``category`` sont
    # des libellés de taxonomie libres (valeurs du catalogue source).
    instructions = models.JSONField(
        "étapes",
        default=list,
        blank=True,
        help_text="Liste ordonnée d'étapes de réalisation (chaînes de caractères).",
    )
    equipment = models.CharField("équipement", max_length=100, blank=True)
    body_part = models.CharField("zone du corps", max_length=50, blank=True)
    category = models.CharField("catégorie", max_length=30, blank=True)
    # Provenance de l'exercice importé (ex. ``exercisedb:0001``) : clé stable qui
    # rend l'import idempotent et traçable. NULL pour les exercices créés à la main
    # (sémantiquement significatif : « pas importé », pas juste « vide »).
    source_id = models.CharField(  # noqa: DJ001
        "identifiant source",
        max_length=40,
        null=True,
        blank=True,
        help_text="Identifiant stable du catalogue d'origine (ex. exercisedb:0001).",
    )
    muscles = models.ManyToManyField(
        Muscle,
        through="ExerciseMuscle",
        related_name="exercises",
    )

    class Meta:
        verbose_name = "exercice"
        verbose_name_plural = "exercices"
        ordering = ("name",)

    def __str__(self) -> str:
        return self.name


class ExerciseMuscle(TimestampedModel, UUIDModel):
    """Rôle d'un muscle dans un exercice (table intermédiaire).

    Un muscle ne peut jouer qu'UN rôle par exercice (contrainte d'unicité sur
    ``(exercise, muscle)``) : ``primary`` (cible principale), ``secondary``
    (aide la cible) ou ``stabilizer`` (maintient l'équilibre sans être ciblé).
    """

    class Role(models.TextChoices):
        PRIMARY = "primary", "Principal"
        SECONDARY = "secondary", "Secondaire"
        STABILIZER = "stabilizer", "Stabilisateur"

    exercise = models.ForeignKey(
        Exercise,
        verbose_name="exercice",
        on_delete=models.CASCADE,
        related_name="muscle_links",
    )
    muscle = models.ForeignKey(
        Muscle,
        verbose_name="muscle",
        on_delete=models.CASCADE,
        related_name="exercise_links",
    )
    role = models.CharField("rôle", max_length=12, choices=Role.choices, default=Role.PRIMARY)

    class Meta:
        verbose_name = "muscle d'un exercice"
        verbose_name_plural = "muscles des exercices"
        ordering = ("exercise__name", "role")
        constraints = [
            models.UniqueConstraint(
                fields=("exercise", "muscle"), name="unique_muscle_per_exercise"
            )
        ]

    def __str__(self) -> str:
        return f"{self.exercise} — {self.muscle} ({self.role})"
