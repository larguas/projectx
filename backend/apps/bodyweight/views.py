"""Vues de la feature 15 (app ``bodyweight`` : suivi du poids de corps).

Routes imbriquées sous le sportif, montées dans ``apps/athletes/urls.py``
(même motif que ``setups/current/`` ou ``progress/``) :

- ``GET/POST /api/v1/athletes/{athlete_pk}/body-weight/`` : liste paginée
  (filtres ``from`` / ``to`` sur ``measured_on``) + creation ;
- ``GET/PATCH/DELETE /api/v1/athletes/{athlete_pk}/body-weight/{pk}/`` :
  détail / modification / suppression d'une pesée ;
- ``GET/PUT /api/v1/athletes/{athlete_pk}/body-weight/plan/`` : plan de suivi
  (objectif, fréquence de logging, rappels) ;
- ``GET /api/v1/athletes/{athlete_pk}/body-weight/progress/`` : synthèse de
  progression (poids courant, écart à l'objectif, tendance hebdomadaire,
  série de points, état du check-in).

Accès : STRICTEMENT réservé au propriétaire du profil sportif (donnée
sensible — pas de grant). Un profil inconnu OU appartenant à un autre
utilisateur renvoie 404 (l'existence n'est jamais révélée, même motif que
``notifications``).
"""

from datetime import date as date_type

from drf_spectacular.utils import OpenApiParameter, OpenApiTypes, extend_schema
from rest_framework import exceptions, generics, permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.bodyweight import serializers, services
from apps.bodyweight.models import WeightEntry
from core.exceptions import error_response

_ERROR_STATUS = {
    "validation_error": status.HTTP_400_BAD_REQUEST,
    "entry_exists": status.HTTP_409_CONFLICT,
}


def _service_error(exc: services.BodyWeightServiceError) -> Response:
    return error_response(
        _ERROR_STATUS.get(exc.code, status.HTTP_400_BAD_REQUEST),
        code=exc.code,
        message=exc.message,
    )


def _owned_profile(request, athlete_pk):
    """Profil sportif du propriétaire uniquement (404 sinon — pas de fuite)."""
    from apps.athletes.models import AthleteProfile

    profile = AthleteProfile.objects.filter(pk=athlete_pk).first()
    if profile is None or profile.user_id != request.user.pk:
        raise exceptions.NotFound("Profil introuvable.")
    return profile


class BodyWeightEntryListView(generics.ListCreateAPIView):
    """Liste paginée des pesées d'un sportif + création d'une pesée."""

    permission_classes = [permissions.IsAuthenticated]
    serializer_class = serializers.WeightEntrySerializer
    # Le queryset réel dépend de l'URL (``athlete_pk``) — déclaré vide pour
    # drf-spectacular (même motif que ``notifications.views``).
    queryset = WeightEntry.objects.none()

    def get_serializer_class(self):
        if self.request.method == "POST":
            return serializers.WeightEntryCreateSerializer
        return serializers.WeightEntrySerializer

    def get_queryset(self):
        profile = _owned_profile(self.request, self.kwargs["athlete_pk"])
        queryset = WeightEntry.objects.filter(athlete=profile)
        for param, lookup in (("from", "measured_on__gte"), ("to", "measured_on__lte")):
            raw = self.request.query_params.get(param)
            if raw:
                queryset = queryset.filter(**{lookup: date_type.fromisoformat(raw)})
        return queryset.order_by("-measured_on", "-created_at")

    @extend_schema(
        operation_id="bodyweight_entries_list",
        summary="Liste paginée des pesées d'un sportif (feature 15).",
        parameters=[
            OpenApiParameter(
                "from",
                OpenApiTypes.DATE,
                required=False,
                description="Première date de pesée incluse (ISO AAAA-MM-JJ).",
            ),
            OpenApiParameter(
                "to",
                OpenApiTypes.DATE,
                required=False,
                description="Dernière date de pesée incluse (ISO AAAA-MM-JJ).",
            ),
        ],
    )
    def get(self, request, *args, **kwargs):
        for param in ("from", "to"):
            raw = request.query_params.get(param)
            if not raw:
                continue
            try:
                date_type.fromisoformat(raw)
            except ValueError:
                return error_response(
                    status.HTTP_400_BAD_REQUEST,
                    code="validation_error",
                    message=f"Paramètre « {param} » invalide : date ISO attendue (AAAA-MM-JJ).",
                )
        return super().get(request, *args, **kwargs)

    @extend_schema(
        operation_id="bodyweight_entries_create",
        summary="Enregistre une pesée (feature 15).",
        request=serializers.WeightEntryCreateSerializer,
        responses={status.HTTP_201_CREATED: serializers.WeightEntrySerializer},
    )
    def post(self, request, *args, **kwargs):
        profile = _owned_profile(request, self.kwargs["athlete_pk"])
        serializer = serializers.WeightEntryCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            entry = services.create_entry(
                profile,
                measured_on=serializer.validated_data.get("measured_on"),
                weight_kg=serializer.validated_data["weight_kg"],
                notes=serializer.validated_data.get("notes", ""),
            )
        except services.BodyWeightServiceError as exc:
            return _service_error(exc)
        output = serializers.WeightEntrySerializer(entry)
        return Response(output.data, status=status.HTTP_201_CREATED)


class BodyWeightEntryDetailView(generics.RetrieveUpdateDestroyAPIView):
    """Détail / modification / suppression d'une pesée du sportif."""

    permission_classes = [permissions.IsAuthenticated]
    serializer_class = serializers.WeightEntrySerializer

    def get_object(self):
        profile = _owned_profile(self.request, self.kwargs["athlete_pk"])
        entry = WeightEntry.objects.filter(pk=self.kwargs["pk"], athlete=profile).first()
        if entry is None:
            raise exceptions.NotFound("Pesée introuvable.")
        return entry

    @extend_schema(
        operation_id="bodyweight_entry_retrieve",
        summary="Détail d'une pesée (feature 15).",
        responses={status.HTTP_200_OK: serializers.WeightEntrySerializer},
    )
    def retrieve(self, request, *args, **kwargs):
        return super().retrieve(request, *args, **kwargs)

    @extend_schema(
        operation_id="bodyweight_entry_update",
        summary="Modifie une pesée (feature 15).",
        request=serializers.WeightEntryUpdateSerializer,
        responses={status.HTTP_200_OK: serializers.WeightEntrySerializer},
    )
    def patch(self, request, *args, **kwargs):
        entry = self.get_object()
        serializer = serializers.WeightEntryUpdateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            entry = services.update_entry(
                entry,
                measured_on=serializer.validated_data.get("measured_on"),
                weight_kg=serializer.validated_data.get("weight_kg"),
                notes=serializer.validated_data.get("notes"),
            )
        except services.BodyWeightServiceError as exc:
            return _service_error(exc)
        output = serializers.WeightEntrySerializer(entry)
        return Response(output.data)

    @extend_schema(
        operation_id="bodyweight_entry_delete",
        summary="Supprime une pesée (feature 15).",
        request=None,
    )
    def delete(self, request, *args, **kwargs):
        entry = self.get_object()
        services.delete_entry(entry)
        return Response(status=status.HTTP_204_NO_CONTENT)


class BodyWeightPlanView(APIView):
    """Plan de suivi pondéral (objectif, fréquence de logging, rappels)."""

    permission_classes = [permissions.IsAuthenticated]

    @extend_schema(
        operation_id="bodyweight_plan_get",
        summary="Plan de suivi pondéral d'un sportif (feature 15).",
        description=(
            "Plan effectif du sportif : défauts si jamais personnalisé "
            "(hebdomadaire, sans objectif, rappels activés). ``interval_days`` "
            "est la valeur calculée de la fréquence (en jours)."
        ),
        responses={status.HTTP_200_OK: serializers.WeightPlanSerializer},
    )
    def get(self, request, *args, **kwargs):
        profile = _owned_profile(request, self.kwargs["athlete_pk"])
        plan = services.get_plan(profile)
        return Response(serializers.WeightPlanSerializer(plan).data)

    @extend_schema(
        operation_id="bodyweight_plan_update",
        summary="Met à jour le plan de suivi pondéral (feature 15).",
        description=(
            "Applique les champs fournis (PUT tolérant : champs optionnels). "
            "``custom_interval_days`` est requis pour la fréquence « custom » "
            "(2 à 180 jours) et remis à ``None`` pour les fréquences prédéfinies."
        ),
        request=serializers.WeightPlanInputSerializer,
        responses={status.HTTP_200_OK: serializers.WeightPlanSerializer},
    )
    def put(self, request, *args, **kwargs):
        profile = _owned_profile(request, self.kwargs["athlete_pk"])
        serializer = serializers.WeightPlanInputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        plan = services.update_plan(profile, serializer.validated_data)
        return Response(serializers.WeightPlanSerializer(plan).data)


class BodyWeightProgressView(APIView):
    """Synthèse de progression du poids (graphique, objectifs, check-in)."""

    permission_classes = [permissions.IsAuthenticated]

    @extend_schema(
        operation_id="bodyweight_progress",
        summary="Progression du poids d'un sportif (feature 15).",
        description=(
            "Poids courant, objectif et écart (``distance_to_goal_kg`` = courant − "
            "objectif ; ``direction`` : lose / gain / maintain), tendance "
            "hebdomadaire par régression linéaire (kg et % par semaine, ``None`` "
            "sous deux pesées), série complète des points et état du check-in "
            "(pesée due selon la fréquence du plan)."
        ),
        responses={status.HTTP_200_OK: serializers.BodyWeightProgressSerializer},
    )
    def get(self, request, *args, **kwargs):
        profile = _owned_profile(request, self.kwargs["athlete_pk"])
        data = services.progress_summary(profile)
        return Response(serializers.BodyWeightProgressSerializer(data).data)
