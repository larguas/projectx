"""Vues de la feature 03 (app ``athletes``).

- ``GET /api/v1/athletes/`` : profils visibles par l'utilisateur (le sien +
  ceux couverts par un grant actif, cf. ``core.access.granted_athletes``) ;
  côté coach, cette liste ne contient donc QUE les sportifs autorisés ;
- ``POST /api/v1/athletes/`` : création à la demande du profil de
  l'utilisateur connecté (pas à l'inscription) ;
- ``GET/PATCH /api/v1/athletes/{id}/`` : détail visible selon
  ``core.access.can_see_athlete`` (404 sinon — l'existence n'est pas révélée),
  mise à jour réservée au propriétaire ;
- ``GET /api/v1/athletes/{id}/summary/?period=&metric=`` (F13) : synthèse du
  tableau de bord — compteurs de fenêtres glissantes, durée cumulée, séances à
  examiner et tendance par séance, sémantique identique à l'agrégation frontend
  (``aggregate.ts``), calculée côté serveur.

Audit : toute lecture par un non-propriétaire (coach ou membre d'équipe)
émet un événement (``athlete.viewed`` / ``athlete.listed``) via
``apps.audit.services.record_event`` ; la metadata ne contient que des
compteurs, aucune donnée personnelle.
"""

from drf_spectacular.utils import OpenApiParameter, OpenApiTypes, extend_schema
from rest_framework import exceptions, generics, permissions, status
from rest_framework.response import Response

from apps.athletes import serializers, services
from apps.audit.services import record_event
from core import access
from core.exceptions import error_response
from core.pagination import apply_sorting, sorting_query_parameters

_ERROR_STATUS = {
    "forbidden": status.HTTP_403_FORBIDDEN,
    "conflict": status.HTTP_409_CONFLICT,
}


def _service_error(exc: services.AthletesServiceError) -> Response:
    return error_response(_ERROR_STATUS[exc.code], code=exc.code, message=exc.message)


class AthleteListView(generics.ListCreateAPIView):
    """Liste des sportifs visibles + création du propre profil."""

    permission_classes = [permissions.IsAuthenticated]
    serializer_class = serializers.AthleteProfileSerializer
    filterset_fields = ("sport", "sex")
    # Champs triables de la liste (``sort_by``) : ``display_name`` est dérivé
    # du compte utilisateur (nom, prénom) — d'où le chemin sur deux colonnes ;
    # les valeurs NULL sont toujours en fin de liste (cf.
    # ``core.pagination.apply_sorting``).
    SORTABLE_FIELDS = {
        "display_name": ("user__last_name", "user__first_name"),
        "sport": "sport",
        "created_at": "created_at",
    }

    @extend_schema(parameters=sorting_query_parameters(SORTABLE_FIELDS))
    def get(self, request, *args, **kwargs):
        return super().get(request, *args, **kwargs)

    def get_queryset(self):
        # ``select_related("user")`` : le sérialiseur lit le compte (email, nom
        # d'affichage) et le tri par ``display_name`` joint la table users.
        queryset = access.granted_athletes(self.request.user).select_related("user")
        return apply_sorting(queryset, self.request, self.SORTABLE_FIELDS)

    def list(self, request, *args, **kwargs):
        queryset = self.filter_queryset(self.get_queryset())
        granted_count = queryset.exclude(user=request.user).count()
        if granted_count:
            record_event(
                request.user,
                "athlete.listed",
                None,
                metadata={"granted_athletes": granted_count},
                request=request,
            )
        return super().list(request, *args, **kwargs)

    def create(self, request, *args, **kwargs):
        serializer = serializers.CreateAthleteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            profile = services.create_own_profile(request.user, serializer.validated_data)
        except services.AthletesServiceError as exc:
            return _service_error(exc)
        output = serializers.AthleteProfileSerializer(profile, context={"request": request})
        return Response(output.data, status=status.HTTP_201_CREATED)


class AthleteDetailView(generics.RetrieveUpdateAPIView):
    """Détail d'un profil sportif visible + mise à jour par le propriétaire."""

    permission_classes = [permissions.IsAuthenticated]
    serializer_class = serializers.AthleteProfileSerializer

    def get_object(self):
        from apps.athletes.models import AthleteProfile

        profile = AthleteProfile.objects.filter(pk=self.kwargs["pk"]).first()
        if profile is None or not access.can_see_athlete(self.request.user, profile):
            raise exceptions.NotFound("Profil introuvable.")
        return profile

    def retrieve(self, request, *args, **kwargs):
        instance = self.get_object()
        if instance.user_id != request.user.pk:
            record_event(
                request.user, "athlete.viewed", instance, athlete=instance, request=request
            )
        return super().retrieve(request, *args, **kwargs)

    def partial_update(self, request, *args, **kwargs):
        instance = self.get_object()
        serializer = self.get_serializer(instance, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        try:
            profile = services.update_own_profile(request.user, instance, serializer.validated_data)
        except services.AthletesServiceError as exc:
            return _service_error(exc)
        output = serializers.AthleteProfileSerializer(profile, context={"request": request})
        return Response(output.data)


class AthleteSummaryView(generics.GenericAPIView):
    """Synthèse du tableau de bord d'un sportif (F13).

    Lecture seule : compteurs des fenêtres glissantes 7/30/90 jours (+ fenêtres
    précédentes), durée cumulée, dernière séance, séances à examiner (échouées
    ou avec avertissements), activité quotidienne sur 14 jours, heatmap
    annuelle sur 365 jours, tendance par séance sur la fenêtre demandée et
    agrégats par muscle/zone — même sémantique
    que l'agrégation frontend (``aggregate.ts``), calculée côté serveur.
    ``period`` : week (7 j) / month (30 j, défaut) / quarter (90 j) ;
    ``metric`` : un des indicateurs d'analyse (défaut ``rms``) ; ``zone`` : code
    d'un groupe musculaire filtrant la tendance (optionnel) — valeur inconnue :
    400 au format d'erreur unique.

    Visibilité selon ``core.access.can_see_athlete`` (404 sinon — l'existence
    n'est pas révélée) ; une lecture par un non-propriétaire émet un événement
    d'audit (``athlete.viewed``), comme le détail du profil.
    """

    permission_classes = [permissions.IsAuthenticated]
    serializer_class = serializers.AthleteSummarySerializer
    http_method_names = ["get"]

    @extend_schema(
        operation_id="athletes_summary",
        summary="Synthèse du tableau de bord d'un sportif (F13).",
        description=(
            "Agrégations calculées côté serveur, sémantique identique à l'agrégation "
            "frontend : compteurs des fenêtres glissantes 7/30/90 jours, durée cumulée, "
            "dernière séance, séances à examiner (échouées ou avec avertissements), "
            "activité quotidienne (14 jours) et heatmap annuelle (365 jours UTC, "
            "séances terminées démarrées chaque jour + durée), et tendance par séance "
            "terminée de la fenêtre (moyenne des canaux du run "
            "courant pour l'indicateur demandé ; les séances sans valeur calculable "
            "n'apparaissent pas)."
        ),
        parameters=[
            OpenApiParameter(
                "period",
                OpenApiTypes.STR,
                required=False,
                enum=list(services.DASHBOARD_PERIODS),
                description="Fenêtre glissante : week (7 j), month (30 j) ou quarter (90 j). Défaut : month.",
            ),
            OpenApiParameter(
                "metric",
                OpenApiTypes.STR,
                required=False,
                enum=list(services.DASHBOARD_METRICS),
                description="Indicateur de la tendance (mêmes identifiants que les résultats d'analyse). Défaut : rms.",
            ),
            OpenApiParameter(
                "zone",
                OpenApiTypes.STR,
                required=False,
                description=(
                    "Code d'un groupe musculaire (``MuscleGroup.code``) : la tendance ne compte "
                    "alors que les canaux de ce groupe. Valeur inconnue : 400."
                ),
            ),
        ],
        responses={status.HTTP_200_OK: serializers.AthleteSummarySerializer},
    )
    def get(self, request, *args, **kwargs):
        from apps.athletes.models import AthleteProfile

        profile = AthleteProfile.objects.filter(pk=kwargs["athlete_pk"]).first()
        if profile is None or not access.can_see_athlete(request.user, profile):
            raise exceptions.NotFound("Profil introuvable.")
        if profile.user_id != request.user.pk:
            record_event(request.user, "athlete.viewed", profile, athlete=profile, request=request)

        period = request.query_params.get("period") or "month"
        metric = request.query_params.get("metric") or "rms"
        zone = request.query_params.get("zone") or None
        if period not in services.DASHBOARD_PERIODS:
            return error_response(
                status.HTTP_400_BAD_REQUEST,
                code="validation_error",
                message=(
                    f"Période invalide : {period!r}. "
                    f"Valeurs autorisées : {', '.join(services.DASHBOARD_PERIODS)}."
                ),
            )
        if metric not in services.DASHBOARD_METRICS:
            return error_response(
                status.HTTP_400_BAD_REQUEST,
                code="validation_error",
                message=(
                    f"Indicateur inconnu : {metric!r}. "
                    f"Valeurs autorisées : {', '.join(services.DASHBOARD_METRICS)}."
                ),
            )
        if zone is not None:
            from apps.exercises.models import MuscleGroup

            zone_codes = sorted(MuscleGroup.objects.values_list("code", flat=True))
            if zone not in zone_codes:
                return error_response(
                    status.HTTP_400_BAD_REQUEST,
                    code="validation_error",
                    message=(
                        f"Zone inconnue : {zone!r}. Valeurs autorisées : {', '.join(zone_codes)}."
                    ),
                )

        data = services.get_dashboard_summary(
            profile, services.DASHBOARD_PERIODS[period], metric, zone
        )
        output = self.get_serializer(data)
        return Response(output.data)
