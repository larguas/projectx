"""Vues de la feature 17 (app ``bodymeasurements`` : mensurations corporelles).

Routes imbriquées sous le sportif, montées dans ``apps/athletes/urls.py``
(même motif que ``body-weight/`` — feature 15) :

- ``GET /api/v1/athletes/{athlete_pk}/body-measurements/sites/`` : catalogue
  des points de mesure (codes, libellés fr/en, repères, vue, bilatéral) ;
- ``GET/POST /api/v1/athletes/{athlete_pk}/body-measurements/`` : liste
  paginée (filtres ``from`` / ``to`` sur ``measured_on``) + création d'une
  séance (valeurs incluses) ;
- ``GET/PATCH/DELETE /api/v1/athletes/{athlete_pk}/body-measurements/{pk}/`` :
  détail / modification partielle (``values`` = remplacement complet) /
  suppression ;
- ``GET /api/v1/athletes/{athlete_pk}/body-measurements/progress/`` : synthèse
  de suivi (séries par point ET côté, dernière valeur, écart, compteur).

Accès : STRICTEMENT réservé au propriétaire du profil sportif (donnée sensible
— même règle que le poids). Un profil inconnu OU appartenant à un autre
utilisateur renvoie 404 (l'existence n'est jamais révélée).
"""

from datetime import date as date_type

from drf_spectacular.utils import OpenApiParameter, OpenApiTypes, extend_schema
from rest_framework import exceptions, generics, permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.bodymeasurements import serializers, services
from apps.bodymeasurements.models import MeasurementEntry
from apps.bodymeasurements.sites import MEASUREMENT_SITES
from core.exceptions import error_response

_ERROR_STATUS = {
    "validation_error": status.HTTP_400_BAD_REQUEST,
    "entry_exists": status.HTTP_409_CONFLICT,
}


def _service_error(exc: services.BodyMeasurementsServiceError) -> Response:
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


class MeasurementSiteListView(APIView):
    """Catalogue des points de mensuration (données statiques du serveur)."""

    permission_classes = [permissions.IsAuthenticated]

    @extend_schema(
        operation_id="bodymeasurements_sites_list",
        summary="Points de mensuration disponibles (feature 17).",
        description=(
            "Catalogue des points de mesure : code stable, libellés et repères "
            "fr/en, vue du mannequin (face/dos), indicateur ``bilateral`` "
            "(le point se mesure par côté — membres) et ordre d'affichage. "
            "Aucune borne de valeur : la saisie est libre."
        ),
        responses={status.HTTP_200_OK: serializers.MeasurementSiteSerializer(many=True)},
    )
    def get(self, request, *args, **kwargs):
        _owned_profile(request, self.kwargs["athlete_pk"])
        data = serializers.MeasurementSiteSerializer(MEASUREMENT_SITES, many=True).data
        return Response(data)


class MeasurementEntryListView(generics.ListCreateAPIView):
    """Liste paginée des séances de mensurations + création d'une séance."""

    permission_classes = [permissions.IsAuthenticated]
    serializer_class = serializers.MeasurementEntrySerializer
    # Le queryset réel dépend de l'URL (``athlete_pk``) — déclaré vide pour
    # drf-spectacular (même motif que ``bodyweight.views``).
    queryset = MeasurementEntry.objects.none()

    def get_serializer_class(self):
        if self.request.method == "POST":
            return serializers.MeasurementEntryCreateSerializer
        return serializers.MeasurementEntrySerializer

    def get_queryset(self):
        profile = _owned_profile(self.request, self.kwargs["athlete_pk"])
        queryset = MeasurementEntry.objects.filter(athlete=profile).prefetch_related("values")
        for param, lookup in (("from", "measured_on__gte"), ("to", "measured_on__lte")):
            raw = self.request.query_params.get(param)
            if raw:
                queryset = queryset.filter(**{lookup: date_type.fromisoformat(raw)})
        return queryset.order_by("-measured_on", "-created_at")

    @extend_schema(
        operation_id="bodymeasurements_entries_list",
        summary="Liste paginée des séances de mensurations (feature 17).",
        parameters=[
            OpenApiParameter(
                "from",
                OpenApiTypes.DATE,
                required=False,
                description="Première date incluse (ISO AAAA-MM-JJ).",
            ),
            OpenApiParameter(
                "to",
                OpenApiTypes.DATE,
                required=False,
                description="Dernière date incluse (ISO AAAA-MM-JJ).",
            ),
        ],
        responses={status.HTTP_200_OK: serializers.MeasurementEntrySerializer(many=True)},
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
        operation_id="bodymeasurements_entries_create",
        summary="Enregistre une séance de mensurations (feature 17).",
        request=serializers.MeasurementEntryCreateSerializer,
        responses={status.HTTP_201_CREATED: serializers.MeasurementEntrySerializer},
    )
    def post(self, request, *args, **kwargs):
        profile = _owned_profile(request, self.kwargs["athlete_pk"])
        serializer = serializers.MeasurementEntryCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            entry = services.create_entry(
                profile,
                measured_on=serializer.validated_data.get("measured_on"),
                notes=serializer.validated_data.get("notes", ""),
                values=serializer.validated_data["values"],
            )
        except services.BodyMeasurementsServiceError as exc:
            return _service_error(exc)
        output = serializers.MeasurementEntrySerializer(entry)
        return Response(output.data, status=status.HTTP_201_CREATED)


class MeasurementEntryDetailView(generics.RetrieveUpdateDestroyAPIView):
    """Détail / modification / suppression d'une séance de mensurations."""

    permission_classes = [permissions.IsAuthenticated]
    serializer_class = serializers.MeasurementEntrySerializer

    def get_object(self):
        profile = _owned_profile(self.request, self.kwargs["athlete_pk"])
        entry = (
            MeasurementEntry.objects.filter(pk=self.kwargs["pk"], athlete=profile)
            .prefetch_related("values")
            .first()
        )
        if entry is None:
            raise exceptions.NotFound("Séance de mensurations introuvable.")
        return entry

    @extend_schema(
        operation_id="bodymeasurements_entry_retrieve",
        summary="Détail d'une séance de mensurations (feature 17).",
        responses={status.HTTP_200_OK: serializers.MeasurementEntrySerializer},
    )
    def retrieve(self, request, *args, **kwargs):
        return super().retrieve(request, *args, **kwargs)

    @extend_schema(
        operation_id="bodymeasurements_entry_update",
        summary="Modifie une séance de mensurations (feature 17).",
        description=(
            "Champs optionnels. ``values`` présent = REMPLACEMENT COMPLET des "
            "valeurs de la séance (pas de fusion)."
        ),
        request=serializers.MeasurementEntryUpdateSerializer,
        responses={status.HTTP_200_OK: serializers.MeasurementEntrySerializer},
    )
    def patch(self, request, *args, **kwargs):
        entry = self.get_object()
        serializer = serializers.MeasurementEntryUpdateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            entry = services.update_entry(
                entry,
                measured_on=serializer.validated_data.get("measured_on"),
                notes=serializer.validated_data.get("notes"),
                values=serializer.validated_data.get("values"),
            )
        except services.BodyMeasurementsServiceError as exc:
            return _service_error(exc)
        entry = MeasurementEntry.objects.filter(pk=entry.pk).prefetch_related("values").first()
        output = serializers.MeasurementEntrySerializer(entry)
        return Response(output.data)

    @extend_schema(
        operation_id="bodymeasurements_entry_delete",
        summary="Supprime une séance de mensurations (feature 17).",
        request=None,
    )
    def delete(self, request, *args, **kwargs):
        entry = self.get_object()
        services.delete_entry(entry)
        return Response(status=status.HTTP_204_NO_CONTENT)


class MeasurementProgressView(APIView):
    """Synthèse de suivi des mensurations (courbes par point, écarts)."""

    permission_classes = [permissions.IsAuthenticated]

    @extend_schema(
        operation_id="bodymeasurements_progress",
        summary="Suivi des mensurations d'un sportif (feature 17).",
        description=(
            "Séries par point ET côté (uniquement les points avec données, "
            "ordre du catalogue puis côté) : un point bilatéral (membre) "
            "produit une série par côté. Chaque série : points (date + cm), "
            "dernière valeur et date, écart vs séance précédente "
            "(``delta_cm``, ``None`` sous deux séances) et nombre de séances "
            "— plus la portée globale (``session_count``, ``last_measured_on``). "
            "Calculs serveur : le frontend affiche."
        ),
        responses={status.HTTP_200_OK: serializers.MeasurementProgressSerializer},
    )
    def get(self, request, *args, **kwargs):
        profile = _owned_profile(request, self.kwargs["athlete_pk"])
        data = services.progress_summary(profile)
        return Response(serializers.MeasurementProgressSerializer(data).data)
