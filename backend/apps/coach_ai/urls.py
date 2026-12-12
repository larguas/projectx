"""URLs de la feature 16 — montées sous ``/api/v1/coach-ai/``.

Toutes les routes renvoient 404 si ``AI_COACH_ENABLED`` est faux (la
fonctionnalité est absente, pas désactivée — motif feature 12).
"""

from django.urls import path

from apps.coach_ai import views

urlpatterns = [
    path("status/", views.CoachAiStatusView.as_view(), name="coach_ai_status"),
    path("disclosure/", views.CoachAiDisclosureView.as_view(), name="coach_ai_disclosure"),
    path("consent/", views.CoachAiConsentView.as_view(), name="coach_ai_consent"),
    path(
        "conversations/",
        views.CoachAiConversationListView.as_view(),
        name="coach_ai_conversation_list",
    ),
    path(
        "conversations/<uuid:pk>/",
        views.CoachAiConversationDetailView.as_view(),
        name="coach_ai_conversation_detail",
    ),
    path("jobs/<uuid:pk>/", views.CoachAiJobDetailView.as_view(), name="coach_ai_job_detail"),
    path("ask/", views.CoachAiAskView.as_view(), name="coach_ai_ask"),
    path("debrief/", views.CoachAiDebriefView.as_view(), name="coach_ai_debrief"),
    path("plan/", views.CoachAiPlanView.as_view(), name="coach_ai_plan"),
    path("review/", views.CoachAiReviewView.as_view(), name="coach_ai_review"),
    path(
        "proposals/<uuid:pk>/",
        views.CoachAiProposalDetailView.as_view(),
        name="coach_ai_proposal_detail",
    ),
    path(
        "proposals/<uuid:pk>/apply/",
        views.CoachAiProposalApplyView.as_view(),
        name="coach_ai_proposal_apply",
    ),
    path(
        "proposals/<uuid:pk>/undo/",
        views.CoachAiProposalUndoView.as_view(),
        name="coach_ai_proposal_undo",
    ),
    path(
        "proposals/<uuid:pk>/dismiss/",
        views.CoachAiProposalDismissView.as_view(),
        name="coach_ai_proposal_dismiss",
    ),
]
