"""Sérialiseurs de la feature 05 (app ``exercises``).

Règles d'exposition :
- les catalogues (``MuscleGroup``, ``Muscle``) sont strictement en lecture
  seule pour les utilisateurs (gestion en admin + seed, cf. modèles) ;
- l'identité du créateur n'est JAMAIS exposée sur un exercice (ni email ni
  pk) : la distinction global/personnel passe par ``is_global``, et un
  exercice personnel d'un tiers est de toute façon invisible (404, cf.
  ``apps.exercises.selectors``) ;
- ``is_global`` n'est jamais un champ d'entrée : il est déduit du statut
  « staff » de l'utilisateur à la création (staff → bibliothèque globale,
  sinon exercice personnel) puis gelé — un exercice ne change pas de nature
  via l'API (cf. docstring de ``apps.exercises.selectors.is_staff``) ;
- ``editable`` est calculé pour l'utilisateur courant : le client sait ainsi
  s'il peut PATCH/DELETE sans deviner ses droits.

Les muscles sont référencés par leur pk UUID ; la liste ``muscles`` d'une
création/mise à jour remplace intégralement les liens existants (rôle unique
par muscle, cf. contrainte ``unique_muscle_per_exercise``).
"""

from rest_framework import serializers

from apps.exercises.models import (
    Exercise,
    ExerciseImageLibrary,
    ExerciseMuscle,
    Muscle,
    MuscleGroup,
)


def _media_url(path) -> str | None:
    """URL relative servie sous ``/media/`` (même convention que les photos de setup)."""
    if not path:
        return None
    return f"/media/{str(path).lstrip('/')}"


class ExerciseMediaURLMixin:
    """``image_url`` / ``animation_url`` — partagé entre l'exercice complet et la
    référence compacte des lignes de plan.

    Les médias de la bibliothèque partagée sont déjà exposés à tout utilisateur
    authentifié par ``GET /exercises/`` ; les exposer aussi sur la référence
    compacte d'un plan permet à l'interface d'afficher les miniatures des
    lignes sans fuiter le RESTE du contenu d'un exercice personnel
    (description, muscles, paramètres) : seuls les médias sont ajoutés.
    """

    def get_image_url(self, obj) -> str | None:
        """URL servie sous ``/media/`` de la photo de l'exercice (upload ou bibliothèque)."""
        if obj.image_upload:
            return _media_url(obj.image_upload.name)
        if obj.image_library:
            return _media_url(obj.image_library.file.name)
        return None

    def get_animation_url(self, obj) -> str | None:
        """URL servie sous ``/media/`` de la boucle d'animation, ou ``None``.

        L'interface joue cette vidéo en lecture continue quand elle est présente,
        et retombe sur la photo (``image_url``) sinon.
        """
        if obj.animation_upload:
            return _media_url(obj.animation_upload.name)
        return None


class MuscleGroupSerializer(serializers.ModelSerializer):
    """Entrée du catalogue des groupes musculaires (lecture seule)."""

    class Meta:
        model = MuscleGroup
        fields = ("id", "code", "name", "body_region")
        read_only_fields = fields


class MuscleSerializer(serializers.ModelSerializer):
    """Entrée du catalogue des muscles (lecture seule), groupe imbriqué."""

    muscle_group = MuscleGroupSerializer(read_only=True)

    class Meta:
        model = Muscle
        fields = ("id", "code", "name", "latin_name", "muscle_group", "region", "side_relevant")
        read_only_fields = fields


class ExerciseMuscleSerializer(serializers.ModelSerializer):
    """Rôle d'un muscle dans un exercice (lecture, muscle imbriqué)."""

    muscle = MuscleSerializer(read_only=True)

    class Meta:
        model = ExerciseMuscle
        fields = ("id", "muscle", "role")
        read_only_fields = fields


class ExerciseSerializer(ExerciseMediaURLMixin, serializers.ModelSerializer):
    """Exercice ; ``editable`` est calculé pour l'utilisateur courant.

    ``muscles`` sourcit la table intermédiaire (``source="muscle_links"``) et
    non le M2M brut : chaque entrée porte le rôle du muscle et le muscle
    imbriqué complet, forme identique au composant OpenAPI ``ExerciseMuscle``
    (``{id, muscle, role}``).
    """

    muscles = ExerciseMuscleSerializer(source="muscle_links", many=True, read_only=True)
    # Déclaré explicitement (liste de chaînes) pour que le schéma OpenAPI émette
    # `type: array, items: { type: string }` au lieu d'un champ indiscret.
    instructions = serializers.ListField(child=serializers.CharField(), read_only=True)
    editable = serializers.SerializerMethodField()
    image_url = serializers.SerializerMethodField()
    image_library_slug = serializers.SerializerMethodField()
    animation_url = serializers.SerializerMethodField()

    class Meta:
        model = Exercise
        fields = (
            "id",
            "name",
            "description",
            "movement_type",
            "default_parameters",
            "is_global",
            "is_archived",
            "muscles",
            "image_url",
            "image_library_slug",
            "animation_url",
            "instructions",
            "equipment",
            "body_part",
            "category",
            "editable",
            "created_at",
            "updated_at",
        )
        read_only_fields = (
            "id",
            "is_global",
            "muscles",
            "image_url",
            "image_library_slug",
            "animation_url",
            "instructions",
            "equipment",
            "body_part",
            "category",
            "editable",
            "created_at",
            "updated_at",
        )

    def get_editable(self, obj) -> bool:
        from apps.exercises import selectors

        request = self.context.get("request")
        user = getattr(request, "user", None) if request is not None else None
        return selectors.can_write_exercise(user, obj)

    def get_image_library_slug(self, obj) -> str | None:
        """Slug de l'entrée de bibliothèque associée (pour le picker), ou ``None``."""
        if obj.image_library:
            return obj.image_library.slug
        return None


class ExerciseMuscleInputSerializer(serializers.Serializer):
    """Une entrée de la liste ``muscles`` d'une création/mise à jour."""

    muscle = serializers.PrimaryKeyRelatedField(queryset=Muscle.objects.all())
    role = serializers.ChoiceField(
        choices=ExerciseMuscle.Role.choices, default=ExerciseMuscle.Role.PRIMARY
    )


def _validate_muscle_entries(value: list) -> list:
    """Un même muscle ne peut jouer qu'UN rôle par exercice (unicité)."""
    seen: set = set()
    for entry in value:
        muscle_id = entry["muscle"].pk
        if muscle_id in seen:
            raise serializers.ValidationError(
                "Un même muscle ne peut apparaître qu'une fois (un seul rôle par muscle)."
            )
        seen.add(muscle_id)
    return value


class CreateExerciseSerializer(serializers.Serializer):
    """Création d'un exercice (``POST /api/v1/exercises/``).

    ``is_global`` n'est PAS un champ d'entrée : il est déduit du statut staff
    de l'utilisateur à la création (staff → bibliothèque globale, sinon
    personnel) puis gelé. Un utilisateur non staff ne peut donc créer que des
    exercices personnels ; le staff alimente la bibliothèque partagée.
    """

    name = serializers.CharField(max_length=200)
    description = serializers.CharField(required=False, allow_blank=True, default="")
    movement_type = serializers.ChoiceField(
        choices=Exercise.MovementType.choices, default=Exercise.MovementType.COMPOUND
    )
    default_parameters = serializers.JSONField(required=False, default=dict)
    muscles = ExerciseMuscleInputSerializer(many=True, required=False, default=list)

    def validate_muscles(self, value: list) -> list:
        return _validate_muscle_entries(value)


class UpdateExerciseSerializer(serializers.Serializer):
    """Mise à jour partielle (``PATCH /api/v1/exercises/{id}/``).

    Tous les champs sont optionnels ; la liste ``muscles``, quand elle est
    fournie, remplace intégralement les liens existants. ``is_global`` et
    l'identité du créateur ne sont pas modifiables via l'API.
    """

    name = serializers.CharField(max_length=200, required=False)
    description = serializers.CharField(required=False, allow_blank=True)
    movement_type = serializers.ChoiceField(choices=Exercise.MovementType.choices, required=False)
    default_parameters = serializers.JSONField(required=False)
    is_archived = serializers.BooleanField(required=False)
    muscles = ExerciseMuscleInputSerializer(many=True, required=False)

    def validate_muscles(self, value: list) -> list:
        return _validate_muscle_entries(value)


class ExerciseFacetsSerializer(serializers.Serializer):
    """Réponse de ``GET /api/v1/exercises/facets/`` (déclarée pour OpenAPI).

    Trois listes de libellés distincts non vides, triées alphabétiquement —
    zone corporelle, équipement, catégorie. Le client les utilise comme
    options des filtres du picker d'exercices (façon Library d'openGym).
    """

    body_parts = serializers.ListField(child=serializers.CharField())
    equipment = serializers.ListField(child=serializers.CharField())
    categories = serializers.ListField(child=serializers.CharField())


class ExerciseImageLibrarySerializer(serializers.ModelSerializer):
    """Entrée de la bibliothèque de photos (lecture seule) : ``url`` est l'URL servie sous ``/media/``."""

    url = serializers.SerializerMethodField()

    class Meta:
        model = ExerciseImageLibrary
        fields = ("id", "slug", "label", "order", "url")
        read_only_fields = fields

    def get_url(self, obj) -> str | None:
        return _media_url(obj.file.name if obj.file else None)


# Limites des photos d'exercices (contrat backend : JPEG/PNG/WebP, 5 Mo max).
IMAGE_ALLOWED_CONTENT_TYPES = ("image/jpeg", "image/png", "image/webp")
IMAGE_MAX_SIZE_BYTES = 5 * 1024 * 1024  # 5 Mo


class SetExerciseImageSerializer(serializers.Serializer):
    """Corps de ``POST /exercises/{id}/image/``.

    Deux formes acceptées, une seule à la fois :

    - ``{"library_slug": "squat-peak"}`` — choisir une photo de la bibliothèque ;
    - ``{"library_slug": null}`` — retirer la photo (upload jamais orphelin : le
      fichier est supprimé par le service) ;
    - ``photo=<fichier>`` en multipart — uploader une photo personnalisée.

    Aucun des deux champs présent : même effet que ``library_slug=null`` (retirer).
    """

    library_slug = serializers.SlugField(required=False, allow_null=True)
    photo = serializers.FileField(required=False, allow_null=True)

    def validate_photo(self, photo):
        if photo is None:
            return None
        content_type = getattr(photo, "content_type", "") or ""
        if content_type not in IMAGE_ALLOWED_CONTENT_TYPES:
            raise serializers.ValidationError(
                "Type de photo non supporté : attendu JPEG, PNG ou WebP."
            )
        size = getattr(photo, "size", None)
        if size is not None and size > IMAGE_MAX_SIZE_BYTES:
            raise serializers.ValidationError("Photo trop volumineuse (5 Mo maximum).")
        return photo

    def validate(self, data):
        slug = data.get("library_slug")
        photo = data.get("photo")
        if slug and photo:
            raise serializers.ValidationError(
                "Choisissez soit une photo de la bibliothèque, soit une upload — pas les deux."
            )
        return data
