"""Vues de la feature 09 (app ``analytics``).

Routes imbriquées sous ``/api/v1/sessions/{pk}/`` (hôte : ``apps.sessions.urls``),
dont l'épingle d'un run (``POST``/``DELETE .../analytics/runs/{run_id}/pin/``,
même vue), et ``/api/v1/athletes/{pk}/comparability/`` (hôte :
``apps.athletes.urls``), plus deux routes montées dans ``config.urls`` :

- ``GET /api/v1/analytics/{id}/`` : un run par son identifiant (route du spec) ;
- ``POST /api/v1/admin/reprocess/`` : retraitement en masse (admin).

Conventions partagées : une séance inconnue OU non lisible au scope
``analytics:read`` renvoie 404 sans révéler son existence ; les lectures de
données d'un sportif par un NON propriétaire sont tracées (``record_event``,
jamais bloquantes) ; les erreurs métier des services se traduisent en réponses
au format d'erreur unique via ``core.exceptions.error_response``.
"""

from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import exceptions, generics, permissions, status
from rest_framework.response import Response

from apps.analytics import assistant, insights, serializers, services
from apps.analytics.models import AnalysisRun
from apps.athletes.services import (
    DASHBOARD_METRICS,  # mêmes identifiants que le tableau de bord (F13)
)
from core.exceptions import error_response

_ERROR_STATUS = {
    "not_found": status.HTTP_404_NOT_FOUND,
    "no_run": status.HTTP_404_NOT_FOUND,
    "session_not_completed": status.HTTP_409_CONFLICT,
    "run_not_succeeded": status.HTTP_409_CONFLICT,
    "invalid_params": status.HTTP_400_BAD_REQUEST,
    "invalid_criteria": status.HTTP_400_BAD_REQUEST,
    "invalid_context": status.HTTP_400_BAD_REQUEST,
    "forbidden": status.HTTP_403_FORBIDDEN,
    # Fichiers bruts consolidés absents/corrompus : 500 assumé mais ERREUR
    # STRUCTURÉE (code stable + message diagnostiquable), jamais un 500 nu.
    "raw_data_unavailable": status.HTTP_500_INTERNAL_SERVER_ERROR,
}


def _service_error(exc: services.AnalyticsServiceError) -> Response:
    return error_response(_ERROR_STATUS[exc.code], code=exc.code, message=exc.message)


def _readable_profile(request, athlete_pk):
    """Profil du sportif lisible au scope ``analytics:read`` — sinon 404.

    Conventions partagées : un profil inconnu OU non accessible renvoie 404
    sans révéler son existence ; les lectures d'un NON propriétaire sont
    tracées (``record_event``, jamais bloquantes).
    """
    from apps.athletes.models import AthleteProfile
    from apps.audit.services import record_event
    from core.access import can_access_athlete
    from core.scopes import ANALYTICS_READ

    profile = AthleteProfile.objects.filter(pk=athlete_pk).select_related("user").first()
    if profile is None or not can_access_athlete(request.user, profile, ANALYTICS_READ.name):
        raise exceptions.NotFound("Ressource introuvable.")
    if profile.user_id != request.user.pk:
        record_event(
            request.user,
            "athlete.viewed",
            profile,
            athlete=profile,
            request=request,
        )
    return profile


class SessionAnalyticsView(generics.GenericAPIView):
    """Dernier run affiché de la séance (``GET /sessions/{pk}/analytics/``).

    « Dernier run » : le run réussi le plus récent — ou le run ÉPINGLÉ tant
    qu'aucune action explicite ne change d'épingle (les retraitements en masse
    n'altèrent pas des résultats déjà communiqués). ``?run=<id>`` renvoie un
    run précis de la séance. Les caveats du run (``setup_not_declared``,
    ``no_applicable_calibration``…) sont remontés à racine.
    """

    permission_classes = [permissions.IsAuthenticated]
    queryset = AnalysisRun.objects.none()  # pour drf-spectacular (inférence modèle)
    serializer_class = serializers.AnalysisRunSerializer
    http_method_names = ["get"]

    @extend_schema(
        operation_id="sessions_analytics_latest",
        parameters=[
            OpenApiParameter("run", OpenApiTypes.UUID, description="Run précis de la séance."),
        ],
        # ``SessionAnalyticsSerializer`` : le run + ``caveats`` remontés à racine
        # (injectés par la vue — déclarés pour que le schéma les documente).
        responses={status.HTTP_200_OK: serializers.SessionAnalyticsSerializer},
    )
    def get(self, request, *args, **kwargs):
        from apps.audit.services import record_event

        user = request.user
        session_pk = self.kwargs["pk"]
        try:
            data = services.get_session_analytics(
                user, session_pk, run_pk=request.query_params.get("run")
            )
        except services.AnalyticsServiceError as exc:
            return _service_error(exc)
        # Traçage des lectures par un non propriétaire (jamais bloquant).
        if user.pk != str(data["run"].session.athlete.user_id):
            record_event(
                user,
                "session.analytics_viewed",
                data["run"],
                athlete=data["run"].session.athlete,
                request=request,
            )
        run = data["run"]
        body = self.get_serializer(run).data
        body["caveats"] = data["caveats"]
        return Response(body)


class SessionAnalyticsRunsView(generics.GenericAPIView):
    """Runs de la séance (``GET`` liste ; ``POST`` relance avec paramètres).

    Le POST crée un NOUVEAU run ``pending`` (les anciens sont conservés, jamais
    supprimés) et l'expédie sur la queue ``processing``. La séance doit être
    ``completed`` ; les paramètres sont validés contre le moteur AVANT création.
    """

    permission_classes = [permissions.IsAuthenticated]
    queryset = AnalysisRun.objects.none()  # pour drf-spectacular (inférence modèle)
    serializer_class = serializers.AnalysisRunSerializer
    http_method_names = ["get", "post"]
    # Tableau simple (jamais de ``paginate_queryset``) : sans cette ligne,
    # drf-spectacular inférerait la pagination par défaut des settings et
    # documenterait une enveloppe paginée que le runtime ne produit jamais
    # (même motif que la correction 13).
    pagination_class = None

    @extend_schema(
        operation_id="sessions_analytics_runs_list",
        responses={status.HTTP_200_OK: serializers.AnalysisRunSerializer(many=True)},
    )
    def get(self, request, *args, **kwargs):
        try:
            runs = services.list_runs(request.user, self.kwargs["pk"])
        except services.AnalyticsServiceError as exc:
            return _service_error(exc)
        return Response(self.get_serializer(runs, many=True).data)

    @extend_schema(
        operation_id="sessions_analytics_runs_create",
        request=serializers.RunCreateSerializer,
        responses={status.HTTP_201_CREATED: serializers.AnalysisRunSerializer},
    )
    def post(self, request, *args, **kwargs):
        payload = serializers.RunCreateSerializer(data=request.data)
        payload.is_valid(raise_exception=True)
        try:
            run = services.create_run(
                request.user, self.kwargs["pk"], payload.validated_data.get("params", {})
            )
        except services.AnalyticsServiceError as exc:
            return _service_error(exc)
        except Exception as exc:  # noqa: BLE001 — SignalError du moteur (params invalides)
            return error_response(
                status.HTTP_400_BAD_REQUEST, code="invalid_params", message=str(exc)
            )
        return Response(self.get_serializer(run).data, status=status.HTTP_201_CREATED)


class SessionAnalyticsRunPinView(generics.GenericAPIView):
    """Épingle / lève l'épingle d'un run (``POST``/``DELETE .../analytics/runs/{run_id}/pin/``).

    Une seule épingle par séance : épingler un run dé-épingle les autres (le
    run épinglé reste le « dernier run » affiché tant qu'aucune action
    explicite ne change d'épingle). Seul un run ``succeeded`` peut être épinglé
    (409 sinon) ; le désépinglage est idempotent. La séance doit être lisible
    au scope ``analytics:read`` — sinon 404 sans révéler son existence.
    """

    permission_classes = [permissions.IsAuthenticated]
    queryset = AnalysisRun.objects.none()  # pour drf-spectacular (inférence modèle)
    serializer_class = serializers.AnalysisRunSerializer
    http_method_names = ["post", "delete"]

    @extend_schema(
        operation_id="sessions_analytics_run_pin",
        request=None,  # pas de corps : l'action est portée par l'URL
        responses={status.HTTP_200_OK: serializers.AnalysisRunSerializer},
    )
    def post(self, request, *args, **kwargs):
        try:
            run = services.pin_run(request.user, self.kwargs["pk"], self.kwargs["run_id"])
        except services.AnalyticsServiceError as exc:
            return _service_error(exc)
        return Response(self.get_serializer(run).data)

    @extend_schema(
        operation_id="sessions_analytics_run_unpin",
        request=None,  # pas de corps : l'action est portée par l'URL
        responses={status.HTTP_200_OK: serializers.AnalysisRunSerializer},
    )
    def delete(self, request, *args, **kwargs):
        try:
            run = services.unpin_run(request.user, self.kwargs["pk"], self.kwargs["run_id"])
        except services.AnalyticsServiceError as exc:
            return _service_error(exc)
        return Response(self.get_serializer(run).data)


class SessionSignalsView(generics.GenericAPIView):
    """Séries décimées pour la visualisation (``GET /sessions/{pk}/signals/``).

    Min/max par bucket : le frontend ne reçoit jamais des millions de points.
    Paramètres : ``channel`` (numéro de canal de séance), ``start``/``end``
    (bornes en secondes), ``max_points`` (buckets, plafonné par les settings).
    """

    permission_classes = [permissions.IsAuthenticated]
    queryset = AnalysisRun.objects.none()  # pour drf-spectacular (inférence modèle)
    http_method_names = ["get"]

    def _float_param(self, name):
        raw = self.request.query_params.get(name)
        if raw is None:
            return None
        try:
            return float(raw)
        except ValueError:
            raise exceptions.ValidationError({name: ["Valeur numérique attendue."]}) from None

    @extend_schema(
        operation_id="sessions_signals_decimated",
        parameters=[
            OpenApiParameter("channel", OpenApiTypes.INT, description="Numéro de canal de séance."),
            OpenApiParameter("start", OpenApiTypes.NUMBER, description="Borne basse (secondes)."),
            OpenApiParameter("end", OpenApiTypes.NUMBER, description="Borne haute (secondes)."),
            OpenApiParameter(
                "max_points", OpenApiTypes.INT, description="Nombre de buckets (plafonné)."
            ),
        ],
        # Réponse typée (correction 22) : le dict du service a exactement cette
        # forme — le client généré frontend ne doit plus la lire non typée.
        responses={status.HTTP_200_OK: serializers.SessionSignalsSerializer},
    )
    def get(self, request, *args, **kwargs):
        try:
            channel = self.request.query_params.get("channel")
            return Response(
                services.get_session_signals(
                    request.user,
                    self.kwargs["pk"],
                    channel=int(channel) if channel is not None else None,
                    start=self._float_param("start"),
                    end=self._float_param("end"),
                    max_points=(
                        int(self.request.query_params["max_points"])
                        if self.request.query_params.get("max_points")
                        else None
                    ),
                )
            )
        except services.AnalyticsServiceError as exc:
            return _service_error(exc)


class AthleteComparabilityView(generics.GenericAPIView):
    """Comparabilité de deux séances (``GET /athletes/{pk}/comparability/?a=&b=``).

    Niveau de comparabilité des setups (cinq niveaux de ``compare_setups``),
    statut des calibrations applicables de chaque séance, correspondance des
    modèles d'appareils et liste de caveats. Service unique de comparaison —
    les endpoints de progression (feature 12) passeront par lui.
    """

    permission_classes = [permissions.IsAuthenticated]
    queryset = AnalysisRun.objects.none()  # pour drf-spectacular (inférence modèle)
    http_method_names = ["get"]

    @extend_schema(
        operation_id="athletes_comparability",
        parameters=[
            OpenApiParameter("a", OpenApiTypes.UUID, required=True, description="Première séance."),
            OpenApiParameter("b", OpenApiTypes.UUID, required=True, description="Seconde séance."),
        ],
        responses={status.HTTP_200_OK: serializers.ComparabilitySerializer},
    )
    def get(self, request, *args, **kwargs):
        a = request.query_params.get("a")
        b = request.query_params.get("b")
        if not a or not b:
            raise exceptions.ValidationError({"a": ["Obligatoire."], "b": ["Obligatoire."]})
        try:
            return Response(
                services.compare_sessions(request.user, self.kwargs["athlete_pk"], a, b)
            )
        except services.AnalyticsServiceError as exc:
            return _service_error(exc)


class AthleteProgressView(generics.GenericAPIView):
    """Progression d'un indicateur (``GET /athletes/{pk}/progress/``, feature 12).

    Un point par séance terminée de la période ayant un run réussi courant et
    une valeur calculable (moyenne des résultats de portée ``window``), tri
    chronologique croissant. Chaque point porte son niveau de comparabilité
    avec la baseline (par défaut la plus ancienne séance analysée — épinglable
    via ``baseline``), sa calibration applicable et son drapeau ``artifact`` :
    le backend MARQUE, l'exclusion de la courbe est une règle d'affichage.

    Paramètres : ``metric`` (indicateur du tableau de bord), ``exercise``
    (uuid), ``from``/``to`` (dates ISO), ``baseline`` (uuid de séance).
    """

    permission_classes = [permissions.IsAuthenticated]
    queryset = AnalysisRun.objects.none()  # pour drf-spectacular (inférence modèle)
    http_method_names = ["get"]

    @extend_schema(
        operation_id="athletes_progress",
        parameters=[
            OpenApiParameter(
                "metric",
                OpenApiTypes.STR,
                enum=list(DASHBOARD_METRICS),
                description="Indicateur suivi (mêmes identifiants que le tableau de bord).",
            ),
            OpenApiParameter("exercise", OpenApiTypes.UUID, description="Exercice filtrant."),
            OpenApiParameter(
                "from", OpenApiTypes.STR, description="Borne basse de période (date ISO)."
            ),
            OpenApiParameter(
                "to", OpenApiTypes.STR, description="Borne haute de période (date ISO)."
            ),
            OpenApiParameter(
                "baseline",
                OpenApiTypes.UUID,
                description="Séance de référence des niveaux de comparabilité.",
            ),
        ],
        responses={status.HTTP_200_OK: serializers.AthleteProgressSerializer},
    )
    def get(self, request, *args, **kwargs):
        params = request.query_params
        try:
            data = services.get_athlete_progress(
                _readable_profile(request, self.kwargs["athlete_pk"]),
                metric=params.get("metric", "rms"),
                exercise=params.get("exercise"),
                period_from=params.get("from"),
                period_to=params.get("to"),
                baseline_session_id=params.get("baseline"),
            )
        except services.AnalyticsServiceError as exc:
            return _service_error(exc)
        return Response(data)


class AthleteBalanceView(generics.GenericAPIView):
    """Équilibre gauche/droite par muscle (``GET /athletes/{pk}/balance/``, feature 12).

    Moyennes par côté des résultats de portée ``window`` de la période (défaut :
    30 derniers jours), avec TOUJOURS les conditions de mesure (placement
    déclaré/détaillé, calibrations MVC applicables aux deux côtés, couverture
    des côtés). ``comparable`` est vrai uniquement si toutes les conditions
    sont réunies — sinon les caveats stables s'empilent et le frontend ne
    formule aucune conclusion.

    Paramètres : ``metric``, ``group`` (code de groupe musculaire),
    ``from``/``to`` (dates ISO).
    """

    permission_classes = [permissions.IsAuthenticated]
    queryset = AnalysisRun.objects.none()  # pour drf-spectacular (inférence modèle)
    http_method_names = ["get"]

    @extend_schema(
        operation_id="athletes_balance",
        parameters=[
            OpenApiParameter(
                "metric",
                OpenApiTypes.STR,
                enum=list(DASHBOARD_METRICS),
                description="Indicateur suivi (mêmes identifiants que le tableau de bord).",
            ),
            OpenApiParameter("group", OpenApiTypes.STR, description="Groupe musculaire filtrant."),
            OpenApiParameter(
                "from", OpenApiTypes.STR, description="Borne basse de période (date ISO)."
            ),
            OpenApiParameter(
                "to", OpenApiTypes.STR, description="Borne haute de période (date ISO)."
            ),
        ],
        responses={status.HTTP_200_OK: serializers.AthleteBalanceSerializer},
    )
    def get(self, request, *args, **kwargs):
        params = request.query_params
        try:
            data = services.get_athlete_balance(
                _readable_profile(request, self.kwargs["athlete_pk"]),
                metric=params.get("metric", "rms"),
                group=params.get("group"),
                period_from=params.get("from"),
                period_to=params.get("to"),
            )
        except services.AnalyticsServiceError as exc:
            return _service_error(exc)
        return Response(data)


class SessionInsightsView(generics.GenericAPIView):
    """Insights structurés d'une séance (``GET /sessions/{pk}/insights/``, F12).

    Cinq types TOUJOURS présents, ordre fixe (muscle, movement, fatigue,
    balance, progress) ; chaque insight porte sa suffisance de données et ses
    caveats stables — un insight ``insufficient`` a ses champs numériques à
    ``null``. Run affiché : le plus récent épinglé, sinon le plus récent réussi
    (même règle que ``get_session_analytics``). Erreurs : 409 si la séance n'est
    pas terminée, 404 si aucun run réussi (ou séance inconnue/inaccessible —
    l'existence n'est pas révélée). Lecture d'un non propriétaire tracée.
    """

    permission_classes = [permissions.IsAuthenticated]
    queryset = AnalysisRun.objects.none()  # pour drf-spectacular (inférence modèle)
    http_method_names = ["get"]

    @extend_schema(
        operation_id="sessions_insights",
        responses={status.HTTP_200_OK: serializers.SessionInsightsSerializer},
    )
    def get(self, request, *args, **kwargs):
        from apps.audit.services import record_event

        user = request.user
        try:
            data = insights.get_session_insights(user, self.kwargs["pk"])
        except services.AnalyticsServiceError as exc:
            return _service_error(exc)
        if data["session"].athlete.user_id != user.pk:
            record_event(
                user,
                "session.insights_viewed",
                data["run"],
                athlete=data["session"].athlete,
                request=request,
            )
        payload = {
            "run_id": data["run_id"],
            "algorithm_version": data["algorithm_version"],
            "insights": data["insights"],
        }
        return Response(payload)


class AnalysisRunDetailView(generics.GenericAPIView):
    """Un run par son identifiant (``GET`` / ``DELETE /api/v1/analytics/{id}/``).

    ``GET`` : la séance du run doit être lisible au scope ``analytics:read`` —
    sinon 404. ``DELETE`` : idem (404), puis écriture requise (scope
    ``sessions:write`` — sinon 403), suppression du run (cascade résultats et
    fichiers traités) et traçage ``analysis_run.deleted`` pour tous les acteurs.
    """

    permission_classes = [permissions.IsAuthenticated]
    queryset = AnalysisRun.objects.none()  # pour drf-spectacular (inférence modèle)
    serializer_class = serializers.AnalysisRunSerializer
    http_method_names = ["get", "delete"]

    @extend_schema(
        operation_id="analytics_run_detail",
        responses={status.HTTP_200_OK: serializers.AnalysisRunSerializer},
    )
    def get(self, request, *args, **kwargs):
        from apps.audit.services import record_event

        run = (
            AnalysisRun.objects.select_related("session__athlete")
            .filter(pk=self.kwargs["pk"])
            .first()
        )
        if run is None:
            raise exceptions.NotFound("Ressource introuvable.")
        from core.access import can_access_athlete
        from core.scopes import ANALYTICS_READ

        if not can_access_athlete(request.user, run.session.athlete, ANALYTICS_READ.name):
            raise exceptions.NotFound("Ressource introuvable.")
        if request.user.pk != str(run.session.athlete.user_id):
            record_event(
                request.user,
                "session.analytics_viewed",
                run,
                athlete=run.session.athlete,
                request=request,
            )
        return Response(self.get_serializer(run).data)

    @extend_schema(
        operation_id="analytics_run_destroy",
        request=None,  # pas de corps : l'action est portée par l'URL
        responses={status.HTTP_204_NO_CONTENT: None},
    )
    def destroy(self, request, *args, **kwargs):
        from apps.audit.services import record_event
        from core.access import can_access_athlete
        from core.scopes import ANALYTICS_READ, SESSIONS_WRITE

        run = (
            AnalysisRun.objects.select_related("session__athlete")
            .filter(pk=self.kwargs["pk"])
            .first()
        )
        if run is None:
            raise exceptions.NotFound("Ressource introuvable.")
        athlete = run.session.athlete
        # Même règle de visibilité que le GET : la séance doit être lisible
        # au scope ``analytics:read`` — sinon 404 (existence non révélée).
        if not can_access_athlete(request.user, athlete, ANALYTICS_READ.name):
            raise exceptions.NotFound("Ressource introuvable.")
        if not can_access_athlete(request.user, athlete, SESSIONS_WRITE.name):
            return _service_error(
                services.AnalyticsServiceError(
                    "forbidden",
                    "Vous n'avez pas le droit de supprimer les runs d'analyse de ce sportif.",
                )
            )
        try:
            services.delete_run(request.user, self.kwargs["pk"])
        except services.AnalyticsServiceError as exc:
            return _service_error(exc)
        # Traçage de la suppression pour TOUS les acteurs (mutation sensible).
        record_event(
            request.user,
            "analysis_run.deleted",
            run,
            athlete=athlete,
            request=request,
        )
        return Response(status=status.HTTP_204_NO_CONTENT)

    # DRF dispatche la vue via l'attribut ``delete`` (``GenericAPIView`` ne
    # dispatch pas ``destroy``) : alias vers la méthode métier ``destroy`` —
    # même motif que ``RetrieveUpdateDestroyAPIView`` (``delete`` → ``destroy``).
    delete = destroy


class AdminReprocessCreateView(generics.GenericAPIView):
    """Retraitement en masse (``POST /api/v1/admin/reprocess/``, admin).

    Sélection par version d'algorithme, période, athlète, type de séance ;
    dispatch par lots avec rate limit. La réponse immédiate est le rapport du
    job (souvent ``status=running``) ; l'état final se consulte via
    ``GET /api/v1/admin/reprocess/{id}/``.
    """

    permission_classes = [permissions.IsAdminUser]
    queryset = AnalysisRun.objects.none()  # pour drf-spectacular (inférence modèle)
    http_method_names = ["post"]

    @extend_schema(
        operation_id="admin_reprocess_create",
        request=serializers.ReprocessCreateSerializer,
        responses={status.HTTP_201_CREATED: serializers.ReprocessReportSerializer},
    )
    def post(self, request, *args, **kwargs):
        payload = serializers.ReprocessCreateSerializer(data=request.data)
        payload.is_valid(raise_exception=True)
        criteria = {k: v for k, v in payload.validated_data.items() if v is not None}
        try:
            job = services.create_reprocess_job(request.user, criteria)
        except services.AnalyticsServiceError as exc:
            return _service_error(exc)
        return Response(services.reprocess_report(str(job.pk)), status=status.HTTP_201_CREATED)


class AdminReprocessReportView(generics.GenericAPIView):
    """Rapport d'un job de retraitement (``GET /api/v1/admin/reprocess/{id}/``, admin)."""

    permission_classes = [permissions.IsAdminUser]
    queryset = AnalysisRun.objects.none()  # pour drf-spectacular (inférence modèle)
    http_method_names = ["get"]

    @extend_schema(
        operation_id="admin_reprocess_report",
        responses={status.HTTP_200_OK: serializers.ReprocessReportSerializer},
    )
    def get(self, request, *args, **kwargs):
        try:
            return Response(services.reprocess_report(self.kwargs["pk"]))
        except services.AnalyticsServiceError as exc:
            return _service_error(exc)


class AssistantStatusView(generics.GenericAPIView):
    """Statut de l'assistant structuré (``GET /api/v1/assistant/``, F12).

    Derrière le réglage ``AI_ASSISTANT_ENABLED`` : désactivé, les deux routes
    assistant renvoient 404 (la fonctionnalité est absente, pas désactivée).
    ``suggested_questions`` porte les identifiants d'intentions — le frontend
    les affine en libellés.
    """

    permission_classes = [permissions.IsAuthenticated]
    queryset = AnalysisRun.objects.none()  # pour drf-spectacular (inférence modèle)
    http_method_names = ["get"]

    @extend_schema(
        operation_id="assistant_status",
        responses={status.HTTP_200_OK: serializers.AssistantStatusSerializer},
    )
    def get(self, request, *args, **kwargs):
        if not _assistant_enabled():
            raise exceptions.NotFound("Ressource introuvable.")
        return Response(
            {
                "enabled": True,
                "suggested_questions": list(assistant.SUGGESTED_QUESTIONS),
            }
        )


class AssistantQueryView(generics.GenericAPIView):
    """Question à l'assistant structuré (``POST /api/v1/assistant/query/``, F12).

    L'assistant ne reçoit que des résultats structurés déjà calculés (jamais de
    brut) et ne renvoie que des données lisibles au scope ``analytics:read``.
    Ordre des contrôles : validation du corps → contexte mutuellement exclusif
    (400 ``invalid_context``) → sportif lisible (404 sinon, existence non
    révélée) → REFUS MÉDICAL avant la classification d'intention. La réponse ne
    contient jamais de texte libre : ``answer`` est un payload structuré ou
    ``null``, les ``caveats`` stables portent les réserves. Lecture d'un non
    propriétaire tracée (``assistant.query``).
    """

    permission_classes = [permissions.IsAuthenticated]
    queryset = AnalysisRun.objects.none()  # pour drf-spectacular (inférence modèle)
    http_method_names = ["post"]

    @extend_schema(
        operation_id="assistant_query",
        request=serializers.AssistantQueryRequestSerializer,
        responses={status.HTTP_200_OK: serializers.AssistantQueryResponseSerializer},
    )
    def post(self, request, *args, **kwargs):
        from apps.audit.services import record_event

        if not _assistant_enabled():
            raise exceptions.NotFound("Ressource introuvable.")
        payload = serializers.AssistantQueryRequestSerializer(data=request.data)
        payload.is_valid(raise_exception=True)
        data = payload.validated_data
        try:
            result = assistant.run_assistant_query(
                request.user,
                athlete_id=data["athlete_id"],
                question=data["question"],
                session_id=data.get("session_id"),
                period=data.get("period") or None,
            )
        except services.AnalyticsServiceError as exc:
            return _service_error(exc)
        profile = result.pop("profile")
        if profile.user_id != request.user.pk:
            record_event(
                request.user,
                "assistant.query",
                profile,
                athlete=profile,
                metadata={"intent": result["intent"], "refusal": result["refusal"] is not None},
                request=request,
            )
        return Response(result)


def _assistant_enabled() -> bool:
    from django.conf import settings

    return bool(getattr(settings, "AI_ASSISTANT_ENABLED", False))
