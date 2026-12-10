"""Routes de la feature 05 : ``/api/v1/exercises/``."""

from django.urls import path

from apps.exercises import views

urlpatterns = [
    path("", views.ExerciseListView.as_view(), name="exercises_list"),
    # Les voies « facettes » et bibliothèque ("images/library/") et le chemin
    # "<pk>/image/" sont déclarés AVANT "<uuid:pk>/" : la routing Django matche
    # de haut en bas, et un slug "facets"/"images" n'est pas un id UUID.
    path("facets/", views.ExerciseFacetListView.as_view(), name="exercises_facets"),
    path(
        "images/library/",
        views.ExerciseImageLibraryListView.as_view(),
        name="exercises_images_library",
    ),
    path("<uuid:pk>/image/", views.SetExerciseImageView.as_view(), name="exercises_set_image"),
    path("<uuid:pk>/", views.ExerciseDetailView.as_view(), name="exercises_detail"),
]
