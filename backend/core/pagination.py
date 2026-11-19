"""Pagination et tri serveur par défaut de l'API.

- ``DefaultPagination`` : page numérotée sur toutes les listes ;
- ``apply_sorting`` / ``sorting_query_parameters`` : tri serveur optionnel des
  listes via les paramètres de requête ``sort_by`` + ``order`` (les vues
  déclarent chacune leur liste blanche de champs triables).
"""

from collections.abc import Mapping, Sequence
from typing import Any

from django.conf import settings
from django.db.models import F
from django.db.models.query import QuerySet
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter
from rest_framework.exceptions import APIException
from rest_framework.pagination import PageNumberPagination


class DefaultPagination(PageNumberPagination):
    page_size = settings.DEFAULT_PAGE_SIZE
    page_size_query_param = "page_size"
    max_page_size = 200


class InvalidSortError(APIException):
    """Tri serveur invalide (``sort_by`` hors liste autorisée ou ``order`` hors asc/desc).

    Le handler global (``core.exceptions``) lit ``stable_code`` pour renvoyer
    le code stable ``invalid_sort`` au lieu du 400 générique.
    """

    status_code = 400
    stable_code = "invalid_sort"
    default_detail = "Paramètre de tri invalide."


def apply_sorting(
    queryset: QuerySet,
    request: Any,
    allowed_fields: Mapping[str, str | Sequence[str]],
) -> QuerySet:
    """Applique le tri serveur demandé sur une liste (``sort_by`` + ``order``).

    - sans paramètre : queryset inchangé — l'ordre par défaut du modèle
      (``Meta.ordering``) s'applique tel quel ;
    - ``sort_by`` absent de la liste autorisée, ou ``order`` hors
      ``asc``/``desc`` → 400 ``invalid_sort`` (``InvalidSortError``) ; un
      ``order`` invalide sans ``sort_by`` est ignoré (le tri n'est pas demandé) ;
    - les valeurs NULL sont TOUJOURS triées en fin de liste, quel que soit le
      sens (Postgres : ``NULLS LAST``) — ex. une séance sans ``started_at``
      reste en fin de liste en ``asc`` comme en ``desc``.

    ``allowed_fields`` associe chaque nom public (valeur acceptée pour
    ``sort_by``) au ou aux chemins de colonnes utilisés pour trier : un champ
    affiché peut être dérivé de plusieurs colonnes (ex. un nom d'affichage sur
    ``user__last_name`` + ``user__first_name``).
    """
    sort_by = request.query_params.get("sort_by")
    if not sort_by:
        return queryset
    order = request.query_params.get("order", "asc")
    columns = allowed_fields.get(sort_by)
    if columns is None:
        raise InvalidSortError(
            {
                "sort_by": [
                    f"Le champ « {sort_by} » n'est pas triable sur cette liste "
                    f"(champs autorisés : {', '.join(sorted(allowed_fields))})."
                ]
            }
        )
    if order not in ("asc", "desc"):
        raise InvalidSortError(
            {"order": ["Le paramètre « order » doit valoir « asc » ou « desc »."]}
        )
    if isinstance(columns, str):
        columns = (columns,)
    if order == "desc":
        terms = [F(column).desc(nulls_last=True) for column in columns]
    else:
        terms = [F(column).asc(nulls_last=True) for column in columns]
    return queryset.order_by(*terms)


def sorting_query_parameters(allowed_fields: Mapping[str, Any]) -> list[OpenApiParameter]:
    """Paramètres OpenAPI du tri serveur (``sort_by`` + ``order``).

    À passer à ``@extend_schema(parameters=…)`` sur la méthode ``get`` des vues
    qui exposent le tri — les réponses d'erreur restent injectées par
    ``EMGAutoSchema``.
    """
    return [
        OpenApiParameter(
            "sort_by",
            OpenApiTypes.STR,
            location=OpenApiParameter.QUERY,
            description=(
                "Champ de tri (valeurs autorisées ci-dessous). Sans ce paramètre, "
                "l'ordre par défaut de la liste est conservé."
            ),
            enum=list(allowed_fields),
        ),
        OpenApiParameter(
            "order",
            OpenApiTypes.STR,
            location=OpenApiParameter.QUERY,
            description=(
                "Sens du tri : « asc » (croissant, défaut) ou « desc » "
                "(décroissant). Sans effet si « sort_by » est absent ; les valeurs "
                "NULL sont toujours triées en fin de liste."
            ),
            enum=["asc", "desc"],
        ),
    ]
