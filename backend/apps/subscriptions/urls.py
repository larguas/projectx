"""Routes de la feature 13 — ``/api/v1/subscriptions/``.

- ``GET me/`` : abonnement + plan effectif + droits + quotas ;
- ``POST checkout/`` : départ d'un abonnement via le prestataire ;
- ``POST cancel/`` : annulation en fin de période (idempotent) ;
- ``POST resume/`` : réactivation (idempotent).
"""

from django.urls import path

from apps.subscriptions import views

urlpatterns = [
    path("me/", views.SubscriptionMeView.as_view(), name="subscriptions_me"),
    path("checkout/", views.CheckoutView.as_view(), name="subscriptions_checkout"),
    path("cancel/", views.CancelSubscriptionView.as_view(), name="subscriptions_cancel"),
    path("resume/", views.ResumeSubscriptionView.as_view(), name="subscriptions_resume"),
]
