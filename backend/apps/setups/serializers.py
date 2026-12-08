"""Sérialiseurs de la feature 05b (app ``setups``).

Règles d'exposition :
- l'identité du créateur n'est JAMAIS exposée sur un setup (ni email ni pk de
  ``created_by``) : l'accès à un setup est l'accès au sportif rattaché ;
- ``athlete`` est une référence compacte (``id`` + ``sport``) : pas d'email,
  même pour le propriétaire (convention « données privées par défaut ») ;
- les canaux exposent muscle et capteur en références compactes ; la photo est
  servie via ``default_storage`` (URL relative), jamais de bytes bruts ;
- ``editable`` est calculé pour l'utilisateur courant (propriétaire du profil,
  ou grant ``setups:write`` actif sur le sportif rattaché).

Écriture : ``CreateSetupSerializer`` / ``UpdateSetupSerializer`` /
``NewVersionSerializer`` / ``SetChannelsSerializer`` (liste COMPLÈTE des canaux,
champs détaillés optionnels — mode simple) / ``InvalidateCalibrationSerializer``.
L'accès est contrôlé en service par ``core.access`` (scopes ``setups:read`` /
``setups:write``, déjà enregistrés en feature 03).
"""

from rest_framework import serializers
from rest_framework.fields import empty

from apps.athletes.models import AthleteProfile
from apps.devices.models import Device, DeviceModel
from apps.exercises.models import Muscle
from apps.setups.models import Calibration, PlacementGuide, SensorSetup, SetupChannel

# --- Photos de placement (doc 05b : « taille/type limités ») ---------------------
# La validation porte sur l'objet d'upload EN MÉMOIRE, avant ``save()`` : une
# fois le fichier écrit dans ``default_storage``, Django ne conserve plus son
# content-type (seul le nom de chemin reste). Limites volontairement simples —
# la photo documente un placement, elle n'est pas une bibliothèque de médias.
PHOTO_ALLOWED_CONTENT_TYPES = ("image/jpeg", "image/png", "image/webp")
PHOTO_MAX_SIZE_BYTES = 5 * 1024 * 1024  # 5 Mo


def check_photo_limits(photo) -> None:
    """Refuse une photo de placement dont le type ou la taille dépasse les limites.

    ``None`` passe (champ optionnel — mode simple). Lève ``ValidationError``
    (DRF, 400) sinon.
    """
    if photo is None:
        return
    content_type = getattr(photo, "content_type", "") or ""
    if content_type not in PHOTO_ALLOWED_CONTENT_TYPES:
        raise serializers.ValidationError("Type de photo non supporté : attendu JPEG, PNG ou WebP.")
    size = getattr(photo, "size", None)
    if size is not None and size > PHOTO_MAX_SIZE_BYTES:
        raise serializers.ValidationError("Photo trop volumineuse (5 Mo maximum).")


class AthleteReferenceSerializer(serializers.ModelSerializer):
    """Référence compacte d'un profil sportif (``id`` + ``sport``).

    ``ref_name`` distinct de celui de l'app ``workouts`` (même projection) :
    drf-spectacular exige un nom de composant unique par schéma.
    """

    class Meta:
        model = AthleteProfile
        fields = ("id", "sport")
        read_only_fields = fields
        ref_name = "SetupsAthleteReference"


class MuscleReferenceSerializer(serializers.ModelSerializer):
    """Référence compacte d'un muscle du catalogue (``id``, ``code``, ``name``)."""

    class Meta:
        model = Muscle
        fields = ("id", "code", "name")
        read_only_fields = fields


class DeviceModelReferenceSerializer(serializers.ModelSerializer):
    """Référence compacte d'un modèle de capteur (``id``, fabriquant, nom)."""

    class Meta:
        model = DeviceModel
        fields = ("id", "manufacturer", "name")
        read_only_fields = fields


class DeviceReferenceSerializer(serializers.ModelSerializer):
    """Référence compacte d'un capteur (``id``, nom, modèle)."""

    device_model = DeviceModelReferenceSerializer(read_only=True)

    class Meta:
        model = Device
        fields = ("id", "name", "device_model")
        read_only_fields = fields


class SetupReferenceSerializer(serializers.ModelSerializer):
    """Référence compacte d'une version de setup (``id``, ``name``, ``version``)."""

    class Meta:
        model = SensorSetup
        fields = ("id", "name", "version")
        read_only_fields = fields


class SetupChannelReferenceSerializer(serializers.ModelSerializer):
    """Référence compacte d'un canal dans une calibration (muscle + côté)."""

    muscle = MuscleReferenceSerializer(read_only=True)

    class Meta:
        model = SetupChannel
        fields = ("id", "channel_id", "side", "muscle")
        read_only_fields = fields


class SetupChannelSerializer(serializers.ModelSerializer):
    """Canal d'un setup (lecture) : muscle et capteur en références compactes.

    La photo est servie en URL relative via ``default_storage`` (jamais de
    bytes bruts dans la réponse).

    ``device`` est nullable côté modèle (un canal peut être déclaré sans
    capteur précis — placement générique) : ``allow_null=True`` rend le champ
    ``nullable`` dans le schéma OpenAPI — sinon la valeur ``null`` renvoyée à
    l'exécution casse le client frontend généré.
    """

    device = DeviceReferenceSerializer(read_only=True, allow_null=True)
    muscle = MuscleReferenceSerializer(read_only=True)
    photo = serializers.FileField(read_only=True, use_url=False)

    class Meta:
        model = SetupChannel
        fields = (
            "id",
            "device",
            "channel_id",
            "muscle",
            "side",
            "position_x",
            "position_y",
            "body_view",
            "position_note",
            "inter_electrode_distance_mm",
            "skin_prep_done",
            "photo",
        )
        read_only_fields = fields


class SensorSetupSerializer(serializers.ModelSerializer):
    """Setup de placement (lecture) ; ``editable`` est calculé pour le courant.

    ``created_by`` n'est JAMAIS exposé (donnée d'audit — l'accès au setup est
    l'accès au sportif rattaché). ``is_used`` expose l'état figé et
    ``used_at`` son instantané (première utilisation par une séance, feature 06) :
    le marqueur n'est plus un détail interne mais fait partie du contrat de
    lecture. ``editable`` est cohérent avec le gel : un setup utilisé renvoie
    ``False`` même pour un acteur qui porte l'écriture (le seul chemin de
    modification d'un setup figé reste ``new-version``, que le frontend pilote
    séparément via ``is_used``).
    """

    athlete = AthleteReferenceSerializer(read_only=True)
    # ``parent`` est nullable (la première version d'un setup n'en a pas) :
    # ``allow_null=True`` rend le champ ``nullable`` dans le schéma OpenAPI —
    # sinon la valeur ``null`` renvoyée à l'exécution casse le client frontend
    # généré.
    parent = serializers.PrimaryKeyRelatedField(read_only=True, allow_null=True)
    channels = SetupChannelSerializer(many=True, read_only=True)
    is_used = serializers.BooleanField(read_only=True)
    editable = serializers.SerializerMethodField()

    class Meta:
        model = SensorSetup
        fields = (
            "id",
            "athlete",
            "name",
            "version",
            "parent",
            "placement_inherited_from_parent",
            "detail_level",
            "is_current",
            "is_used",
            "used_at",
            "notes",
            "channels",
            "editable",
            "created_at",
            "updated_at",
        )
        read_only_fields = fields

    def get_editable(self, obj) -> bool:
        from apps.setups import selectors

        # Le gel prime sur les droits : un setup utilisé n'est plus éditable
        # par personne (les mutations passent en 409 ``setup_frozen`` au
        # service ; seul ``new-version`` reste ouvert). Exposer ``True`` ici
        # serait incohérent avec le refus effectif.
        if obj.is_used:
            return False
        request = self.context.get("request")
        user = getattr(request, "user", None) if request is not None else None
        return selectors.can_write_setup(user, obj)


class CreateSetupSerializer(serializers.Serializer):
    """Création d'un setup (``POST /api/v1/setups/``).

    ``athlete`` est requis : un setup n'existe que pour un sportif (pas de
    « orphelin »). L'attachement est contrôlé en service par ``core.access``
    avec le scope ``setups:write`` — on ne peut pas « injecter » un setup dans
    la vue d'un coach tiers. Le nom doit être libre pour ce sportif
    (``name_taken``, 409 sinon) : l'identité d'un setup est ``(athlete, name,
    version)``.
    """

    name = serializers.CharField(max_length=200)
    athlete = serializers.PrimaryKeyRelatedField(queryset=AthleteProfile.objects.all())
    notes = serializers.CharField(required=False, allow_blank=True, default="")


class UpdateSetupSerializer(serializers.Serializer):
    """Mise à jour partielle d'un setup non utilisé (``PATCH /api/v1/setups/{id}/``).

    Tous les champs sont optionnels. Le rattachement au sportif ne change PAS
    ici (changer l'athlète créerait un autre setup — à créer explicitement) ;
    les canaux ne se modifient PAS ici non plus : seul
    ``PUT /api/v1/setups/{id}/channels/`` remplace la liste. Refusé si le
    setup est utilisé (``setup_frozen``, 409).
    """

    name = serializers.CharField(max_length=200, required=False)
    notes = serializers.CharField(required=False, allow_blank=True)


class NewVersionSerializer(serializers.Serializer):
    """Nouvelle version d'un setup (``POST /api/v1/setups/{id}/new-version/``).

    ``placement_unchanged`` (défaut ``False``) : ``True`` quand seul un détail
    non physique change (nom, notes) — les calibrations de la version
    précédente sont alors rattachées à la nouvelle version. Sinon elles restent
    liées à l'ancienne (une MVC n'a de sens que pour un placement donné).
    """

    placement_unchanged = serializers.BooleanField(required=False, default=False)


class SetupChannelInputSerializer(serializers.Serializer):
    """Une entrée du remplacement des canaux d'un setup.

    Tous les champs détaillés (``position_note``, ``inter_electrode_distance_mm``,
    ``skin_prep_done``, ``photo``) sont optionnels : un canal sans aucun champ
    détaillé est un canal « simple » (muscle + côté) — le niveau de détail du
    setup est recalculé en service après le remplacement.

    ``position_x`` / ``position_y`` (ratios 0..1 du cadre du schéma anatomique)
    et ``body_view`` portent la géométrie du placement visuel : optionnels,
    bornés 0..1, et HORS champs détaillés — un canal géolocalisé sur le schéma
    reste « simple » (décision : la géométrie ne change pas la sémantique de
    comparaison du doc 05b).

    ``device`` est optionnel (canal déclaré sans capteur précis — placement
    générique) ; ``muscle`` référence TOUJOURS ``exercises.Muscle`` (jamais
    ``MuscleGroup``, décision feature 05).

    ``photo`` est limitée en type et en taille (JPEG/PNG/WebP, 5 Mo max —
    ``check_photo_limits``), validée sur l'upload AVANT écriture dans
    ``default_storage``.
    """

    device = serializers.PrimaryKeyRelatedField(
        queryset=Device.objects.all(), required=False, allow_null=True, default=None
    )
    channel_id = serializers.IntegerField(min_value=1)
    muscle = serializers.PrimaryKeyRelatedField(queryset=Muscle.objects.all())
    side = serializers.ChoiceField(choices=SetupChannel.Side.choices, required=False, default="na")
    position_x = serializers.FloatField(
        min_value=0.0, max_value=1.0, required=False, allow_null=True, default=None
    )
    position_y = serializers.FloatField(
        min_value=0.0, max_value=1.0, required=False, allow_null=True, default=None
    )
    # ``allow_null`` (et non chaîne vide) : la valeur par défaut « pas de vue »
    # doit rester dans l'enum OpenAPI (``BodyViewEnum``), sinon le client
    # frontend généré ment sur le type (même raison que ``device``/``parent``).
    body_view = serializers.ChoiceField(
        choices=SetupChannel.BodyView.choices, required=False, allow_null=True, default=None
    )
    position_note = serializers.CharField(required=False, allow_blank=True, default="")
    inter_electrode_distance_mm = serializers.IntegerField(
        min_value=1, required=False, allow_null=True, default=None
    )
    skin_prep_done = serializers.BooleanField(required=False, allow_null=True, default=None)
    photo = serializers.FileField(required=False, allow_null=True, default=None)

    def validate_photo(self, value):
        check_photo_limits(value)
        return value


def _validate_channel_entries(value: list) -> list:
    """Un même canal de capteur ne peut pas apparaître deux fois dans un setup."""
    seen: set = set()
    for entry in value:
        key = (entry["device"].pk if entry["device"] is not None else None, entry["channel_id"])
        if key in seen:
            raise serializers.ValidationError(
                "Un même canal de capteur ne peut apparaître qu'une fois dans le setup."
            )
        seen.add(key)
    return value


class SetChannelsSerializer(serializers.Serializer):
    """Remplacement de la liste des canaux d'un setup (``PUT .../channels/``).

    ``channels`` est la liste COMPLÈTE : les canaux existants sont supprimés et
    les nouveaux créés atomiquement en service. Une liste vide est autorisée
    (setup sans canal déclaré). Les doublons ``(device, channel_id)`` sont
    refusés ici ; le niveau de détail effectif est recalculé ensuite en service
    (forcé à ``simple`` si aucun champ détaillé n'est renseigné).
    """

    channels = SetupChannelInputSerializer(many=True, required=False, default=list)

    def validate_channels(self, value: list) -> list:
        return _validate_channel_entries(value)


class CalibrationSerializer(serializers.ModelSerializer):
    """Calibration (lecture) ; ``applicable`` est calculé pour le moment courant.

    Rattachée à une version PRÉCISE d'un setup : les références ``setup`` et
    ``setup_channel`` sont compactes (le lecteur a déjà accès au setup lui-même
    — même règle d'accès, scope ``setups:read`` sur le profil rattaché).
    """

    athlete = AthleteReferenceSerializer(read_only=True)
    setup = SetupReferenceSerializer(read_only=True)
    setup_channel = SetupChannelReferenceSerializer(read_only=True)
    applicable = serializers.SerializerMethodField()

    class Meta:
        model = Calibration
        fields = (
            "id",
            "athlete",
            "setup",
            "setup_channel",
            "type",
            "values",
            "algorithm_version",
            "valid_from",
            "valid_until",
            "invalidated_at",
            "invalidation_reason",
            "applicable",
            "created_at",
            "updated_at",
        )
        read_only_fields = fields

    def get_applicable(self, obj) -> bool:
        return obj.is_applicable


class InvalidateCalibrationSerializer(serializers.Serializer):
    """Invalidation d'une calibration (``POST /calibrations/{id}/invalidate/``).

    ``reason`` est optionnel mais recommandé ; l'invalidation est irréversible
    côté API (pas de réactivation : on crée une nouvelle calibration).
    """

    reason = serializers.CharField(max_length=300, required=False, allow_blank=True, default="")


class PlacementGuideSerializer(serializers.ModelSerializer):
    """Guide de placement d'un muscle (lecture) ; l'image est servie en URL
    relative via ``default_storage`` (jamais de bytes bruts)."""

    muscle = MuscleReferenceSerializer(read_only=True)
    image = serializers.FileField(read_only=True, use_url=False)

    class Meta:
        model = PlacementGuide
        fields = ("id", "muscle", "title", "instructions", "reference", "image")
        read_only_fields = fields


class SetupComparisonSerializer(serializers.Serializer):
    """Comparabilité de deux setups (réponse de ``GET /setups/compare/``).

    ``level`` est l'un de ``identical`` / ``equivalent`` / ``approximate`` /
    ``different`` / ``unknown`` ; ``reasons`` sont des chaînes stables et
    lisibles, réutilisables telles quelles par l'IA (cf.
    ``services.compare_setups``).
    """

    level = serializers.ChoiceField(
        choices=["identical", "equivalent", "approximate", "different", "unknown"]
    )
    reasons = serializers.ListField(child=serializers.CharField())


class OptionalBooleanQueryField(serializers.BooleanField):
    """Booléen de paramètre de requête à trois états (absent / ``true`` / ``false``).

    DRF traite une entrée HTML (le ``QueryDict`` de ``request.query_params``)
    comme un formulaire : un champ booléen MANQUANT y est interprété comme
    ``False`` (comportement « case à cocher décochée » — ``default_empty_html``).
    Pour un filtre optionnel, l'absence du paramètre doit rester ABSENTE (pas de
    filtre), pas être confondue avec ``false`` explicit ; d'où ce surclassement
    qui renvoie le sentinelle ``empty`` à la place de ``False``.
    """

    default_empty_html = empty


class CompareSetupsQuerySerializer(serializers.Serializer):
    """Paramètres de requête de ``GET /setups/compare/?a={id}&b={id}``."""

    a = serializers.UUIDField()
    b = serializers.UUIDField()


class AthleteCalibrationsQuerySerializer(serializers.Serializer):
    """Filtres optionnels de ``GET /athletes/{id}/calibrations/``.

    - ``setup`` : uuid d'une version précise du setup ;
    - ``type`` : ``mvc`` ou ``rest_baseline`` ;
    - ``applicable`` : ``true``/``false`` — non invalidée et non expirée (la
      condition « rattachée au setup de la séance » relève du service
      ``applicable_calibrations``, pas d'un filtre de liste). Absent = pas de
      filtre (cf. ``OptionalBooleanQueryField`` : l'absence ne devient pas
      ``False`` comme le ferait un booléen DRF standard sur une entrée HTML).
    """

    setup = serializers.UUIDField(required=False)
    type = serializers.ChoiceField(choices=Calibration.Type.choices, required=False)
    applicable = OptionalBooleanQueryField(required=False)
