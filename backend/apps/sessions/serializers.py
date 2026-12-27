"""Sérialiseurs de la feature 06 (app ``sessions``).

Exposition : l'identité du créateur n'est JAMAIS exposée sur une séance ;
``athlete``, ``setup``, ``exercise``, ``workout``, appareils et muscles sont
des références compactes. ``warnings`` est calculé dans le détail
(``setup_not_declared`` si la séance a été créée sans setup — même
avertissement que la réponse de création) et ``editable`` est calculé pour
l'utilisateur courant (grant ``sessions:write`` sur le sportif rattaché).

Écriture : ``SessionCreateSerializer`` (validation croisée
``calibration`` ↔ ``setup`` / ``calibration_type``), ``SessionUpdateSerializer``
(``notes`` / ``acquisition_config`` — jamais le statut),
``ReplaceChannelsSerializer`` / ``ReplaceDevicesSerializer`` (remplacement
intégral pendant ``created``) et ``AnnotationSerializer``. La séance guidée
ajoute ``SessionSetLogInputSerializer`` (validation d'une série),
``SessionSetLogSerializer`` (lecture) et les sérialiseurs de réponse du plan
résolu / du récapitulatif (contrat OpenAPI des vues calculées).
"""

from decimal import Decimal

from drf_spectacular.utils import extend_schema_field
from rest_framework import serializers
from rest_framework.fields import empty

from apps.athletes.models import AthleteProfile
from apps.devices.models import Device, DeviceModel
from apps.exercises.models import Exercise, Muscle
from apps.sessions.models import (
    Session,
    SessionAnnotation,
    SessionChannel,
    SessionDevice,
    SessionSetLog,
)
from apps.setups.models import Calibration, SensorSetup
from apps.workouts.models import Workout


class OptionalBooleanQueryField(serializers.BooleanField):
    """Booléen de paramètre de requête à trois états (absent / ``true`` / ``false``).

    DRF traite le ``QueryDict`` comme un formulaire : un champ booléen MANQUANT
    y vaudrait ``False``. Pour un filtre optionnel, l'absence doit rester
    ABSENTE (pas de filtre) — d'où ce surclassement (même pattern que
    ``apps.setups.serializers.OptionalBooleanQueryField``).
    """

    default_empty_html = empty


class SessionsAthleteReferenceSerializer(serializers.ModelSerializer):
    """Référence compacte d'un profil sportif (``id`` + ``sport`` + ``display_name``).

    ``display_name`` — « Prénom Nom » dérivé du compte utilisateur — est visible
    par tous ceux qui voient la référence : donnée moins sensible que l'email,
    elle permet au frontend de désigner les profils partagés (sélecteur
    d'athlète actif) sans repli sur le sport ou l'ID tronqué. ``None`` si le
    compte n'a ni prénom ni nom.
    """

    display_name = serializers.SerializerMethodField()

    class Meta:
        model = AthleteProfile
        fields = ("id", "sport", "display_name")
        read_only_fields = fields

    def get_display_name(self, obj) -> str | None:
        """« Prénom Nom » du propriétaire (strip, une espace) ; ``None`` si vide."""
        parts = [part.strip() for part in (obj.user.first_name, obj.user.last_name)]
        name = " ".join(part for part in parts if part)
        return name or None


class SessionsSetupReferenceSerializer(serializers.ModelSerializer):
    """Référence compacte d'une version de setup (``id``, ``name``, ``version``)."""

    class Meta:
        model = SensorSetup
        fields = ("id", "name", "version")
        read_only_fields = fields


class SessionsExerciseReferenceSerializer(serializers.ModelSerializer):
    """Référence compacte d'un exercice (``id``, ``name``, ``movement_type``)."""

    class Meta:
        model = Exercise
        fields = ("id", "name", "movement_type")
        read_only_fields = fields


class SessionsWorkoutReferenceSerializer(serializers.ModelSerializer):
    """Référence compacte d'un plan d'entraînement (``id``, ``name``)."""

    class Meta:
        model = Workout
        fields = ("id", "name")
        read_only_fields = fields


class SessionsMuscleReferenceSerializer(serializers.ModelSerializer):
    """Référence compacte d'un muscle (``id``, ``name``, ``muscle_group``)."""

    class Meta:
        model = Muscle
        fields = ("id", "name", "muscle_group")
        read_only_fields = fields


class SessionsDeviceModelReferenceSerializer(serializers.ModelSerializer):
    """Référence compacte d'un modèle de capteur (``id``, ``manufacturer``, ``name``)."""

    class Meta:
        model = DeviceModel
        fields = ("id", "manufacturer", "name")
        read_only_fields = fields


class SessionsDeviceReferenceSerializer(serializers.ModelSerializer):
    """Référence compacte d'un capteur (``id``, nom, modèle)."""

    device_model = SessionsDeviceModelReferenceSerializer(read_only=True)

    class Meta:
        model = Device
        fields = ("id", "name", "device_model")
        read_only_fields = fields


class SessionChannelSerializer(serializers.ModelSerializer):
    """Lecture d'un canal de séance (muscle/côté figés, calibration gelée)."""

    device = SessionsDeviceReferenceSerializer(read_only=True)
    muscle = SessionsMuscleReferenceSerializer(read_only=True)

    class Meta:
        model = SessionChannel
        fields = (
            "id",
            "device",
            "channel_id",
            "muscle",
            "side",
            "data_type",
            "units",
            "calibration",
        )
        read_only_fields = fields


class SessionDeviceSerializer(serializers.ModelSerializer):
    """Lecture d'un appareil de séance (rôle + décalage d'horloge, feature 07)."""

    device = SessionsDeviceReferenceSerializer(read_only=True)

    class Meta:
        model = SessionDevice
        fields = ("id", "device", "role", "clock_offset_ms")
        read_only_fields = fields


class SessionListSerializer(serializers.ModelSerializer):
    """Séance en liste : références compactes, sans canaux ni annotations.

    ``warnings`` est calculé ici aussi (et pas seulement dans le détail) : un
    client qui ne fait que lister sait déjà qu'une séance a été créée sans
    placement déclaré.

    ``notes`` est exposé en liste comme en détail (champ non nullable du
    modèle — ``TextField(blank=True)``, valeur au plus la chaîne vide).

    ``setup``, ``exercise`` et ``workout`` sont nullables côté modèle (une
    séance peut être créée sans placement, sans exercice ni plan) :
    ``allow_null=True`` rend ces champs ``nullable`` dans le schéma OpenAPI —
    sinon les valeurs ``null`` renvoyées à l'exécution cassent le client
    frontend généré.
    """

    athlete = SessionsAthleteReferenceSerializer(read_only=True)
    setup = SessionsSetupReferenceSerializer(read_only=True, allow_null=True)
    exercise = SessionsExerciseReferenceSerializer(read_only=True, allow_null=True)
    workout = SessionsWorkoutReferenceSerializer(read_only=True, allow_null=True)
    warnings = serializers.SerializerMethodField()

    class Meta:
        model = Session
        fields = (
            "id",
            "athlete",
            "session_type",
            "setup",
            "setup_declared",
            "exercise",
            "workout",
            "status",
            "source",
            "protocol_version",
            "started_at",
            "ended_at",
            "calibration_type",
            "created_at",
            "warnings",
            # En fin de liste : le détail (qui hérite) conserve son ordre de clés.
            "notes",
        )
        read_only_fields = fields

    def get_warnings(self, obj) -> list[str]:
        return [] if obj.setup_declared else ["setup_not_declared"]


class SessionDetailSerializer(SessionListSerializer):
    """Détail d'une séance : + canaux, appareils, annotations et ``editable``.

    ``warnings`` reprend la même règle que la liste (et que la réponse de
    création) — spec 06 : l'avertissement ``setup_not_declared`` est renvoyé
    « dans la réponse ET le détail ». ``notes`` est hérité de la liste.
    """

    channels = SessionChannelSerializer(many=True, read_only=True)
    devices = SessionDeviceSerializer(many=True, read_only=True)
    annotations = serializers.SerializerMethodField()
    editable = serializers.SerializerMethodField()

    class Meta(SessionListSerializer.Meta):
        fields = SessionListSerializer.Meta.fields + (
            "acquisition_config",
            "channels",
            "devices",
            "annotations",
            "editable",
        )
        read_only_fields = fields

    def get_annotations(self, obj) -> list[dict]:
        # Résolu au moment de l'appel (AnnotationSerializer est défini plus bas).
        return AnnotationSerializer(obj.annotations.all(), many=True).data

    def get_editable(self, obj) -> bool:
        request = self.context.get("request")
        if request is None or not getattr(request.user, "is_authenticated", False):
            return False
        from apps.sessions import selectors

        return selectors.can_write_session(request.user, obj)


class SessionChannelInputSerializer(serializers.Serializer):
    """Déclaration manuelle d'un canal (création sans setup, ou ``PUT /channels/``).

    ``device`` est OBLIGATOIRE sur chaque canal ; les canaux d'un même appareil
    sont distincts (``(session, device, channel_id)`` unique — contrôlé ici pour
    renvoyer une erreur de forme propre plutôt qu'une contrainte de base).
    """

    device = serializers.PrimaryKeyRelatedField(queryset=Device.objects.all())
    channel_id = serializers.IntegerField(min_value=1)
    muscle = serializers.PrimaryKeyRelatedField(queryset=Muscle.objects.all())
    side = serializers.ChoiceField(
        choices=SessionChannel.Side.choices, default=SessionChannel.Side.NA
    )
    data_type = serializers.ChoiceField(
        choices=SessionChannel.DataType.choices, default=SessionChannel.DataType.EMG_RAW
    )
    units = serializers.CharField(required=False, allow_blank=True, default="")

    @staticmethod
    def _entries_accumulator(field):
        """Remonte la chaîne de parents jusqu'au sérialiseur porteur de l'accumulateur.

        Avec ``many=True``, le parent DIRECT d'une entrée est la
        ``ListSerializer`` (qui n'a pas d'accumulateur) ; c'est le
        sérialiseur qui déclare le champ (``SessionCreateSerializer`` /
        ``ReplaceChannelsSerializer``) qui en porte un, plus haut dans la chaîne.
        """
        node = field.parent
        while node is not None:
            entries = getattr(node, "_channel_entries", None)
            if entries is not None:
                return entries
            node = getattr(node, "parent", None)
        return None

    def validate(self, attrs):
        # Les entrées d'une liste ``many=True`` sont validées séquentiellement :
        # chaque entrée validée est accumulée par le sérialiseur porteur du
        # champ, ce qui permet de refuser les dupliqués ``(device, channel_id)``.
        entries = self._entries_accumulator(self)
        if entries is not None:
            device_pk = attrs["device"].pk
            channel_id = attrs["channel_id"]
            for other in entries:
                if other["device"].pk == device_pk and other["channel_id"] == channel_id:
                    raise serializers.ValidationError(
                        "Les canaux d'un même appareil doivent être distincts."
                    )
            entries.append(attrs)
        return attrs


class SessionCreateSerializer(serializers.Serializer):
    """Création d'une séance (``POST /api/v1/sessions/``).

    - ``athlete`` requis : le droit du créateur sur ce sportif (scope
      ``sessions:write``) est contrôlé en service par ``core.access`` ;
    - avec ``setup`` : les canaux sont copiés depuis lui — la déclaration
      manuelle de ``channels`` est REFUSÉE (400) si un setup est fourni ;
    - sans ``setup`` : ``setup_declared = False``, avertissement
      ``setup_not_declared``, canaux déclarables à la main (ou absents) ;
    - validation croisée : une séance ``calibration`` exige ``setup`` ET
      ``calibration_type`` (400 sinon — une calibration sans placement connu
      n'est pas exploitable).
    """

    athlete = serializers.PrimaryKeyRelatedField(queryset=AthleteProfile.objects.all())
    session_type = serializers.ChoiceField(choices=Session.SessionType.choices)
    setup = serializers.PrimaryKeyRelatedField(
        queryset=SensorSetup.objects.all(), required=False, allow_null=True, default=None
    )
    # Mêmes valeurs que ``Calibration.type`` (feature 05b) — source unique.
    calibration_type = serializers.ChoiceField(
        choices=Calibration.Type.choices, required=False, allow_null=True, default=None
    )
    exercise = serializers.PrimaryKeyRelatedField(
        queryset=Exercise.objects.all(), required=False, allow_null=True, default=None
    )
    workout = serializers.PrimaryKeyRelatedField(
        queryset=Workout.objects.all(), required=False, allow_null=True, default=None
    )
    source = serializers.ChoiceField(choices=Session.Source.choices, default=Session.Source.PC)
    protocol_version = serializers.IntegerField(min_value=1, default=1)
    notes = serializers.CharField(required=False, allow_blank=True, default="")
    acquisition_config = serializers.JSONField(required=False, default=dict)
    channels = SessionChannelInputSerializer(many=True, required=False, default=list)

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self._channel_entries = []  # accumulateur de dupliqués (device, channel_id)

    def validate(self, attrs):
        session_type = attrs["session_type"]
        setup = attrs.get("setup")
        calibration_type = attrs.get("calibration_type")
        if session_type == Session.SessionType.CALIBRATION:
            errors = {}
            if setup is None:
                errors["setup"] = ["Une séance de calibration exige un setup (placement connu)."]
            if not calibration_type:
                errors["calibration_type"] = [
                    "Une séance de calibration exige un ``calibration_type``."
                ]
            if errors:
                raise serializers.ValidationError(errors)
        # With a setup, explicit channels are allowed (hardware substitution):
        # the setup supplies the placement (muscle/side/channel_id), the
        # channels supply the device. Every explicit channel must exist in the
        # setup (subset) — an unknown channel_id is a shape error.
        if setup is not None and attrs.get("channels"):
            setup_channel_ids = set(setup.channels.values_list("channel_id", flat=True))
            for ch in attrs["channels"]:
                if ch["channel_id"] not in setup_channel_ids:
                    raise serializers.ValidationError(
                        {
                            "channels": [
                                f"Le canal {ch['channel_id']} n'existe pas dans le placement (setup)."
                            ]
                        }
                    )
        return attrs


class SessionUpdateSerializer(serializers.Serializer):
    """Mise à jour partielle d'une séance (``PATCH /api/v1/sessions/{id}/``).

    Seuls ``notes`` et ``acquisition_config`` sont modifiables — et uniquement
    pendant ``created`` (contrôlé en service, ``locked`` 409). Le statut ne
    passe JAMAIS par un sérialiseur : transitions dédiées
    (``/start/``, ``/complete/``, ``/cancel/``).
    """

    notes = serializers.CharField(required=False, allow_blank=True)
    acquisition_config = serializers.JSONField(required=False)


class ReplaceChannelsSerializer(serializers.Serializer):
    """Remplacement intégral des canaux (``PUT /sessions/{id}/channels/``).

    ``channels`` est la liste COMPLÈTE des canaux de la séance : le service les
    remplace atomiquement et re-dérive les appareils (premier appareil distinct
    = primaire). Uniquement pendant ``created`` (``locked``, 409).
    """

    channels = SessionChannelInputSerializer(many=True)

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self._channel_entries = []  # accumulateur de dupliqués (device, channel_id)


class SessionDeviceInputSerializer(serializers.Serializer):
    """Entrée de la liste intégrale des appareils (capteur + rôle)."""

    device = serializers.PrimaryKeyRelatedField(queryset=Device.objects.all())
    role = serializers.ChoiceField(
        choices=SessionDevice.Role.choices, default=SessionDevice.Role.PRIMARY
    )


class ReplaceDevicesSerializer(serializers.Serializer):
    """Remplacement intégral des rôles d'appareils (``PUT /sessions/{id}/devices/``).

    ``devices`` est la liste COMPLÈTE des appareils de la séance avec leur rôle :
    l'ensemble doit être exactement celui référencé par les canaux (l'ajout ou le
    retrait d'un appareil passe par ``PUT /channels/``) ; au plus un primaire.
    Uniquement pendant ``created`` (``locked``, 409).
    """

    devices = SessionDeviceInputSerializer(many=True)

    def validate_devices(self, value: list) -> list:
        seen: set = set()
        for entry in value:
            device_pk = entry["device"].pk
            if device_pk in seen:
                raise serializers.ValidationError(
                    "Un même appareil ne peut apparaître qu'une fois dans la liste."
                )
            seen.add(device_pk)
        return value


class AnnotationSerializer(serializers.ModelSerializer):
    """Lecture d'une annotation (tri par ``offset_ms``, puis ``created_at``).

    ``author`` n'est JAMAIS exposé (ni pk ni email) : l'accès à une annotation
    est l'accès à la séance ; l'auteur reste une donnée interne.
    """

    class Meta:
        model = SessionAnnotation
        fields = ("id", "kind", "offset_ms", "text", "metadata", "created_at")
        read_only_fields = fields


class AnnotationCreateSerializer(serializers.Serializer):
    """Création d'une annotation (``POST /sessions/{id}/annotations/``).

    ``kind`` validé par choices du modèle ; ``offset_ms`` positionne le marqueur
    par rapport au début d'acquisition (horloge de l'appareil primaire). Le
    statut de la séance (``recording`` ou ``completed``) est contrôlé en service.
    """

    kind = serializers.ChoiceField(choices=SessionAnnotation.Kind.choices)
    offset_ms = serializers.IntegerField()
    text = serializers.CharField(required=False, allow_blank=True, default="")
    metadata = serializers.JSONField(required=False, default=dict)


class AnnotationUpdateSerializer(serializers.Serializer):
    """Mise à jour partielle d'une annotation (``PATCH .../annotations/{aid}/``).

    ``session``, ``author`` et ``created_at`` ne sont jamais modifiables.
    """

    kind = serializers.ChoiceField(choices=SessionAnnotation.Kind.choices, required=False)
    offset_ms = serializers.IntegerField(required=False)
    text = serializers.CharField(required=False, allow_blank=True)
    metadata = serializers.JSONField(required=False)


class SuggestedSetupSerializer(serializers.Serializer):
    """Réponse de ``GET /athletes/{id}/sessions/suggested-setup/``.

    ``setup`` est la référence compacte du placement de la DERNIÈRE séance du
    sportif (proposition « même placement que la dernière fois ? ») — ou
    ``null`` si le sportif n'a pas encore de séance, ou si sa dernière séance a
    été créée sans setup (rien à proposer).
    """

    setup = SessionsSetupReferenceSerializer(allow_null=True)


# --- Route dev-only ``POST /sessions/simulate/`` ---------------------------------


class SessionSimulateSerializer(serializers.Serializer):
    """Corps de ``POST /api/v1/sessions/simulate/`` (dev-only).

    - ``count`` : nombre de séances terminées ET analysées à générer pour le
      profil sportif du compte appelant (1–20, défaut 8) ;
    - ``span_days`` : fenêtre sur laquelle sont répartis les horodatages passés
      des séances, ``[now - span_days jours, now - 1 h]`` (1–365, défaut 90) ;
    - ``setup_id`` (optionnel) : placement à rejouer — les canaux des séances
      générées suivent ce setup (muscle/côté par canal) et elles y sont
      rattachées (``setup_declared=True``) ; 404 si le setup n'existe pas pour
      le sportif de l'appelant ;
    - ``exercise_names`` (optionnel) : noms d'exercices globaux à ROTER sur les
      séances générées (dans l'ordre, en boucle) ; chaque nom doit exister dans
      la bibliothèque globale (400 sinon) — sans lui, le premier exercice global
      par nom est utilisé pour toutes les séances ;
    - ``notes`` (optionnel) : note posée sur chaque séance générée.
    """

    count = serializers.IntegerField(min_value=1, max_value=20, required=False, default=8)
    span_days = serializers.IntegerField(min_value=1, max_value=365, required=False, default=90)
    setup_id = serializers.UUIDField(required=False)
    exercise_names = serializers.ListField(
        child=serializers.CharField(allow_blank=False), required=False
    )
    notes = serializers.CharField(required=False, allow_blank=True, default="")

    def validate_exercise_names(self, value):
        """Chaque nom doit exister dans la bibliothèque GLOBALE (sinon 400)."""
        if not value:
            return value
        found = set(
            Exercise.objects.filter(is_global=True, name__in=value).values_list("name", flat=True)
        )
        missing = [name for name in dict.fromkeys(value) if name not in found]
        if missing:
            raise serializers.ValidationError(
                f"Exercices globaux introuvables : {', '.join(missing)}."
            )
        return value


class SessionSimulateItemSerializer(serializers.Serializer):
    """Une séance générée par la route simulate (réponse 201)."""

    id = serializers.UUIDField()
    created_at = serializers.DateTimeField()
    status = serializers.CharField()


class SessionSimulateResponseSerializer(serializers.Serializer):
    """Réponse de ``POST /api/v1/sessions/simulate/`` (201)."""

    sessions = SessionSimulateItemSerializer(many=True)


# --- Séance guidée : journal de séries, plan résolu, récapitulatif --------------

#: Valeurs de conformité du récapitulatif « déclaré vs fait » : le réel est
#: AU-DESSUS de la cible (``above``), À la cible (``met``) ou en DESSOUS
#: (``below``) ; ``null`` quand il n'y a rien à comparer. Partagé par les
#: quatre champs de conformité (override ``SetComplianceEnum`` du schéma).
SET_COMPLIANCE_CHOICES = ("above", "met", "below")


class SetLogExerciseReferenceSerializer(serializers.Serializer):
    """Référence compacte d'un exercice journalisé (``null`` si supprimé)."""

    id = serializers.UUIDField()
    name = serializers.CharField()


class SessionSetLogSerializer(serializers.ModelSerializer):
    """Lecture d'un journal de série (réel validé + snapshot des cibles).

    ``logged_by`` n'est JAMAIS exposé (même confidentialité que l'auteur d'une
    annotation : l'accès au journal est l'accès à la séance). ``exercise`` est
    une référence compacte ``null``-able (l'exercice peut avoir été supprimé —
    le journal survit, ``SET_NULL``).
    """

    exercise = serializers.SerializerMethodField()

    class Meta:
        model = SessionSetLog
        fields = (
            "id",
            "exercise",
            "line_order",
            "set_number",
            "actual_reps",
            "actual_seconds",
            "actual_weight",
            "duration_seconds",
            "rest_taken_seconds",
            "notes",
            "target_reps",
            "target_seconds",
            "target_weight",
            "rest_seconds",
            "target_reps_max",
            "created_at",
        )
        read_only_fields = fields

    @extend_schema_field(SetLogExerciseReferenceSerializer(allow_null=True))
    def get_exercise(self, obj):
        if obj.exercise_id is None:
            return None
        return {"id": str(obj.exercise.pk), "name": obj.exercise.name}


class SessionSetLogInputSerializer(serializers.Serializer):
    """Validation d'une série (`POST /sessions/{id}/set-logs/`).

    Position dans le plan (``line_order`` / ``set_number``, 1-based) + réel :
    ``actual_reps`` XOR ``actual_seconds`` (même contrat que les lignes de
    plan), ``actual_weight`` (0 = poids du corps), ``duration_seconds`` (chrono
    série/tour du lecteur guidé, hors repos), ``rest_taken_seconds`` (repos
    réellement pris AVANT cette série — pauses du minuteur exclues) et
    ``notes`` optionnels. ``0`` est
    accepté pour ``actual_reps`` / ``actual_seconds`` : série abandonnée ou non
    réalisée (fin anticipée d'un exercice / d'un circuit — l'athlète valide les
    séries restantes à 0, modifiables). La cohérence avec le plan (ligne
    existante, série dans la plage, unicité, séance ``recording``) est
    contrôlée en SERVICE sous verrouillage.
    """

    line_order = serializers.IntegerField(min_value=1)
    set_number = serializers.IntegerField(min_value=1)
    actual_reps = serializers.IntegerField(min_value=0, max_value=999, required=False)
    actual_seconds = serializers.IntegerField(min_value=0, max_value=86400, required=False)
    duration_seconds = serializers.IntegerField(min_value=0, max_value=86400, required=False)
    rest_taken_seconds = serializers.IntegerField(min_value=0, max_value=86400, required=False)
    actual_weight = serializers.DecimalField(
        max_digits=6, decimal_places=2, min_value=0, max_value=Decimal("9999.99"), required=False
    )
    notes = serializers.CharField(required=False, allow_blank=True, default="", max_length=2000)

    def validate(self, attrs):
        """XOR reps / durée : une série est validée en reps OU en secondes tenues."""
        if (attrs.get("actual_reps") is None) == (attrs.get("actual_seconds") is None):
            raise serializers.ValidationError(
                {"actual_reps": "Indiquez soit des répétitions, soit une durée (pas les deux)."}
            )
        return attrs


#: Garde folle du lot groupé : un circuit ne dépasse jamais cette taille.
BULK_SET_LOGS_MAX = 50


class SessionSetLogBulkInputSerializer(serializers.Serializer):
    """Validation groupée du journal de séries (`POST .../set-logs/bulk/`).

    Contrat identique à une série unitaire par entrée
    (``SessionSetLogInputSerializer``), plus ``replace`` : supprime au
    préalable les journaux présents aux positions données (correction d'une
    validation). Tout-ou-rien : la cohérence avec le plan est contrôlée en
    SERVICE sous verrouillage ; une entrée invalide annule le lot entier.
    """

    logs = SessionSetLogInputSerializer(many=True, allow_empty=False)
    replace = serializers.BooleanField(required=False, default=False)

    def validate_logs(self, value):
        if len(value) > BULK_SET_LOGS_MAX:
            raise serializers.ValidationError(
                f"{BULK_SET_LOGS_MAX} séries maximum par validation groupée."
            )
        return value


class SessionSetLogBulkOutputSerializer(serializers.Serializer):
    """Lecture d'une validation groupée : journaux créés, ordre du plan."""

    logs = SessionSetLogSerializer(many=True)


class PlanExerciseReferenceSerializer(serializers.Serializer):
    """Référence compacte d'un exercice du plan résolu (id, nom, médias)."""

    id = serializers.UUIDField()
    name = serializers.CharField()
    image_url = serializers.CharField(allow_null=True)
    animation_url = serializers.CharField(allow_null=True)


class PlanCircuitSerializer(serializers.Serializer):
    """Configuration du circuit dont la ligne est membre (mode + réglages)."""

    token = serializers.CharField()
    mode = serializers.ChoiceField(choices=("circuit", "emom", "amrap"))
    rounds = serializers.IntegerField(allow_null=True)
    gap = serializers.IntegerField(allow_null=True)
    rest = serializers.IntegerField(allow_null=True)
    every = serializers.IntegerField(allow_null=True)
    count = serializers.IntegerField(allow_null=True)
    cap = serializers.IntegerField(allow_null=True)


class PlanSetLogSerializer(serializers.Serializer):
    """Journal déjà validé rattaché à une série du plan résolu."""

    id = serializers.UUIDField()
    actual_reps = serializers.IntegerField(allow_null=True)
    actual_seconds = serializers.IntegerField(allow_null=True)
    actual_weight = serializers.DecimalField(max_digits=6, decimal_places=2, allow_null=True)
    duration_seconds = serializers.IntegerField(allow_null=True)
    rest_taken_seconds = serializers.IntegerField(allow_null=True)
    notes = serializers.CharField()
    logged_at = serializers.DateTimeField()


class PlanSetSerializer(serializers.Serializer):
    """Une série du plan résolu : cibles résolues (pyramide replie, repos
    par défaut) + journal éventuel déjà validé."""

    set_number = serializers.IntegerField()
    target_reps = serializers.IntegerField(allow_null=True)
    target_seconds = serializers.IntegerField(allow_null=True)
    target_weight = serializers.DecimalField(max_digits=6, decimal_places=2, allow_null=True)
    rest_seconds = serializers.IntegerField()
    target_reps_max = serializers.BooleanField()
    log = PlanSetLogSerializer(allow_null=True)


class PlanRowSerializer(serializers.Serializer):
    """Une ligne du plan résolu : exercice, prescription, circuits, séries."""

    order = serializers.IntegerField()
    exercise = PlanExerciseReferenceSerializer()
    target_sets = serializers.IntegerField()
    circuit = PlanCircuitSerializer(allow_null=True)
    sets = PlanSetSerializer(many=True)


class WorkoutPlanSerializer(serializers.Serializer):
    """Réponse de ``GET /sessions/{id}/workout-plan/``.

    ``workout`` est ``null`` pour une séance sans plan (suivi libre : le
    lecteur guide sans cibles à comparer).
    """

    workout = SessionsWorkoutReferenceSerializer(allow_null=True)
    rows = PlanRowSerializer(many=True)


class SummaryTargetSerializer(serializers.Serializer):
    """Cibles d'une série du récapitulatif (snapshot validé ou plan courant)."""

    reps = serializers.IntegerField(allow_null=True)
    seconds = serializers.IntegerField(allow_null=True)
    weight = serializers.DecimalField(max_digits=6, decimal_places=2, allow_null=True)
    rest_seconds = serializers.IntegerField()
    reps_max = serializers.BooleanField()


class SummaryActualSerializer(serializers.Serializer):
    """Réel validé d'une série du récapitulatif."""

    reps = serializers.IntegerField(allow_null=True)
    seconds = serializers.IntegerField(allow_null=True)
    weight = serializers.DecimalField(max_digits=6, decimal_places=2, allow_null=True)


class SummaryComplianceSerializer(serializers.Serializer):
    """Conformité d'une série : par métrique + écart global.

    Chaque valeur est ``above`` (réel au-dessus de la cible), ``met`` (à la
    cible), ``below`` (en dessous) ou ``null`` (rien à comparer). ``overall``
    est la conformité la moins favorable des métriques comparables.
    """

    reps = serializers.ChoiceField(choices=SET_COMPLIANCE_CHOICES, allow_null=True)
    seconds = serializers.ChoiceField(choices=SET_COMPLIANCE_CHOICES, allow_null=True)
    weight = serializers.ChoiceField(choices=SET_COMPLIANCE_CHOICES, allow_null=True)
    overall = serializers.ChoiceField(choices=SET_COMPLIANCE_CHOICES, allow_null=True)


class SummarySetSerializer(serializers.Serializer):
    """Une série du récapitulatif « déclaré vs fait »."""

    set_number = serializers.IntegerField()
    target = SummaryTargetSerializer()
    actual = SummaryActualSerializer(allow_null=True)
    compliance = SummaryComplianceSerializer(allow_null=True)
    log_id = serializers.UUIDField(allow_null=True)


class SummaryRowSerializer(serializers.Serializer):
    """Une ligne du récapitulatif (exercice + séries déclarées/faites)."""

    order = serializers.IntegerField()
    exercise = PlanExerciseReferenceSerializer()
    circuit = PlanCircuitSerializer(allow_null=True)
    sets = SummarySetSerializer(many=True)


class SummaryExtraLogSerializer(serializers.Serializer):
    """Journal sans ligne de plan correspondante (plan édité en cours de séance)."""

    id = serializers.UUIDField()
    exercise_id = serializers.UUIDField(allow_null=True)
    line_order = serializers.IntegerField()
    set_number = serializers.IntegerField()
    actual_reps = serializers.IntegerField(allow_null=True)
    actual_seconds = serializers.IntegerField(allow_null=True)
    actual_weight = serializers.DecimalField(max_digits=6, decimal_places=2, allow_null=True)


class SummarySegmentSerializer(serializers.Serializer):
    """Un segment MESURÉ du récapitulatif — série (exercice isolé) ou tour
    (circuit, dédupliqué : les stations partagent le chrono du tour).

    Champs temps NULLABLES = non mesurés (rechargement, validation sans
    « Début ») : le frontend affiche « non mesuré », jamais zéro inventé.
    ``rest_on_target`` : repos pris dans la tolérance ±15 s du prescrit
    (calculé côté backend — le frontend n'invente aucun seuil).
    """

    kind = serializers.ChoiceField(choices=("set", "round"))
    number = serializers.IntegerField()
    line_order = serializers.IntegerField()
    work_seconds = serializers.IntegerField(allow_null=True)
    rest_taken_seconds = serializers.IntegerField(allow_null=True)
    rest_prescribed_seconds = serializers.IntegerField()
    rest_gap_seconds = serializers.IntegerField(allow_null=True)
    rest_on_target = serializers.BooleanField(allow_null=True)
    reps_actual = serializers.IntegerField(allow_null=True)
    reps_target = serializers.IntegerField(allow_null=True)
    seconds_actual = serializers.IntegerField(allow_null=True)
    seconds_target = serializers.IntegerField(allow_null=True)


class SummaryTotalsSerializer(serializers.Serializer):
    """Totaux déclarés vs faits (séries, reps, secondes tenues, volume kg)
    + totaux « temps » analysés par segment dédupliqué (travail, repos pris,
    ratio travail:repos NULL si non mesurable, repos tenus ±15 s)."""

    declared_sets = serializers.IntegerField()
    logged_sets = serializers.IntegerField()
    declared_reps = serializers.IntegerField()
    actual_reps = serializers.IntegerField()
    declared_seconds = serializers.IntegerField()
    actual_seconds = serializers.IntegerField()
    declared_volume_kg = serializers.DecimalField(max_digits=12, decimal_places=2)
    actual_volume_kg = serializers.DecimalField(max_digits=12, decimal_places=2)
    work_seconds_total = serializers.IntegerField()
    rest_seconds_total = serializers.IntegerField()
    work_rest_ratio = serializers.FloatField(allow_null=True)
    rest_measured_segments = serializers.IntegerField()
    rest_on_target_segments = serializers.IntegerField()


class WorkoutSummarySerializer(serializers.Serializer):
    """Réponse de ``GET /sessions/{id}/workout-summary/``."""

    workout = SessionsWorkoutReferenceSerializer(allow_null=True)
    rows = SummaryRowSerializer(many=True)
    extra_logs = SummaryExtraLogSerializer(many=True)
    segments = SummarySegmentSerializer(many=True)
    totals = SummaryTotalsSerializer()
