"""Routes de la feature 13 — ``/api/v1/plans/`` (liste publique des offres)."""

from django.urls import path

from apps.subscriptions import views

urlpatterns = [
    path("", views.PlanListView.as_view(), name="plans_list"),
]
