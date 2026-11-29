"""Routes profil de la feature 02 : ``/api/v1/users/``."""

from django.urls import path

from apps.accounts import views

urlpatterns = [
    path("me/", views.MeView.as_view(), name="users_me"),
    # ``me/photo/`` après ``me/`` : avant le « search/ » (l'ordre n'est pas critique ici).
    path("me/photo/", views.SetUserPhotoView.as_view(), name="users_me_photo"),
    path("search/", views.UserSearchView.as_view(), name="users_search"),
]
