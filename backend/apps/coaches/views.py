"""Vues de la feature 03 (app ``coaches``).

- ``GET /api/v1/coaches/`` : annuaire des coachs, consultable par tout
  utilisateur authentifié (un sportif doit pouvoir choisir à qui accorder
  l'accès) — filtrable par organisation ;
- ``POST /api/v1/coaches/`` : création à la demande du profil coach de
  l'utilisateur connecté (pas de nouveau compte) ;
- ``GET /api/v1/coaches/me/`` : propre profil coach de l'utilisateur
  connecté (404 s'il n'en a pas) ;
- ``GET/PATCH /api/v1/coaches/{id}/`` : détail + mise à jour par le
  propriétaire.

L'email n'est jamais exposé (donnée personnelle).
"""

import django_filters
from django.shortcuts import get_object_or_404
from drf_spectacular.utils import extend_schema
from rest_framework import generics, permissions, status
from rest_framework.response import Response

from apps.coaches import serializers, services
from apps.coaches.models import CoachProfile
from core.exceptions import error_response
from core.pagination import apply_sorting, sorting_query_parameters

_ERROR_STATUS = {
    "forbidden": status.HTTP_403_FORBIDDEN,
    "conflict": status.HTTP_409_CONFLICT,
    "subscription_required": status.HTTP_403_FORBIDDEN,
}


def _service_error(exc: services.CoachesServiceError) -> Response:
    return error_response(_ERROR_STATUS[exc.code], code=exc.code, message=exc.message)


class CoachFilter(django_filters.FilterSet):
    """Filtre de l'annuaire : organisation (insensible à la casse)."""

    organization_name = django_filters.CharFilter(
        field_name="organization_name", lookup_expr="icontains"
    )

    class Meta:
        model = CoachProfile
        fields = ("organization_name",)


class CoachListView(generics.ListCreateAPIView):
    """Annuaire des coachs + création du propre profil coach."""

    permission_classes = [permissions.IsAuthenticated]
    serializer_class = serializers.CoachProfileSerializer
    filterset_class = CoachFilter
    # Champs triables de la liste (``sort_by``) : ``is_owner`` est calculé par
    # le sérialiseur et n'est donc pas triable.
    SORTABLE_FIELDS = {
        "organization_name": "organization_name",
        "created_at": "created_at",
    }

    @extend_schema(parameters=sorting_query_parameters(SORTABLE_FIELDS))
    def get(self, request, *args, **kwargs):
        return super().get(request, *args, **kwargs)

    def get_queryset(self):
        queryset = CoachProfile.objects.select_related("user").all()
        return apply_sorting(queryset, self.request, self.SORTABLE_FIELDS)

    def create(self, request, *args, **kwargs):
        serializer = serializers.CreateCoachSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            profile = services.create_own_profile(request.user, serializer.validated_data)
        except services.CoachesServiceError as exc:
            return _service_error(exc)
        output = serializers.CoachProfileSerializer(profile, context={"request": request})
        return Response(output.data, status=status.HTTP_201_CREATED)


class CoachMeView(generics.RetrieveAPIView):
    """Profil coach de l'utilisateur connecté (``GET /api/v1/coaches/me/``).

    Permet au frontend de repérer « soi » sans persister d'identifiant en
    local. 403 ``subscription_required`` si l'utilisateur n'a pas un
    abonnement coach actif ; 404 si l'utilisateur n'a pas encore activé son
    profil coach.
    """

    permission_classes = [permissions.IsAuthenticated]
    serializer_class = serializers.CoachProfileSerializer

    def get(self, request, *args, **kwargs):
        try:
            services.require_coach_subscription(request.user)
        except services.CoachesServiceError as exc:
            return _service_error(exc)
        profile = get_object_or_404(CoachProfile, user=request.user)
        output = self.get_serializer(profile)
        return Response(output.data)


class CoachDetailView(generics.RetrieveUpdateAPIView):
    """Détail d'un profil coach + mise à jour par le propriétaire."""

    permission_classes = [permissions.IsAuthenticated]
    serializer_class = serializers.CoachProfileSerializer

    def get_queryset(self):
        return CoachProfile.objects.select_related("user").all()

    def get_object(self):
        return get_object_or_404(self.get_queryset(), pk=self.kwargs["pk"])

    def partial_update(self, request, *args, **kwargs):
        instance = self.get_object()
        serializer = self.get_serializer(instance, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        try:
            profile = services.update_own_profile(request.user, instance, serializer.validated_data)
        except services.CoachesServiceError as exc:
            return _service_error(exc)
        output = serializers.CoachProfileSerializer(profile, context={"request": request})
        return Response(output.data)
