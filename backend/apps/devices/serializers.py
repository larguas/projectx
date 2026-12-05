"""Sérialiseurs de la feature 04 (app ``devices``).

L'email du propriétaire n'est exposé qu'à ce dernier : un coach qui voit les
capteurs d'un sportif via un grant actif ne reçoit pas son adresse email
(donnée personnelle, cf. règle « données privées par défaut »).

Sur un capteur, seuls ``name``, ``firmware_version`` et
``calibration_defaults`` sont modifiables (PATCH, par le propriétaire) :
- ``device_model`` / ``serial_number`` forment l'identité du matériel ;
- ``status`` gère la désactivation logique (DELETE) et n'est pas réactivable
  via l'API (réactivation éventuelle en admin).
"""

from drf_spectacular.utils import extend_schema_field
from rest_framework import serializers

from apps.agent.registry import get_registry
from apps.devices.models import Device, DeviceModel


class DeviceModelSerializer(serializers.ModelSerializer):
    """Entrée du catalogue des modèles (lecture seule pour les utilisateurs)."""

    class Meta:
        model = DeviceModel
        fields = (
            "id",
            "manufacturer",
            "name",
            "temporary",
            "protocol_version",
            "connection_types",
            "capabilities",
        )
        read_only_fields = fields


class DeviceQualitySerializer(serializers.Serializer):
    """Qualité d'acquisition transmise par le relay (null si aucun).

    La forme est celle envoyée par le relay sur le battement ``agent.status``
    (P19) : ``{frames, samples, rate_hz}``.
    """

    frames = serializers.IntegerField(allow_null=True)
    samples = serializers.IntegerField(allow_null=True)
    rate_hz = serializers.FloatField(allow_null=True)


class DeviceAcquisitionSerializer(serializers.Serializer):
    """État d'acquisition du capteur (null si aucune acquisition en cours)."""

    state = serializers.CharField()
    session_id = serializers.CharField(allow_null=True)
    quality = DeviceQualitySerializer(allow_null=True)


class DeviceSerializer(serializers.ModelSerializer):
    """Capteur ; ``owner_email`` est uniquement renseigné pour le propriétaire."""

    owner_email = serializers.SerializerMethodField()
    device_model = DeviceModelSerializer(read_only=True)

    connected = serializers.SerializerMethodField()
    battery_level = serializers.SerializerMethodField()
    acquisition = serializers.SerializerMethodField()

    class Meta:
        model = Device
        fields = (
            "id",
            "owner_email",
            "device_model",
            "serial_number",
            "name",
            "firmware_version",
            "status",
            "last_seen_at",
            "calibration_defaults",
            "created_at",
            "updated_at",
            "connected",
            "battery_level",
            "acquisition",
        )
        read_only_fields = (
            "id",
            "owner_email",
            "device_model",
            "serial_number",
            "status",
            "last_seen_at",
            "created_at",
            "updated_at",
            "connected",
            "battery_level",
            "acquisition",
        )

    def get_owner_email(self, obj) -> str | None:
        request = self.context.get("request")
        if request is not None and getattr(request.user, "pk", None) == obj.owner_id:
            return obj.owner.email
        return None

    def _state(self, obj):
        from datetime import datetime

        st = get_registry().get_device(str(obj.id))
        if st is None:
            return None
        if not st.is_connected(datetime.now()):
            return None
        return st

    @extend_schema_field(serializers.BooleanField)
    def get_connected(self, obj) -> bool:
        return self._state(obj) is not None

    @extend_schema_field(serializers.IntegerField(allow_null=True))
    def get_battery_level(self, obj):
        st = self._state(obj)
        return st.battery_level if st else None

    @extend_schema_field(DeviceAcquisitionSerializer(allow_null=True))
    def get_acquisition(self, obj):
        """État d'acquisition du capteur (null si rien)."""
        st = self._state(obj)
        if st is None:
            return None
        acquisition = st.acquisition_state
        if acquisition is None:
            return None
        return {
            "state": acquisition,
            "session_id": str(st.session_id) if st.session_id else None,
            "quality": st.quality,
        }


class CreateDeviceSerializer(serializers.Serializer):
    """Création d'un capteur pour l'utilisateur connecté."""

    device_model = serializers.PrimaryKeyRelatedField(queryset=DeviceModel.objects.all())
    serial_number = serializers.CharField(
        max_length=100,
        required=False,
        allow_blank=True,
        default="",
        help_text=(
            "Requis pour un modèle non temporaire ; optionnel (jamais inventé) "
            "pour un modèle temporaire marqué ``temporary``."
        ),
    )
    name = serializers.CharField(max_length=200, required=False, allow_blank=True, default="")
    firmware_version = serializers.CharField(
        max_length=50, required=False, allow_blank=True, default=""
    )
    calibration_defaults = serializers.JSONField(required=False, default=dict)

    def validate(self, attrs):
        """Séries exigées pour les modèles non temporaires ; modèles temporaires sans série."""
        model = attrs.get("device_model")
        serial = (attrs.get("serial_number") or "").strip()
        if serial:
            attrs["serial_number"] = serial
            return attrs
        if model is not None and model.temporary:
            # Modèle temporaire (P08) : aucune série n'est inventée.
            attrs["serial_number"] = None
            return attrs
        raise serializers.ValidationError({"serial_number": "Ce modèle exige un numéro de série."})
