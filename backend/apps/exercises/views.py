"""Vues de la feature 05 (app ``exercises``).

- ``GET /api/v1/muscle-groups/`` : catalogue des groupes musculaires, lecture
  seule pour tout utilisateur authentifié ;
- ``GET /api/v1/muscles/`` : catalogue des muscles (filtre par groupe +
  recherche texte), lecture seule ;
- ``GET/POST /api/v1/exercises/`` : liste des exercices visibles (sélecteur
  ``apps.exercises.selectors.visible_exercises`` — globaux + personnels du
  connecté) avec filtres (muscle, groupe musculaire, global/personnel, archivé,
  type de mouvement, zone corporelle / équipement / catégorie en correspondance
  exacte) et recherche texte ; la création est réservée à l'utilisateur
  connecté : staff → exercice global (bibliothèque), sinon personnel ;
- ``GET /api/v1/exercises/facets/`` : valeurs distinctes des filtres de
  taxonomie (``body_parts`` / ``equipment`` / ``categories``), sans pagination
  — alimente le picker d'exercices ;
- ``GET/PATCH/DELETE /api/v1/exercises/{id}/`` : détail visible selon
  ``selectors.can_read_exercise`` (404 sinon — l'existence n'est pas révélée,
  même convention que la feature 04) ; PATCH par le staff (global) ou le
  créateur (personnel) ; DELETE = suppression physique d'un exercice
  personnel, archivage logique d'un exercice global.

Aucun audit ici : contrairement aux capteurs (feature 04), la bibliothèque
n'est pas une donnée d'un sportif — il n'y a pas de lecture par grant à
tracer. Les lectures de workouts rattachés à un sportif sont auditées dans
l'app ``workouts``.
"""

import django_filters
from django_filters import rest_framework as filters
from drf_spectacular.utils import extend_schema
from rest_framework import exceptions, generics, permissions, status
from rest_framework.filters import SearchFilter
from rest_framework.response import Response

from apps.exercises import selectors, serializers, services
from apps.exercises.models import Exercise, Muscle, MuscleGroup
from core.exceptions import error_response

_ERROR_STATUS = {
    "forbidden": status.HTTP_403_FORBIDDEN,
    "image_library_unknown": status.HTTP_400_BAD_REQUEST,
}


def _service_error(exc: services.ExercisesServiceError) -> Response:
    return error_response(_ERROR_STATUS[exc.code], code=exc.code, message=exc.message)


class MuscleGroupListView(generics.ListAPIView):
    """Catalogue des groupes musculaires (lecture seule)."""

    permission_classes = [permissions.IsAuthenticated]
    serializer_class = serializers.MuscleGroupSerializer

    def get_queryset(self):
        return MuscleGroup.objects.all()


class MuscleListView(generics.ListAPIView):
    """Catalogue des muscles (lecture seule) : filtre par groupe, recherche texte."""

    permission_classes = [permissions.IsAuthenticated]
    serializer_class = serializers.MuscleSerializer
    filterset_fields = ("muscle_group",)
    filter_backends = [filters.DjangoFilterBackend, SearchFilter]
    search_fields = ("name", "latin_name", "code")

    def get_queryset(self):
        return Muscle.objects.select_related("muscle_group").all()


class ExerciseFilter(django_filters.FilterSet):
    """Filtres de la liste des exercices.

    - ``muscle`` : uuid du muscle — renvoie les exercices qui le possèdent,
      TOUS RÔLES confondus (``primary`` / ``secondary`` / ``stabilizer``) ; le
      rôle est porté par la table intermédiaire ``ExerciseMuscle`` et n'est pas
      un critère de filtrage ici ;
    - ``muscles__muscle_group`` : uuid du groupe musculaire ;
    - ``is_global`` / ``is_archived`` : booléens ; ``movement_type`` : valeurs
      des choices du modèle ;
    - ``body_part`` / ``equipment`` / ``category`` : libellés de taxonomie du
      catalogue importé, correspondance EXACTE (le picker construit ses
      options avec ``GET /api/v1/exercises/facets/`` — valeurs distinctes du
      catalogue, jamais de sous-chaîne).

    Les références à des objets du catalogue (muscle, groupe) sont des UUID —
    même convention de valeur que le reste de l'API (les muscles y sont
    référencés par leur pk, jamais par leur ``code``).
    """

    muscle = django_filters.ModelChoiceFilter(
        field_name="muscles",
        queryset=Muscle.objects.all(),
    )
    is_global = django_filters.BooleanFilter()
    is_archived = django_filters.BooleanFilter()
    movement_type = django_filters.ChoiceFilter(choices=Exercise.MovementType.choices)
    muscles__muscle_group = django_filters.ModelChoiceFilter(
        field_name="muscles__muscle_group",
        queryset=MuscleGroup.objects.all(),
    )
    body_part = django_filters.CharFilter()
    equipment = django_filters.CharFilter()
    category = django_filters.CharFilter()

    class Meta:
        model = Exercise
        fields = (
            "muscle",
            "is_global",
            "is_archived",
            "movement_type",
            "muscles__muscle_group",
            "body_part",
            "equipment",
            "category",
        )


class ExerciseListView(generics.ListCreateAPIView):
    """Liste des exercices visibles + création d'un exercice."""

    permission_classes = [permissions.IsAuthenticated]
    serializer_class = serializers.ExerciseSerializer
    filterset_class = ExerciseFilter
    filter_backends = [filters.DjangoFilterBackend, SearchFilter]
    search_fields = ("name", "description")

    def get_queryset(self):
        return (
            selectors.visible_exercises(self.request.user)
            .prefetch_related("muscle_links__muscle__muscle_group")
            .select_related("created_by")
        )

    # drf-spectacular inspecte la méthode HTTP (`post`) et non l'override
    # `create` des vues génériques : le décorateur doit donc être porté par
    # `post` pour que le ``requestBody`` soit émis dans le schéma.
    @extend_schema(request=serializers.CreateExerciseSerializer)
    def post(self, request, *args, **kwargs):
        serializer = serializers.CreateExerciseSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            exercise = services.create_exercise(request.user, serializer.validated_data)
        except services.ExercisesServiceError as exc:
            return _service_error(exc)
        output = serializers.ExerciseSerializer(exercise, context={"request": request})
        return Response(output.data, status=status.HTTP_201_CREATED)


class ExerciseFacetListView(generics.GenericAPIView):
    """Valeurs distinctes des filtres de la bibliothèque (``GET /api/v1/exercises/facets/``).

    Alimente le picker d'exercices (façon Library d'openGym) : zone corporelle
    (``body_parts``), équipement (``equipment``), catégorie (``categories``).
    Calculé sur TOUS les exercices — la taxonomie est partagée et ne contient
    aucune donnée sensible, elle ne suit donc pas la visibilité de la liste.
    Valeurs non vides (les libellés blank des exercices non importés sont
    exclus), triées alphabétiquement ; réponse SANS pagination (liste courte
    de libellés distincts).
    """

    permission_classes = [permissions.IsAuthenticated]
    pagination_class = None

    @extend_schema(responses={status.HTTP_200_OK: serializers.ExerciseFacetsSerializer})
    def get(self, request, *args, **kwargs):
        def facet_values(field: str) -> list[str]:
            # DISTINCT + tri sur la colonne sélectionnée (valable Postgres comme SQLite).
            return list(
                Exercise.objects.exclude(**{field: ""})
                .order_by(field)
                .values_list(field, flat=True)
                .distinct()
            )

        payload = {
            "body_parts": facet_values("body_part"),
            "equipment": facet_values("equipment"),
            "categories": facet_values("category"),
        }
        return Response(serializers.ExerciseFacetsSerializer(payload).data)


class ExerciseDetailView(generics.RetrieveUpdateDestroyAPIView):
    """Détail d'un exercice visible + mise à jour / suppression selon les droits."""

    permission_classes = [permissions.IsAuthenticated]
    serializer_class = serializers.ExerciseSerializer
    http_method_names = ["get", "patch", "delete"]  # pas de PUT : périmètre API

    def get_object(self):
        # Mêmes prefetchs que la liste : éviter le N+1 sur les liens muscles.
        exercise = (
            Exercise.objects.filter(pk=self.kwargs["pk"])
            .prefetch_related("muscle_links__muscle__muscle_group")
            .first()
        )
        if exercise is None or not selectors.can_read_exercise(self.request.user, exercise):
            raise exceptions.NotFound("Exercice introuvable.")
        return exercise

    # drf-spectacular inspecte la méthode HTTP (`patch`) et non l'override
    # `partial_update` des vues génériques : le décorateur doit donc être porté
    # par `patch` pour que le ``requestBody`` soit émis dans le schéma.
    @extend_schema(request=serializers.UpdateExerciseSerializer)
    def patch(self, request, *args, **kwargs):
        instance = self.get_object()
        serializer = serializers.UpdateExerciseSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            exercise = services.update_exercise(request.user, instance, serializer.validated_data)
        except services.ExercisesServiceError as exc:
            return _service_error(exc)
        output = serializers.ExerciseSerializer(exercise, context={"request": request})
        return Response(output.data)

    def destroy(self, request, *args, **kwargs):
        instance = self.get_object()
        try:
            services.delete_or_archive_exercise(request.user, instance)
        except services.ExercisesServiceError as exc:
            return _service_error(exc)
        return Response(status=status.HTTP_204_NO_CONTENT)


class ExerciseImageLibraryListView(generics.ListAPIView):
    """Bibliothèque de photos d'exercices (lecture seule, toutes les entrées).

    Alimente le picker du formulaire d'exercices. Les entrées sont une donnée
    partagée de la bibliothèque livrée par le seed/admin — tout utilisateur
    authentifié les lit, l'écriture passe par l'admin (staff).

    ``?search=<texte>`` filtre sur le label et le slug (recherche insensible à
    la casse, sous-chaîne — même convention que la liste des exercices) ; sans
    paramètre, la liste complète est servie.
    """

    permission_classes = [permissions.IsAuthenticated]
    serializer_class = serializers.ExerciseImageLibrarySerializer
    pagination_class = None
    filter_backends = [SearchFilter]
    search_fields = ("label", "slug")

    def get_queryset(self):
        from apps.exercises.models import ExerciseImageLibrary

        return ExerciseImageLibrary.objects.all().order_by("order", "label")


class SetExerciseImageView(generics.GenericAPIView):
    """Choisit ou retire la photo d'un exercice (``POST /exercises/{id}/image/``).

    Deux formes de corps (JSON ou multipart) : ``{"library_slug": "…" | null}`` —
    picker de la bibliothèque (``null`` retire la photo) — ou ``photo=<fichier>`` —
    upload personnalisé. Le service re-vérifie les droits ; l'ancien fichier
    uploadé est supprimé best-effort.
    """

    permission_classes = [permissions.IsAuthenticated]
    http_method_names = ["post"]

    def get_object(self):
        from apps.exercises.models import Exercise

        exercise = (
            Exercise.objects.filter(pk=self.kwargs["pk"])
            .prefetch_related("muscle_links__muscle__muscle_group")
            .first()
        )
        if exercise is None or not selectors.can_read_exercise(self.request.user, exercise):
            raise exceptions.NotFound("Exercice introuvable.")
        return exercise

    @extend_schema(
        operation_id="exercises_set_image",
        request=serializers.SetExerciseImageSerializer,
        responses={status.HTTP_200_OK: serializers.ExerciseSerializer},
    )
    def post(self, request, *args, **kwargs):
        instance = self.get_object()
        serializer = serializers.SetExerciseImageSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            exercise = services.set_exercise_image(
                request.user, instance, serializer.validated_data
            )
        except services.ExercisesServiceError as exc:
            return _service_error(exc)
        output = serializers.ExerciseSerializer(exercise, context={"request": request})
        return Response(output.data)
