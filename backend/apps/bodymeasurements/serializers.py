"""Sérialiseurs de la feature 17 (app ``bodymeasurements``).

Conventions de la plateforme (même motif que ``apps.bodyweight``) :
``ModelSerializer`` à champs explicites pour la sortie, sérialiseurs
d'entrée séparés (``COMPONENT_SPLIT_REQUEST``) ; les masses/tours sont des
``Decimal`` émis en NOMBRES JSON (``coerce_to_string=False``).

La validation des points (codes du catalogue, côté des points bilatéraux,
doublons dans une séance) vit ici — le catalogue ``sites.py`` est la source.
AUCUNE borne de valeur n'est appliquée : la saisie est libre.
"""

from drf_spectacular.utils import extend_schema_field
from rest_framework import serializers

from apps.bodymeasurements.models import MeasurementEntry
from apps.bodymeasurements.sites import SIDES, SITE_BY_CODE, SITE_CODES, SITE_VIEWS


class MeasurementValueInputSerializer(serializers.Serializer):
    """Une valeur : point du catalogue + côté (points bilatéraux) + tour (cm)."""

    site_code = serializers.ChoiceField(choices=SITE_CODES)
    #: Côté d'un point bilatéral (``left``/``right``) — absent/vide pour le
    #: tronc. Contrôlé par ``validate_values_list`` (cohérence catalogue).
    side = serializers.CharField(required=False, allow_blank=True, max_length=5)
    value_cm = serializers.DecimalField(max_digits=5, decimal_places=1, coerce_to_string=False)


def validate_values_list(values: list[dict]) -> list[dict]:
    """Valide une liste de valeurs : non vide, côtés cohérents, pas de doublon.

    ``ValidationError`` à message PLAT (pas de dict) : levée depuis
    ``validate_values``, DRF l'accroche directement au champ ``values``
    (un dict produirait une imbrication ``values.values``).

    - points BILATÉRAUX (membres) : ``side`` obligatoire (``left``/``right``) ;
    - points du TRONC : ``side`` doit rester vide ;
    - une valeur unique par (point, côté) par séance.

    Aucune borne de valeur : la saisie libre est l'attendu produit.
    """
    if not values:
        raise serializers.ValidationError("Au moins une mensuration est requise.")
    seen: set[tuple[str, str]] = set()
    for item in values:
        code = item["site_code"]
        side = item.get("side", "")
        site = SITE_BY_CODE[code]
        if site.bilateral and side not in SIDES:
            raise serializers.ValidationError(
                f"{site.label_fr} : précisez le côté mesuré (gauche ou droite)."
            )
        if not site.bilateral and side != "":
            raise serializers.ValidationError(f"{site.label_fr} : ce point se mesure sans côté.")
        key = (code, side)
        if key in seen:
            detail = f" (côté {side})" if side else ""
            raise serializers.ValidationError(
                f"Le point « {site.label_fr} »{detail} apparaît plusieurs fois dans la séance."
            )
        seen.add(key)
    return values


class MeasurementEntryCreateSerializer(serializers.Serializer):
    """Création d'une séance : ``measured_on`` optionnel (défaut : aujourd'hui)."""

    measured_on = serializers.DateField(required=False)
    notes = serializers.CharField(required=False, allow_blank=True, max_length=500)
    values = MeasurementValueInputSerializer(many=True)

    def validate_values(self, values):
        return validate_values_list(values)


class MeasurementEntryUpdateSerializer(serializers.Serializer):
    """Mise à jour partielle (tous les champs optionnels).

    ``values`` présent = REMPLACEMENT COMPLET des valeurs de la séance
    (simple et prévisible — pas de fusion) ; la même validation que la
    création s'applique (non vide, côtés cohérents, pas de doublon).
    """

    measured_on = serializers.DateField(required=False)
    notes = serializers.CharField(required=False, allow_blank=True, max_length=500)
    values = MeasurementValueInputSerializer(many=True, required=False)

    def validate_values(self, values):
        return validate_values_list(values)


class MeasurementValueSerializer(serializers.Serializer):
    """Valeur telle qu'exposée (liste et détail).

    ``side`` : côté d'une valeur bilatérale (``left``/``right``) — chaîne vide
    pour les points du tronc.
    """

    site_code = serializers.CharField()
    side = serializers.CharField()
    value_cm = serializers.DecimalField(max_digits=5, decimal_places=1, coerce_to_string=False)


class MeasurementEntrySerializer(serializers.ModelSerializer):
    """Séance de mensurations telle qu'exposée (valeurs triées par catalogue)."""

    values = serializers.SerializerMethodField()

    class Meta:
        model = MeasurementEntry
        fields = ("id", "measured_on", "notes", "values", "created_at")
        read_only_fields = fields

    @extend_schema_field(MeasurementValueSerializer(many=True))
    def get_values(self, entry) -> list[dict]:
        """Valeurs de la séance, ordre du catalogue puis côté (affichages stables)."""
        ordered = sorted(
            entry.values.all(),
            key=lambda value: (
                SITE_BY_CODE[value.site_code].order,
                SIDES.index(value.side) if value.side in SIDES else -1,
            ),
        )
        return MeasurementValueSerializer(ordered, many=True).data


class MeasurementSiteSerializer(serializers.Serializer):
    """Point du catalogue tel qu'exposé (``GET .../body-measurements/sites/``).

    Les libellés/repères sont des DONNÉES (comme les noms d'exercices) : le
    frontend choisit ``label_fr``/``label_en`` et ``hint_fr``/``hint_en`` selon
    la langue. ``bilateral`` indique si le point se mesure par côté (membres).
    Les coordonnées de rendu sur le mannequin sont la responsabilité du
    frontend (il ne porte aucune coordonnée ici).
    """

    code = serializers.CharField()
    label_fr = serializers.CharField()
    label_en = serializers.CharField()
    hint_fr = serializers.CharField()
    hint_en = serializers.CharField()
    view = serializers.ChoiceField(choices=SITE_VIEWS)
    bilateral = serializers.BooleanField()
    order = serializers.IntegerField()


class MeasurementPointSerializer(serializers.Serializer):
    """Point d'une série de suivi (date + valeur cm)."""

    date = serializers.DateField()
    value_cm = serializers.DecimalField(max_digits=5, decimal_places=1, coerce_to_string=False)


class MeasurementSiteSeriesSerializer(serializers.Serializer):
    """Série de suivi d'un point ET D'UN CÔTÉ (uniquement les points avec données).

    Un point bilatéral produit une série PAR côté (chaque côté a sa propre
    courbe) ; les points du tronc portent ``side`` vide.
    """

    site_code = serializers.CharField()
    side = serializers.CharField()
    points = MeasurementPointSerializer(many=True)
    latest_cm = serializers.DecimalField(max_digits=5, decimal_places=1, coerce_to_string=False)
    latest_on = serializers.DateField()
    #: Écart vs la séance précédente (cm) — ``None`` sous deux séances.
    delta_cm = serializers.DecimalField(
        max_digits=5, decimal_places=1, coerce_to_string=False, allow_null=True
    )
    sessions = serializers.IntegerField()


class MeasurementProgressSerializer(serializers.Serializer):
    """Synthèse de suivi (réponse de ``GET .../body-measurements/progress/``).

    Tous les calculs (dernière valeur, écart, compteur) sont SERVEUR : le
    frontend affiche, il ne recalcule rien.
    """

    session_count = serializers.IntegerField()
    last_measured_on = serializers.DateField(allow_null=True)
    sites = MeasurementSiteSeriesSerializer(many=True)
