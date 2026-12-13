"""Sérialiseurs de la feature 17 (app ``bodymeasurements``).

Conventions de la plateforme (même motif que ``apps.bodyweight``) :
``ModelSerializer`` à champs explicites pour la sortie, sérialiseurs
d'entrée séparés (``COMPONENT_SPLIT_REQUEST``) ; les masses/tours sont des
``Decimal`` émis en NOMBRES JSON (``coerce_to_string=False``).

La validation des points (codes du catalogue, bornes PAR point en cm,
doublons dans une séance) vit ici — le catalogue ``sites.py`` est la source.
"""

from drf_spectacular.utils import extend_schema_field
from rest_framework import serializers

from apps.bodymeasurements.models import MeasurementEntry
from apps.bodymeasurements.sites import SITE_BY_CODE, SITE_CODES, SITE_VIEWS


class MeasurementValueInputSerializer(serializers.Serializer):
    """Une valeur de séance : point du catalogue + tour de mètre (cm)."""

    site_code = serializers.ChoiceField(choices=SITE_CODES)
    value_cm = serializers.DecimalField(max_digits=5, decimal_places=1, coerce_to_string=False)


def validate_values_list(values: list[dict]) -> list[dict]:
    """Valide une liste de valeurs : non vide, codes uniques, bornes par point.

    ``ValidationError`` à message PLAT (pas de dict) : levée depuis
    ``validate_values``, DRF l'accroche directement au champ ``values``
    (un dict produirait une imbrication ``values.values``). Message
    explicite avec le nom du point et ses bornes (anti-erreur de frappe,
    même esprit que les bornes du poids).
    """
    if not values:
        raise serializers.ValidationError("Au moins une mensuration est requise.")
    seen: set[str] = set()
    for item in values:
        code = item["site_code"]
        if code in seen:
            raise serializers.ValidationError(
                f"Le point « {code} » apparaît plusieurs fois dans la séance."
            )
        seen.add(code)
        site = SITE_BY_CODE[code]
        value = item["value_cm"]
        if not site.min_cm <= value <= site.max_cm:
            raise serializers.ValidationError(
                f"{site.label_fr} : {value} cm hors bornes ({site.min_cm}–{site.max_cm} cm)."
            )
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
    création s'applique (non vide, codes uniques, bornes par point).
    """

    measured_on = serializers.DateField(required=False)
    notes = serializers.CharField(required=False, allow_blank=True, max_length=500)
    values = MeasurementValueInputSerializer(many=True, required=False)

    def validate_values(self, values):
        return validate_values_list(values)


class MeasurementValueSerializer(serializers.Serializer):
    """Valeur telle qu'exposée (liste et détail)."""

    site_code = serializers.CharField()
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
        """Valeurs de la séance, dans l'ordre du catalogue (affichages stables)."""
        ordered = sorted(entry.values.all(), key=lambda value: SITE_BY_CODE[value.site_code].order)
        return MeasurementValueSerializer(ordered, many=True).data


class MeasurementSiteSerializer(serializers.Serializer):
    """Point du catalogue tel qu'exposé (``GET .../body-measurements/sites/``).

    Les libellés/repères sont des DONNÉES (comme les noms d'exercices) : le
    frontend choisit ``label_fr``/``label_en`` et ``hint_fr``/``hint_en`` selon
    la langue. Les coordonnées de rendu sur le mannequin sont la responsabilité
    du frontend (il ne porte aucune coordonnée ici).
    """

    code = serializers.CharField()
    label_fr = serializers.CharField()
    label_en = serializers.CharField()
    hint_fr = serializers.CharField()
    hint_en = serializers.CharField()
    view = serializers.ChoiceField(choices=SITE_VIEWS)
    min_cm = serializers.DecimalField(max_digits=5, decimal_places=1, coerce_to_string=False)
    max_cm = serializers.DecimalField(max_digits=5, decimal_places=1, coerce_to_string=False)
    order = serializers.IntegerField()


class MeasurementPointSerializer(serializers.Serializer):
    """Point d'une série de suivi (date + valeur cm)."""

    date = serializers.DateField()
    value_cm = serializers.DecimalField(max_digits=5, decimal_places=1, coerce_to_string=False)


class MeasurementSiteSeriesSerializer(serializers.Serializer):
    """Série de suivi d'un point (uniquement les points avec données)."""

    site_code = serializers.CharField()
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
