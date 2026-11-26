"""Routes de la feature 10 (app ``notifications``) : ``/api/v1/notifications/``.

- ``GET /`` : liste paginée des notifications de l'utilisateur courant ;
- ``GET /unread-count/`` : compteur de non-lues ;
- ``POST /{id}/read/`` : marque une notification comme lue (idempotente) ;
- ``POST /mark-all-read/`` : marque tout comme lu (``{marked: n}``).
"""

from django.urls import path

from apps.notifications import views

urlpatterns = [
    path("", views.NotificationListView.as_view(), name="notifications_list"),
    path("unread-count/", views.UnreadCountView.as_view(), name="notifications_unread_count"),
    path(
        "mark-all-read/",
        views.NotificationMarkAllReadView.as_view(),
        name="notifications_mark_all_read",
    ),
    path(
        "<uuid:pk>/read/", views.NotificationMarkReadView.as_view(), name="notifications_mark_read"
    ),
]
