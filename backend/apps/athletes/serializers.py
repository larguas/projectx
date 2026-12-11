"""Sérialiseurs de la feature 03 (app ``athletes``).

L'email du propriétaire n'est exposé qu'à ce dernier : un coach ou une équipe
qui voient le profil d'un sportif via un grant actif ne reçoivent pas son
adresse email (donnée personnelle, cf. règle « données privées par défaut »).

En revanche ``display_name`` (« Prénom Nom » dérivé du compte utilisateur) est
visible par tous ceux qui peuvent voir le profil : c'est une donnée moins
sensible que l'email, et elle permet au frontend de désigner les profils
partagés (sélecteur d'athlète actif) sans repli sur le sport ou l'ID tronqué.
La photo de profil (identité visuelle de l'utilisateur) suit la même règle :
visible par tous ceux qui peuvent voir le profil.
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
    photo = serializers.SerializerMethodField()

    class Meta:
        model = AthleteProfile
        fields = (
            "id",
            "email",
            "display_name",
            "photo",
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
        read_only_fields = ("id", "email", "display_name", "photo", "created_at", "updated_at")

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

    def get_photo(self, obj) -> str | None:
        """URL de la photo de profil du compte owner (``/media/...``) ; ``None`` si absente.

        Visible par tous ceux qui voient le profil — identité visuelle, même
        règle que ``display_name`` (donnée moins sensible que l'email).
        """
        user = obj.user
        if not user or not user.photo:
            return None
        return f"/media/{str(user.photo.name).lstrip('/')}"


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
    ``zone`` échoit le paramètre de filtre éventuel (code du groupe musculaire,
    ``null`` si absent) — quand il est fourni, seuls les canaux du groupe
    comptent dans les points.
    """

    period_days = serializers.IntegerField()
    metric = serializers.CharField()
    points = AthleteSummaryTrendPointSerializer(many=True)
    caveats = serializers.ListField(child=serializers.CharField())
    zone = serializers.CharField(allow_null=True)


class AthleteSummarySessionsSerializer(serializers.Serializer):
    """Bloc ``sessions`` : compteurs de fenêtres glissantes + séances à examiner.

    ``total_duration_s`` est ``null`` si aucune séance n'est mesurable (début ET
    fin présents, durée ≥ 0) ; ``last_session`` et chaque ligne de ``attention``
    utilisent EXACTEMENT le sérialiseur des lignes de liste des séances
    (``GET /api/v1/sessions/``). ``previous_7d_count`` / ``previous_30d_count`` :
    mêmes compteurs sur les fenêtres PRÉCÉDENTES de même longueur (séances
    terminées uniquement — comparaison période sur période).
    """

    count_7d = serializers.IntegerField()
    count_30d = serializers.IntegerField()
    count_90d = serializers.IntegerField()
    total_duration_s = serializers.FloatField(allow_null=True)
    last_session = SessionListSerializer(allow_null=True)
    attention_count = serializers.IntegerField()
    completed_count = serializers.IntegerField()
    attention = SessionListSerializer(many=True)
    previous_7d_count = serializers.IntegerField()
    previous_30d_count = serializers.IntegerField()


class AthleteSummaryDailyActivityDaySerializer(serializers.Serializer):
    """Un jour d'activité : séances terminées démarrées ce jour-là (UTC)."""

    date = serializers.DateField()
    session_count = serializers.IntegerField()
    duration_s = serializers.FloatField()


class AthleteSummaryDailyActivitySerializer(serializers.Serializer):
    """Bloc ``daily_activity`` : 14 jours UTC les plus récents.

    Toujours 14 entrées, du plus ancien au plus récent (jours vides à zéro) ;
    ``duration_s`` est la somme des durées mesurables du jour (0.0 si aucune).
    """

    days = AthleteSummaryDailyActivityDaySerializer(many=True)


class AthleteSummaryHeatmapDaySerializer(serializers.Serializer):
    """Un jour de la heatmap annuelle : séances terminées démarrées ce jour-là (UTC).

    Même forme que ``daily_activity.days[]`` — même sémantique, fenêtre de
    365 jours (grille annuelle du tableau de bord).
    """

    date = serializers.DateField()
    session_count = serializers.IntegerField()
    duration_s = serializers.FloatField()


class AthleteSummaryHeatmapSerializer(serializers.Serializer):
    """Bloc ``heatmap`` : 365 jours UTC les plus récents (grille annuelle).

    Toujours 365 entrées, du plus ancien au plus récent (jours vides à zéro) ;
    fenêtre FIXE indépendante de ``period`` / ``metric`` (comme ``daily_activity``
    et ``muscles``). ``duration_s`` : somme des durées mesurables du jour
    (0.0 si aucune).
    """

    days = AthleteSummaryHeatmapDaySerializer(many=True)


class AthleteSummaryMuscleGroupSerializer(serializers.Serializer):
    """Agrégat d'un groupe musculaire sur la fenêtre fixe du bloc muscles.

    ``value`` : moyenne des résultats de portée window (rms) des canaux du
    groupe ; ``trend`` : valeur par séance (moyenne des canaux de la séance),
    même shape que ``trend.points`` — tri chronologique croissant.
    """

    code = serializers.CharField()
    name = serializers.CharField()
    body_region = serializers.CharField()
    value = serializers.FloatField()
    session_count = serializers.IntegerField()
    trend = AthleteSummaryTrendPointSerializer(many=True)


class AthleteSummaryMuscleSidesSerializer(serializers.Serializer):
    """Moyennes par côté — ``null`` si le côté n'a pas été mesuré.

    Les muscles médians (côté « na ») ont donc {left: null, right: null} mais
    une ``value`` renseignée sur le muscle parent.
    """

    left = serializers.FloatField(allow_null=True)
    right = serializers.FloatField(allow_null=True)


class AthleteSummaryMuscleSerializer(serializers.Serializer):
    """Agrégat d'un muscle : valeur, moyennes par côté et asymétrie G/D.

    ``asymmetry_pct`` = |L−R|/max(L,R)*100 arrondi à 1 décimale (``null`` sauf
    si les deux côtés sont mesurés). Valeurs brutes — le frontend formate.
    """

    code = serializers.CharField()
    name = serializers.CharField()
    group_code = serializers.CharField()
    group_name = serializers.CharField()
    body_region = serializers.CharField()
    value = serializers.FloatField()
    sides = AthleteSummaryMuscleSidesSerializer()
    asymmetry_pct = serializers.FloatField(allow_null=True)


class AthleteSummaryMusclesSerializer(serializers.Serializer):
    """Bloc ``muscles`` : agrégats par groupe/muscle (fenêtre 30 j, rms — fixes).

    Indépendants de ``period`` / ``metric`` (comme le bloc sessions) ; seuls les
    groupes/muscles ayant ≥1 canal mesuré avec run réussi dans la fenêtre
    apparaissent, triés par ``value`` décroissant. ``caveats`` : union des
    réserves des runs utilisés (même source que ``trend.caveats``).
    """

    period_days = serializers.IntegerField()
    metric = serializers.CharField()
    groups = AthleteSummaryMuscleGroupSerializer(many=True)
    muscles = AthleteSummaryMuscleSerializer(many=True)
    caveats = serializers.ListField(child=serializers.CharField())


class AthleteSummarySerializer(serializers.Serializer):
    """Réponse de ``GET /api/v1/athletes/{id}/summary/`` (F13).

    Agrégations calculées côté serveur, sémantique identique à l'agrégation
    frontend (``aggregate.ts``) : compteurs 7/30/90 jours (+ fenêtres
    précédentes), durée cumulée, dernière séance, séances à examiner, activité
    quotidienne sur 14 jours, heatmap annuelle sur 365 jours, tendance par
    séance sur la fenêtre et agrégats par muscle/zone corporelle (fenêtre
    fixe 30 j / rms).
    """

    athlete = SessionsAthleteReferenceSerializer()
    sessions = AthleteSummarySessionsSerializer()
    daily_activity = AthleteSummaryDailyActivitySerializer()
    heatmap = AthleteSummaryHeatmapSerializer()
    trend = AthleteSummaryTrendSerializer()
    muscles = AthleteSummaryMusclesSerializer()
