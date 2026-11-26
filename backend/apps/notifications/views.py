"""Vues de la feature 10 (app ``notifications`` : centre de notifications).

Routes montées dans ``config.urls`` sous ``/api/v1/notifications/`` :

- ``GET /`` : liste paginée des notifications de l'utilisateur courant
  (jamais celles d'un autre : isolation stricte) ;
- ``GET /unread-count/`` : compteur de notifications non lues ;
- ``POST /{id}/read/`` : marque une notification comme lue (idempotente) ;
- ``POST /mark-all-read/`` : marque tout comme lu (``{marked: n}``).

Accès : ``IsAuthenticated`` ; les notifications sont strictement isolées par
utilisateur (un identifiant inconnu OU d'un autre utilisateur renvoie 404,
jamais 403 — l'existence n'est jamais révélée).
"""

from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import extend_schema
from rest_framework import generics, permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.notifications import serializers
from apps.notifications.models import Notification


class NotificationListView(generics.ListAPIView):
    """Liste paginée des notifications de l'utilisateur courant."""

    permission_classes = [permissions.IsAuthenticated]
    serializer_class = serializers.NotificationSerializer
    queryset = Notification.objects.none()  # pour drf-spectacular

    @extend_schema(operation_id="notifications_list", request=None)
    def get(self, request, *args, **kwargs):
        queryset = (
            Notification.objects.filter(user=request.user).order_by("-created_at", "-pk")
        )
        page = self.paginate_queryset(queryset)
        serializer = self.get_serializer(page, many=True)
        return self.get_paginated_response(serializer.data)


class UnreadCountView(APIView):
    """Compteur de notifications non lues de l'utilisateur courant."""

    permission_classes = [permissions.IsAuthenticated]

    @extend_schema(
        operation_id="notifications_unread_count",
        request=None,
        responses={status.HTTP_200_OK: serializers.UnreadCountSerializer},
    )
    def get(self, request, *args, **kwargs):
        count = Notification.objects.filter(user=request.user, read_at__isnull=True).count()
        return Response({"count": count})


class NotificationMarkReadView(APIView):
    """Marque une notification comme lue (idempotente)."""

    permission_classes = [permissions.IsAuthenticated]

    @extend_schema(
        operation_id="notifications_mark_read",
        request=None,
        responses={status.HTTP_200_OK: serializers.MarkReadSerializer},
    )
    def post(self, request, *args, **kwargs):
        pk = kwargs["pk"]
        notification = Notification.objects.filter(user=request.user, pk=pk).first()
        if notification is None:
            # 404 indistinct (existence jamais révélée).
            return Response(
                {"detail": "Notification introuvable.", "code": "not_found"},
                status=status.HTTP_404_NOT_FOUND,
            )
        if notification.read_at is not None:
            serializer = serializers.MarkReadSerializer(notification)
            return Response(serializer.data, status=status.HTTP_200_OK)
        from django.utils import timezone

        notification.read_at = timezone.now()
        notification.save(update_fields=("read_at", "updated_at"))
        serializer = serializers.MarkReadSerializer(notification)
        return Response(serializer.data, status=status.HTTP_200_OK)


class NotificationMarkAllReadView(APIView):
    """Marque tout comme lu (idempotent)."""

    permission_classes = [permissions.IsAuthenticated]

    @extend_schema(
        operation_id="notifications_mark_all_read",
        request=None,
        responses={status.HTTP_200_OK: serializers.MarkAllReadSerializer},
    )
    def post(self, request, *args, **kwargs):
        from django.utils import timezone

        now = timezone.now()
        qs = Notification.objects.filter(user=request.user, read_at__isnull=True)
        marked = qs.update(read_at=now, updated_at=now)
        return Response({"marked": marked}, status=status.HTTP_200_OK)
