"""Vues de la feature 13 (app ``subscriptions``).

Routes montées dans ``config.urls`` :

- ``GET /api/v1/subscriptions/me/`` — abonnement, plan effectif, droits et quotas ;
- ``POST /api/v1/subscriptions/checkout/`` — départ d'un abonnement via le prestataire ;
- ``POST /api/v1/subscriptions/cancel/`` — annulation en fin de période (idempotent) ;
- ``POST /api/v1/subscriptions/resume/`` — réactivation (idempotent) ;
- ``GET /api/v1/plans/`` — liste publique d'offres tarifaires actives (tableau brut).

Vues fines : validation du corps (serializer) puis appel d'un service (``services``).
"""

from drf_spectacular.utils import extend_schema
from rest_framework import generics, permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.subscriptions import serializers, services
from core.exceptions import error_response
from core.serializers import ErrorResponse

_CHECKOUT_ERROR_STATUS = {
    "billing_not_configured": status.HTTP_503_SERVICE_UNAVAILABLE,
    "unknown_plan": status.HTTP_400_BAD_REQUEST,
    "plan_inactive": status.HTTP_409_CONFLICT,
    "invalid_period": status.HTTP_400_BAD_REQUEST,
}

_CANCEL_RESUME_ERROR_STATUS = {
    "no_active_subscription": status.HTTP_409_CONFLICT,
    "subscription_not_resumable": status.HTTP_409_CONFLICT,
}


def _service_error(exc: services.SubscriptionsServiceError, mapping: dict) -> Response:
    return error_response(mapping[exc.code], code=exc.code, message=exc.message)


class PlanListView(generics.ListAPIView):
    """Offres tarifaires actives — liste courte, sans pagination (tableau brut)."""

    permission_classes = [permissions.AllowAny]
    authentication_classes = []
    serializer_class = serializers.PlanReadSerializer
    pagination_class = None

    def get_queryset(self):
        return services.get_plans()

    @extend_schema(operation_id="subscriptions_plans_list")
    def get(self, request, *args, **kwargs):
        return super().get(request, *args, **kwargs)


class SubscriptionMeView(APIView):
    """Droits effectifs de l'utilisateur connecté (``GET /api/v1/subscriptions/me/``)."""

    permission_classes = [permissions.IsAuthenticated]

    @extend_schema(
        operation_id="subscriptions_me_get",
        request=None,
        responses={status.HTTP_200_OK: serializers.SubscriptionMeSerializer},
    )
    def get(self, request, *args, **kwargs):
        return Response(services.get_me_payload(request.user))


class CheckoutView(APIView):
    """Départ d'un abonnement via le prestataire (``POST /api/v1/subscriptions/checkout/``)."""

    permission_classes = [permissions.IsAuthenticated]

    @extend_schema(
        operation_id="subscriptions_checkout_create",
        request=serializers.CheckoutSerializer,
        responses={
            status.HTTP_200_OK: serializers.CheckoutResponseSerializer,
            status.HTTP_503_SERVICE_UNAVAILABLE: ErrorResponse,
        },
    )
    def post(self, request, *args, **kwargs):
        serializer = serializers.CheckoutSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            output = services.start_checkout(
                request.user,
                serializer.validated_data["plan"],
                serializer.validated_data["billing_period"],
            )
        except services.SubscriptionsServiceError as exc:
            return _service_error(exc, _CHECKOUT_ERROR_STATUS)
        return Response(output)


class CancelSubscriptionView(APIView):
    """Annule l'abonnement (en fin de période) — idempotent."""

    permission_classes = [permissions.IsAuthenticated]

    @extend_schema(
        operation_id="subscriptions_cancel_create",
        request=None,
        responses={status.HTTP_200_OK: serializers.SubscriptionMeSerializer},
    )
    def post(self, request, *args, **kwargs):
        try:
            output = services.cancel_subscription(request.user)
        except services.SubscriptionsServiceError as exc:
            return _service_error(exc, _CANCEL_RESUME_ERROR_STATUS)
        return Response(output)


class ResumeSubscriptionView(APIView):
    """Réactive un abonnement annulé — idempotent."""

    permission_classes = [permissions.IsAuthenticated]

    @extend_schema(
        operation_id="subscriptions_resume_create",
        request=None,
        responses={status.HTTP_200_OK: serializers.SubscriptionMeSerializer},
    )
    def post(self, request, *args, **kwargs):
        try:
            output = services.resume_subscription(request.user)
        except services.SubscriptionsServiceError as exc:
            return _service_error(exc, _CANCEL_RESUME_ERROR_STATUS)
        return Response(output)
