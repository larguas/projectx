"""Sérialiseurs de la feature 05 (app ``workouts``).

Règles d'exposition :
- l'identité du propriétaire n'est JAMAIS exposée sur un plan (ni email ni
  pk) : un coach qui lit les plans d'un sportif via un grant actif ne reçoit
  que le nom, les notes et les lignes du plan ;
- ``athlete`` est une référence compacte (``id`` + ``sport``) : pas d'email,
  même pour le propriétaire (convention « données privées par défaut ») ;
- les exercices des lignes de plan sont des références compactes (``id``,
  ``name``, ``movement_type``) : la lecture d'un plan ne révèle jamais le
  contenu complet d'un exercice (description, paramètres par défaut, muscles)
  — en particulier pas celui d'un exercice personnel référencé par son auteur ;
- ``editable`` est calculé pour l'utilisateur courant (propriétaire, ou grant
  ``sessions:write`` actif sur le sportif rattaché) : le client sait s'il peut
  PATCH/DELETE/remplacer les exercices sans deviner ses droits.

Écriture :
- ``CreateWorkoutSerializer`` / ``UpdateWorkoutSerializer`` portent les champs
  du plan (``name``, ``athlete``, ``notes``) ; l'attachement à un sportif est
  contrôlé en service par ``core.access`` (scope ``sessions:write`` — un plan
  rattaché à un sportif est une donnée d'entraînement de ce sportif) ;
- ``WorkoutExerciseInputSerializer`` porte une ligne du remplacement ordonné
  (``PUT /api/v1/workouts/{id}/exercises/``) : un même exercice ne peut pas
  apparaître deux fois dans la liste. La prescription reproduit le modèle
  openGym : ``target_sets`` requis (1–10), puis ``target_reps`` (1–100) OU
  ``target_seconds`` (5–3600, mode temps) — XOR validé ici —, ``target_weight``
  (kg) et ``rest_seconds`` optionnels nullable (``null`` = non prescrit) ;
  les plages vivent au sérialiseur pour rester visibles dans OpenAPI. Les
  « pyramid sets » (``pyramid``, ``pyramid_weight``, ``pyramid_rest``)
  prescription PAR série y sont validés avec leurs règles d'interaction
  (mode reps, longueurs, « tout à zéro = NULL »). Les « circuits » openGym
  (``circuit`` + ``circuit_mode`` et champs de configuration) sont validés
  par ligne (jeton ET mode, champs exigés/interdits du mode) puis en groupe
  (``ReplaceWorkoutExercisesSerializer`` : lignes consécutives, ≥ 2,
  configuration identique).
"""

import decimal

from drf_spectacular.utils import extend_schema_field
from rest_framework import serializers

from apps.athletes.models import AthleteProfile
from apps.exercises.models import Exercise
from apps.exercises.serializers import ExerciseMediaURLMixin
from apps.workouts.models import CIRCUIT_MODES, Workout, WorkoutExercise

#: Valeur ouverte d'une cible de pyramide (« autant que possible », ``PYRAMID_MAX`` d'openGym).
PYRAMID_MAX = "max"

#: Champs de configuration d'un circuit (tous les modes confondus).
CIRCUIT_CONFIG_FIELDS = (
    "circuit_rounds",
    "circuit_gap",
    "circuit_rest",
    "circuit_every",
    "circuit_count",
    "circuit_cap",
)

#: Mode → (champs EXIGÉS, champs INTERDITS). Les plages vivent sur les champs
#: eux-mêmes (visibles OpenAPI) ; ``circuit_gap`` / ``circuit_rest`` sont
#: optionnels en mode « circuit » (NULL = 0 : enchaînement / pas de repos
#: entre tours, défauts d'openGym ``clampInt``).
CIRCUIT_MODE_FIELDS = {
    "circuit": (
        ("circuit_rounds",),
        ("circuit_every", "circuit_count", "circuit_cap"),
    ),
    "emom": (
        ("circuit_every", "circuit_count"),
        ("circuit_rounds", "circuit_gap", "circuit_rest", "circuit_cap"),
    ),
    "amrap": (
        ("circuit_cap",),
        ("circuit_rounds", "circuit_gap", "circuit_rest", "circuit_every", "circuit_count"),
    ),
}


class AthleteReferenceSerializer(serializers.ModelSerializer):
    """Référence compacte d'un profil sportif (``id`` + ``sport``)."""

    class Meta:
        model = AthleteProfile
        fields = ("id", "sport")
        read_only_fields = fields


@extend_schema_field(
    {
        "type": "array",
        "items": {
            "anyOf": [
                {"type": "integer", "minimum": 1, "maximum": 100},
                {"type": "string", "enum": [PYRAMID_MAX]},
            ]
        },
    }
)
class PyramidRepsListField(serializers.ListField):
    """Cibles de reps PAR série (openGym « pyramid sets »).

    Chaque élément est un entier 1–100 OU la chaîne ``"max"`` (« autant que
    possible »). Le schéma OpenAPI (``anyOf`` entier | « max ») est porté par
    ``@extend_schema_field`` sur la classe ; la validation (liste non vide de
    1 à 10 éléments, éléments dans la plage) vit dans ``to_internal_value``
    avec des messages français, comme le reste du contrat.
    """

    def to_internal_value(self, data):
        if not isinstance(data, list):
            raise serializers.ValidationError("« pyramid » doit être une liste de cibles.")
        if not 1 <= len(data) <= 10:
            raise serializers.ValidationError(
                "« pyramid » doit compter entre 1 et 10 cibles (une par série)."
            )
        values = []
        for item in data:
            # ``bool`` est un ``int`` en Python : « true » n'est pas une cible valide.
            if isinstance(item, bool):
                raise serializers.ValidationError(
                    "Chaque cible de « pyramid » est un entier 1–100 ou la chaîne « max »."
                )
            if item == PYRAMID_MAX:
                values.append(PYRAMID_MAX)
            elif isinstance(item, int) and 1 <= item <= 100:
                values.append(item)
            else:
                raise serializers.ValidationError(
                    "Chaque cible de « pyramid » est un entier 1–100 ou la chaîne « max »."
                )
        return values

    def to_representation(self, data):
        # Les valeurs sont stockées telles quelles (entier ou « max ») : on les
        # relit sans conversion (le ``child`` par défaut d'un ListField
        # transformerait les entiers en chaînes).
        return list(data)


class ExerciseReferenceSerializer(ExerciseMediaURLMixin, serializers.ModelSerializer):
    """Référence compacte d'un exercice dans une ligne de plan.

    ``id``, ``name``, ``movement_type`` et les MEDIA (``image_url``,
    ``animation_url`` — mixin partagé avec ``ExerciseSerializer``) : le reste
    du contenu (description, muscles, paramètres par défaut) ne fuit pas via un
    plan — un exercice personnel référencé par son auteur y compris. Les
    médias de la bibliothèque partagée sont déjà publics pour tout utilisateur
    authentifié (``GET /exercises/``) ; les ajouter ici sert uniquement les
    miniatures des lignes de plan (cf. ``ExerciseMediaURLMixin``).
    """

    image_url = serializers.SerializerMethodField()
    animation_url = serializers.SerializerMethodField()

    class Meta:
        model = Exercise
        fields = ("id", "name", "movement_type", "image_url", "animation_url")
        read_only_fields = fields


class WorkoutExerciseSerializer(serializers.ModelSerializer):
    """Ligne d'un plan (lecture) : exercice en référence compacte.

    Prescription openGym : ``target_reps``, ``target_seconds``,
    ``target_weight`` et ``rest_seconds`` sont nullable (une ligne sans
    saisie renvoie ``null`` — le défaut d'affichage, ex. repos 90 s, est
    porté par l'interface). Les 8 champs de circuit (``circuit``,
    ``circuit_mode`` et les configurations par mode) suivent la même
    convention : toujours présents, ``null`` = hors circuit / hors mode.

    ``target_weight`` est déclaré explicitement avec ``coerce_to_string=False``
    : le ``DecimalField`` DRF par défaut (``COERCE_DECIMAL_TO_STRING``) émet
    ``""`` pour un NULL et une chaîne pour une valeur — le contrat API exige
    un NOMBRE JSON (ou ``null``), conforme au ``DecimalField`` du modèle.
    ``allow_null=True`` est requis malgré ``read_only`` : un champ déclaré
    explicitement ne hérite pas du ``null=True`` du modèle, et le schéma
    émettrait ``number`` (non nullable) alors que l'exécution renvoie bien
    ``null`` — le client frontend généré ne pourrait pas typer ce cas.
    """

    exercise = ExerciseReferenceSerializer(read_only=True)
    target_weight = serializers.DecimalField(
        max_digits=6,
        decimal_places=2,
        # Plages alignées sur l'entrée (``WorkoutExerciseInputSerializer``) :
        # sans validateurs explicites, drf-spectacular déduit des chiffres
        # significatifs un intervalle exclusif (-10000, 10000) incohérent avec
        # l'écriture [0, 9999.99]. Champ en lecture seule : les validateurs ne
        # s'exécutent jamais, ils documentent le schéma.
        min_value=0,
        max_value=decimal.Decimal("9999.99"),
        coerce_to_string=False,
        allow_null=True,
        read_only=True,
    )
    # « pyramid sets » openGym : les 3 champs sont toujours présents en lecture
    # (valeur ``null`` = non prescrit). ``pyramid`` réutilise le champ custom
    # (schéma ``anyOf`` entier | « max ») ; poids/repos sont des listes
    # typées (``number[]`` / ``integer[]``) — les valeurs stockées en JSON
    # passent par les ``child`` pour un schéma fidèle. ``allow_null=True`` est
    # requis malgré ``read_only`` : un champ déclaré explicitement n'hérite pas
    # du ``null=True`` du modèle et le schéma émettrait un tableau non
    # nullable alors que l'exécution renvoie bien ``null`` (même piège que
    # ``target_weight`` ci-dessus).
    pyramid = PyramidRepsListField(read_only=True, allow_null=True)
    pyramid_weight = serializers.ListField(
        child=serializers.DecimalField(
            max_digits=6,
            decimal_places=2,
            min_value=0,
            max_value=decimal.Decimal("9999.99"),
            coerce_to_string=False,
        ),
        allow_null=True,
        read_only=True,
    )
    pyramid_rest = serializers.ListField(
        child=serializers.IntegerField(min_value=0, max_value=3600),
        allow_null=True,
        read_only=True,
    )

    class Meta:
        model = WorkoutExercise
        fields = (
            "id",
            "exercise",
            "order",
            "target_sets",
            "target_reps",
            "target_seconds",
            "target_weight",
            "rest_seconds",
            "pyramid",
            "pyramid_weight",
            "pyramid_rest",
            "circuit",
            "circuit_mode",
            "circuit_rounds",
            "circuit_gap",
            "circuit_rest",
            "circuit_every",
            "circuit_count",
            "circuit_cap",
            "parameters",
        )
        read_only_fields = fields


class WorkoutSerializer(serializers.ModelSerializer):
    """Plan d'entraînement (lecture) ; ``editable`` est calculé pour le courant.

    ``athlete`` est nullable côté modèle (un plan sans sportif n'est accessible
    qu'à son propriétaire) : ``allow_null=True`` rend le champ ``nullable`` dans
    le schéma OpenAPI — sinon la valeur ``null`` renvoyée à l'exécution casse le
    client frontend généré.
    """

    athlete = AthleteReferenceSerializer(read_only=True, allow_null=True)
    exercises = WorkoutExerciseSerializer(many=True, read_only=True)
    editable = serializers.SerializerMethodField()

    class Meta:
        model = Workout
        fields = (
            "id",
            "name",
            "athlete",
            "notes",
            "exercises",
            "editable",
            "created_at",
            "updated_at",
        )
        read_only_fields = (
            "id",
            "athlete",
            "exercises",
            "editable",
            "created_at",
            "updated_at",
        )

    def get_editable(self, obj) -> bool:
        from apps.workouts import selectors

        request = self.context.get("request")
        user = getattr(request, "user", None) if request is not None else None
        return selectors.can_write_workout(user, obj)


class CreateWorkoutSerializer(serializers.Serializer):
    """Création d'un plan (``POST /api/v1/workouts/``).

    ``athlete`` est optionnel : un plan sans sportif reste accessible à son
    propriétaire uniquement. Quand il est fourni, l'attachement est contrôlé
    en service par ``core.access`` avec le scope ``sessions:write`` (un plan
    rattaché à un sportif est une donnée d'entraînement de ce sportif — on ne
    peut pas « injecter » un plan dans la vue d'un coach tiers).
    """

    name = serializers.CharField(max_length=200)
    athlete = serializers.PrimaryKeyRelatedField(
        queryset=AthleteProfile.objects.all(), required=False, allow_null=True, default=None
    )
    notes = serializers.CharField(required=False, allow_blank=True, default="")


class UpdateWorkoutSerializer(serializers.Serializer):
    """Mise à jour partielle (``PATCH /api/v1/workouts/{id}/``).

    Tous les champs sont optionnels. ``athlete`` peut être remis à ``null``
    pour détacher un plan de son sportif (le plan redevient alors accessible
    au propriétaire uniquement) ; le changement d'attachement est contrôlé en
    service par ``core.access`` (scope ``sessions:write`` sur le nouveau
    sportif). Les exercices du plan ne se modifient PAS ici : seul
    ``PUT /api/v1/workouts/{id}/exercises/`` remplace la liste ordonnée.
    """

    name = serializers.CharField(max_length=200, required=False)
    athlete = serializers.PrimaryKeyRelatedField(
        queryset=AthleteProfile.objects.all(), required=False, allow_null=True
    )
    notes = serializers.CharField(required=False, allow_blank=True)


class WorkoutExerciseInputSerializer(serializers.Serializer):
    """Une entrée de la liste ordonnée du remplacement d'exercices.

    ``exercise`` est une pk UUID ; la visibilité de l'exercice pour le
    demandeur (global ou personnel du demandeur) est contrôlée en service —
    référencer un exercice invisible serait une fuite de son existence via
    les lignes du plan.

    Prescription openGym (plages portées ici, pas en modèle — elles doivent
    être visibles dans le schéma OpenAPI) : ``target_sets`` 1–10 (requis ;
    1–50 dans un circuit, aligné sur ``circuit_rounds`` — une série par tour) ;
    ``target_reps`` 1–100 OU ``target_seconds`` 5–3600 (mode temps, XOR
    validé ci-dessous) ; ``target_weight`` 0–9999.99 kg (0 = poids du corps) ;
    ``rest_seconds`` 0–3600 (``null`` = défaut plateforme 90 s). Tous
    optionnels et nullable : absent ou ``null`` → non prescrit.

    « Pyramid sets » openGym (prescription PAR série) : ``pyramid`` (cibles de
    reps 1–100 ou « max », une par série), ``pyramid_weight`` (kg par série)
    et ``pyramid_rest`` (secondes par série). Une cellule 0/vide = repli sur
    la valeur uniforme de la ligne ; liste vide ou tout à zéro → ``null``
    (convention openGym « all zeros is no field at all »).
    """

    exercise = serializers.PrimaryKeyRelatedField(queryset=Exercise.objects.all())
    # Plafond du champ : 50 (borne ``circuit_rounds``). Hors circuit, la plage
    # openGym 1–10 s'applique — contrôlée dans ``validate`` (le lecteur guidé
    # valide un circuit TOUR PAR TOUR : une ligne circuit porte 1 série par
    # tour, ``target_sets`` aligné sur ``circuit_rounds``).
    target_sets = serializers.IntegerField(min_value=1, max_value=50)
    target_reps = serializers.IntegerField(
        min_value=1, max_value=100, required=False, allow_null=True, default=None
    )
    target_seconds = serializers.IntegerField(
        min_value=5, max_value=3600, required=False, allow_null=True, default=None
    )
    # ``coerce_to_string=False`` aligne le schéma de requête sur le contrat
    # (nombre JSON) : sans lui, drf-spectacular décrirait une chaîne.
    target_weight = serializers.DecimalField(
        max_digits=6,
        decimal_places=2,
        min_value=0,
        max_value=decimal.Decimal("9999.99"),
        coerce_to_string=False,
        required=False,
        allow_null=True,
        default=None,
    )
    rest_seconds = serializers.IntegerField(
        min_value=0, max_value=3600, required=False, allow_null=True, default=None
    )
    # Cibles PAR série (openGym) : le champ custom porte le schéma ``anyOf``
    # (entier 1–100 | « max ») et la validation des éléments.
    pyramid = PyramidRepsListField(required=False, allow_null=True, default=None)
    pyramid_weight = serializers.ListField(
        child=serializers.DecimalField(
            max_digits=6,
            decimal_places=2,
            min_value=0,
            max_value=decimal.Decimal("9999.99"),
            # Schéma de requête en NOMBRE (contrat) : sans lui, une chaîne.
            coerce_to_string=False,
        ),
        required=False,
        allow_null=True,
        default=None,
    )
    pyramid_rest = serializers.ListField(
        child=serializers.IntegerField(min_value=0, max_value=3600),
        required=False,
        allow_null=True,
        default=None,
    )
    # Circuits openGym : ``circuit`` est le jeton de groupe partagé par les
    # lignes consécutives d'un même circuit ; ``circuit_mode`` déclenche les
    # champs de configuration propres au mode (plages = ``LIMITS``
    # d'openGym ``lib/circuit.js``). Les règles DE GROUPE (continuité, ≥ 2
    # lignes, configuration identique) sont croisées dans
    # ``ReplaceWorkoutExercisesSerializer.validate_exercises``.
    circuit = serializers.CharField(max_length=40, required=False, allow_null=True, default=None)
    circuit_mode = serializers.ChoiceField(
        choices=CIRCUIT_MODES, required=False, allow_null=True, default=None
    )
    circuit_rounds = serializers.IntegerField(
        min_value=1, max_value=50, required=False, allow_null=True, default=None
    )
    circuit_gap = serializers.IntegerField(
        min_value=0, max_value=300, required=False, allow_null=True, default=None
    )
    circuit_rest = serializers.IntegerField(
        min_value=0, max_value=600, required=False, allow_null=True, default=None
    )
    circuit_every = serializers.IntegerField(
        min_value=10, max_value=600, required=False, allow_null=True, default=None
    )
    circuit_count = serializers.IntegerField(
        min_value=1, max_value=99, required=False, allow_null=True, default=None
    )
    circuit_cap = serializers.IntegerField(
        min_value=60, max_value=3600, required=False, allow_null=True, default=None
    )
    parameters = serializers.JSONField(required=False, default=dict)

    def validate(self, data):
        # Ligne circuit (mode « circuit ») : 1 série par tour — ``target_sets``
        # suit ``circuit_rounds`` (plafond 50, comme le champ). Ailleurs
        # (hors circuit, EMOM, AMRAP), la plage openGym 1–10 s'applique : le
        # champ est plafonné à 50 pour laisser passer les circuits, c'est ici
        # que la borne 10 est tenue.
        if data.get("circuit_mode") != "circuit" and data.get("target_sets", 1) > 10:
            raise serializers.ValidationError(
                {"target_sets": "Hors circuit, « target_sets » est borné à 1–10 "
                "(1–50 uniquement dans un circuit, aligné sur « circuit_rounds »)."}
            )
        # XOR reps/temps (modèle openGym) : une ligne porte soit des
        # répétitions, soit une durée — jamais les deux. Les deux à ``null``
        # est autorisé (ligne « séries seules »).
        if data.get("target_reps") is not None and data.get("target_seconds") is not None:
            raise serializers.ValidationError(
                "Précisez soit des répétitions (target_reps), soit une durée "
                "(target_seconds) — pas les deux."
            )
        # Pyramide (openGym ``isPyramid``) : mode reps uniquement, et le
        # tableau EST la liste des séries — une cible par ``target_sets``.
        pyramid = data.get("pyramid")
        if pyramid is not None:
            if data.get("target_seconds") is not None:
                raise serializers.ValidationError(
                    "La pyramide de répétitions est réservée au mode reps : "
                    "effacez la durée cible (target_seconds)."
                )
            if len(pyramid) != data["target_sets"]:
                raise serializers.ValidationError(
                    "La pyramide doit contenir une cible par série "
                    f"({data['target_sets']} attendue(s), {len(pyramid)} fournie(s))."
                )
        # Poids/repos par série : au plus ``target_sets`` cellules ; les index
        # absents retombent sur les valeurs uniformes (sémantique openGym).
        # « all zeros is no field at all » : liste vide ou tout à zéro → NULL.
        for field in ("pyramid_weight", "pyramid_rest"):
            values = data.get(field)
            if values is None:
                continue
            if len(values) > data["target_sets"]:
                raise serializers.ValidationError(
                    f"« {field} » ne peut pas dépasser le nombre de séries "
                    f"({data['target_sets']}) : {len(values)} cellules fournies."
                )
            if all(value == 0 for value in values):
                data[field] = None
            elif field == "pyramid_weight":
                # Le ``child`` émet des ``Decimal`` : on stocke des NOMBRES
                # JSON (l'encodeur Django serializerait les Decimal en chaînes).
                data[field] = [float(value) for value in values]
        # Circuits (openGym ``sgCircuit``) : le jeton de groupe et le mode
        # vont ENSEMBLE (les deux ou aucun) ; hors circuit, aucune
        # configuration. Chaque mode n'accepte que SES champs : les champs
        # exigés/manquants et interdits/fournis sont refusés ici ; la
        # cohérence DU GROUPE (continuité, ≥ 2 lignes, config identique) est
        # croisée dans ``ReplaceWorkoutExercisesSerializer``.
        token = data.get("circuit")
        mode = data.get("circuit_mode")
        config = {name: data.get(name) for name in CIRCUIT_CONFIG_FIELDS}
        if token is None and mode is None:
            stray = [name for name, value in config.items() if value is not None]
            if stray:
                raise serializers.ValidationError(
                    "Configuration de circuit sans circuit : « circuit » (jeton "
                    f"de groupe) et « circuit_mode » sont requis (reçus : "
                    f"{', '.join(stray)})."
                )
        elif token is None or mode is None:
            raise serializers.ValidationError(
                "Un circuit porte un jeton de groupe (« circuit ») et un mode "
                "(« circuit_mode ») — les deux ou aucun."
            )
        else:
            required, forbidden = CIRCUIT_MODE_FIELDS[mode]
            missing = [name for name in required if config[name] is None]
            if missing:
                raise serializers.ValidationError(
                    f"Le mode « {mode} » exige : {', '.join(missing)}."
                )
            extra = [name for name in forbidden if config[name] is not None]
            if extra:
                raise serializers.ValidationError(
                    f"Le mode « {mode} » n'accepte pas : {', '.join(extra)}."
                )
        return data


def _validate_exercise_entries(value: list) -> list:
    """Un même exercice ne peut pas apparaître deux fois dans un plan."""
    seen: set = set()
    for entry in value:
        exercise_id = entry["exercise"].pk
        if exercise_id in seen:
            raise serializers.ValidationError(
                "Un même exercice ne peut apparaître qu'une fois dans le plan."
            )
        seen.add(exercise_id)
    return value


def _circuit_signature(entry: dict) -> tuple:
    """Signature de la configuration d'une ligne (cohérence du groupe)."""
    return tuple(entry.get(name) for name in CIRCUIT_CONFIG_FIELDS)


def _validate_circuit_groups(entries: list) -> None:
    """Règles DE GROUPE d'un circuit (openGym ``sgCircuit``).

    Un circuit = des lignes CONSÉCUTIVES au même jeton, au moins 2 (la
    définition : des exercices ENCHAÎNÉS — écart assumé avec openGym qui
    permet un groupe d'une seule ligne pour l'EMOM), et tous les membres
    portent la MÊME configuration (le jeton et la config vivent sur chaque
    membre, comme le ``sgCircuit``/``sgRest`` d'openGym).
    """
    positions: dict[str, list[int]] = {}
    for index, entry in enumerate(entries):
        token = entry.get("circuit")
        if token is not None:
            positions.setdefault(token, []).append(index)
    for token, indexes in positions.items():
        if len(indexes) < 2:
            raise serializers.ValidationError(
                f"Le circuit « {token} » ne compte qu'une ligne : un circuit "
                "enchaîne au moins deux exercices."
            )
        if indexes[-1] - indexes[0] + 1 != len(indexes):
            raise serializers.ValidationError(
                f"Les lignes du circuit « {token} » doivent être consécutives dans la liste."
            )
        signature = _circuit_signature(entries[indexes[0]])
        if any(_circuit_signature(entries[index]) != signature for index in indexes[1:]):
            raise serializers.ValidationError(
                f"Toutes les lignes du circuit « {token} » doivent porter la "
                "même configuration (mode, tours, repos…)."
            )


class ReplaceWorkoutExercisesSerializer(serializers.Serializer):
    """Remplacement de la liste ordonnée d'un plan (``PUT .../exercises/``).

    ``exercises`` est la liste COMPLÈTE des lignes, dans l'ordre souhaité :
    le service réindexe 1..N et remplace atomiquement les lignes existantes.
    Une liste vide est autorisée (plan sans exercice).
    """

    exercises = WorkoutExerciseInputSerializer(many=True, required=False, default=list)

    def validate_exercises(self, value: list) -> list:
        _validate_exercise_entries(value)
        _validate_circuit_groups(value)
        return value
