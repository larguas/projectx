"""Sérialiseurs de la feature 03 (app ``athletes``).

L'email du propriétaire n'est exposé qu'à ce dernier : un coach ou une équipe
qui voient le profil d'un sportif via un grant actif ne reçoivent pas son
adresse email (donnée personnelle, cf. règle « données privées par défaut »).

En revanche ``display_name`` (« Prénom Nom » dérivé du compte utilisateur) est
visible par tous ceux qui peuvent voir le profil : c'est une donnée moins
sensible que l'email, et elle permet au frontend de désigner les profils
partagés (sélecteur d'athlète actif) sans repli sur le sport ou l'ID tronqué.
"""

from rest_framework import serializers

from apps.athletes.models import AthleteProfile
from apps.sessions.serializers import SessionListSerializer, SessionsAthleteReferenceSerializer


class AthleteProfileSerializer(serializers.ModelSerializer):
    """Profil sportif.

    ``email`` est uniquement renseigné pour le propriétaire (jamais exposé via
    un grant). ``display_name`` — « Prénom Nom » dérivé du compte utilisateur —
    est en revanche visible par tous ceux qui peuvent voir le profil : donnée
    moins sensible que l'email, elle sert de libellé d'affichage aux profils
    partagés (le frontend ne doit plus retomber sur le sport ou l'ID tronqué).
    """

    email = serializers.SerializerMethodField()
    display_name = serializers.SerializerMethodField()

    class Meta:
        model = AthleteProfile
        fields = (
            "id",
            "email",
            "display_name",
            "date_of_birth",
            "sex",
            "height_cm",
            "weight_kg",
            "dominant_side",
            "sport",
            "notes",
            "created_at",
            "updated_at",
        )
        read_only_fields = ("id", "email", "display_name", "created_at", "updated_at")

    def get_email(self, obj) -> str | None:
        request = self.context.get("request")
        if request is not None and getattr(request.user, "pk", None) == obj.user_id:
            return obj.user.email
        return None

    def get_display_name(self, obj) -> str | None:
        """« Prénom Nom » du propriétaire (strip, une espace) ; ``None`` si vide.

        Visible par tous ceux qui voient le profil (propriétaire ET coach ou
        équipe via grant actif) : champ moins sensible que l'email.
        """
        parts = [part.strip() for part in (obj.user.first_name, obj.user.last_name)]
        name = " ".join(part for part in parts if part)
        return name or None


class CreateAthleteSerializer(serializers.Serializer):
    """Création à la demande du profil sportif de l'utilisateur connecté."""

    date_of_birth = serializers.DateField()
    sex = serializers.ChoiceField(
        choices=AthleteProfile.Sex.choices, required=False, allow_blank=True
    )
    height_cm = serializers.IntegerField(
        min_value=1, max_value=300, required=False, allow_null=True
    )
    weight_kg = serializers.IntegerField(
        min_value=1, max_value=500, required=False, allow_null=True
    )
    dominant_side = serializers.ChoiceField(
        choices=AthleteProfile.DominantSide.choices, required=False, allow_blank=True
    )
    sport = serializers.CharField(max_length=100, required=False, allow_blank=True)
    notes = serializers.CharField(required=False, allow_blank=True)

    def validate_date_of_birth(self, value):
        from django.utils import timezone

        if value > timezone.now().date():
            raise serializers.ValidationError("La date de naissance ne peut pas être future.")
        return value


# --- Synthèse du tableau de bord (F13) ------------------------------------------


class AthleteSummaryTrendPointSerializer(serializers.Serializer):
    """Un point de tendance : séance terminée avec une valeur calculable."""

    session_id = serializers.UUIDField()
    date = serializers.DateTimeField()
    value = serializers.FloatField()


class AthleteSummaryTrendSerializer(serializers.Serializer):
    """Bloc ``trend`` : un point par séance analysée de la fenêtre + réserves.

    Les séances sans run réussi ou sans valeur pour l'indicateur n'apparaissent
    pas (pas de point à 0 ni null) ; ``caveats`` est l'union dédoublonnée des
    réserves backend des runs courants (conditions de comparabilité).
    """

    period_days = serializers.IntegerField()
    metric = serializers.CharField()
    points = AthleteSummaryTrendPointSerializer(many=True)
    caveats = serializers.ListField(child=serializers.CharField())


class AthleteSummarySessionsSerializer(serializers.Serializer):
    """Bloc ``sessions`` : compteurs de fenêtres glissantes + séances à examiner.

    ``total_duration_s`` est ``null`` si aucune séance n'est mesurable (début ET
    fin présents, durée ≥ 0) ; ``last_session`` et chaque ligne de ``attention``
    utilisent EXACTEMENT le sérialiseur des lignes de liste des séances
    (``GET /api/v1/sessions/``).
    """

    count_7d = serializers.IntegerField()
    count_30d = serializers.IntegerField()
    count_90d = serializers.IntegerField()
    total_duration_s = serializers.FloatField(allow_null=True)
    last_session = SessionListSerializer(allow_null=True)
    attention_count = serializers.IntegerField()
    completed_count = serializers.IntegerField()
    attention = SessionListSerializer(many=True)


class AthleteSummarySerializer(serializers.Serializer):
    """Réponse de ``GET /api/v1/athletes/{id}/summary/`` (F13).

    Agrégations calculées côté serveur, sémantique identique à l'agrégation
    frontend (``aggregate.ts``) : compteurs 7/30/90 jours, durée cumulée,
    dernière séance, séances à examiner et tendance par séance sur la fenêtre.
    """

    athlete = SessionsAthleteReferenceSerializer()
    sessions = AthleteSummarySessionsSerializer()
    trend = AthleteSummaryTrendSerializer()
