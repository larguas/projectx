"""Sérialiseurs de la feature 15 (app ``bodyweight``).

Conventions de la plateforme : ``ModelSerializer`` à champs explicites ;
``COMPONENT_SPLIT_REQUEST`` du schéma — les sérialiseurs d'entrée
(``*CreateSerializer`` / ``*UpdateSerializer`` / ``WeightPlanInputSerializer``)
sont séparés des sérialiseurs de sortie.

Les masses sont des ``Decimal`` : déclarés avec ``coerce_to_string=False``
pour émettre des NOMBRES JSON (même motif que ``workouts.target_weight``,
feature 05) — le graphique frontend les consomme tels quels.
"""

from rest_framework import serializers

from apps.bodyweight.models import WEIGHT_MAX_KG, WEIGHT_MIN_KG, WeightEntry, WeightPlan


class WeightEntrySerializer(serializers.ModelSerializer):
    """Pesée telle qu'exposée (liste et détail)."""

    weight_kg = serializers.DecimalField(
        max_digits=5,
        decimal_places=2,
        coerce_to_string=False,
        min_value=WEIGHT_MIN_KG,
        max_value=WEIGHT_MAX_KG,
    )

    class Meta:
        model = WeightEntry
        fields = ("id", "measured_on", "weight_kg", "notes", "created_at")
        read_only_fields = fields


class WeightEntryCreateSerializer(serializers.Serializer):
    """Création d'une pesée : ``measured_on`` optionnel (défaut : aujourd'hui)."""

    measured_on = serializers.DateField(required=False)
    weight_kg = serializers.DecimalField(
        max_digits=5,
        decimal_places=2,
        coerce_to_string=False,
        min_value=WEIGHT_MIN_KG,
        max_value=WEIGHT_MAX_KG,
    )
    notes = serializers.CharField(required=False, allow_blank=True, max_length=500)


class WeightEntryUpdateSerializer(serializers.Serializer):
    """Mise à jour partielle d'une pesée (tous les champs optionnels)."""

    measured_on = serializers.DateField(required=False)
    weight_kg = serializers.DecimalField(
        required=False,
        max_digits=5,
        decimal_places=2,
        coerce_to_string=False,
        min_value=WEIGHT_MIN_KG,
        max_value=WEIGHT_MAX_KG,
    )
    notes = serializers.CharField(required=False, allow_blank=True, max_length=500)


class WeightPlanSerializer(serializers.ModelSerializer):
    """Plan de suivi tel qu'exposé (``interval_days`` : valeur calculée)."""

    # ``coerce_to_string=False`` : masse émise en NOMBRE JSON (comme les
    # sérialiseurs d'entrée) — le formulaire frontend la relit telle quelle.
    target_weight_kg = serializers.DecimalField(
        max_digits=5,
        decimal_places=2,
        coerce_to_string=False,
        min_value=WEIGHT_MIN_KG,
        max_value=WEIGHT_MAX_KG,
        allow_null=True,
    )

    class Meta:
        model = WeightPlan
        fields = (
            "target_weight_kg",
            "frequency",
            "custom_interval_days",
            "reminders_enabled",
            "interval_days",
        )
        read_only_fields = fields


class WeightPlanInputSerializer(serializers.Serializer):
    """Mise à jour du plan (PUT) : champs optionnels, appliqués si présents.

    Validation croisée : ``custom_interval_days`` est REQUIS pour la
    fréquence ``custom`` (2 à 180 jours) et ignoré (remis à ``None``) pour
    les fréquences prédéfinies — le frontend envoie toujours le formulaire
    complet, la normalisation ici protège aussi les API clients directes.
    """

    target_weight_kg = serializers.DecimalField(
        required=False,
        allow_null=True,
        max_digits=5,
        decimal_places=2,
        coerce_to_string=False,
        min_value=WEIGHT_MIN_KG,
        max_value=WEIGHT_MAX_KG,
    )
    frequency = serializers.ChoiceField(choices=WeightPlan.Frequency.choices, required=False)
    custom_interval_days = serializers.IntegerField(
        required=False, allow_null=True, min_value=2, max_value=180
    )
    reminders_enabled = serializers.BooleanField(required=False)

    def validate(self, attrs: dict) -> dict:
        data = dict(attrs)
        frequency = data.get("frequency")
        interval = data.get("custom_interval_days")
        if frequency == WeightPlan.Frequency.CUSTOM:
            if interval is None:
                raise serializers.ValidationError(
                    {
                        "custom_interval_days": [
                            "L'intervalle est requis pour une fréquence personnalisée."
                        ]
                    }
                )
        elif "custom_interval_days" in data:
            data["custom_interval_days"] = None
        return data


class WeightPointSerializer(serializers.Serializer):
    """Point de la série de progression (date + masse)."""

    date = serializers.DateField()
    weight_kg = serializers.DecimalField(
        max_digits=5,
        decimal_places=2,
        coerce_to_string=False,
        min_value=WEIGHT_MIN_KG,
        max_value=WEIGHT_MAX_KG,
    )


class CheckInStatusSerializer(serializers.Serializer):
    """État du check-in pondéral (invité à peser ou non)."""

    due = serializers.BooleanField()
    next_due_on = serializers.DateField()
    days_overdue = serializers.IntegerField()
    interval_days = serializers.IntegerField()
    reminders_enabled = serializers.BooleanField()


class BodyWeightProgressSerializer(serializers.Serializer):
    """Synthèse de progression (réponse de ``GET .../body-weight/progress/``)."""

    current_weight_kg = serializers.DecimalField(
        max_digits=5, decimal_places=2, coerce_to_string=False, allow_null=True
    )
    target_weight_kg = serializers.DecimalField(
        max_digits=5, decimal_places=2, coerce_to_string=False, allow_null=True
    )
    distance_to_goal_kg = serializers.DecimalField(
        max_digits=5, decimal_places=2, coerce_to_string=False, allow_null=True
    )
    direction = serializers.ChoiceField(
        choices=(("lose", "Perdre"), ("gain", "Prendre"), ("maintain", "Maintenir")),
        allow_null=True,
    )
    trend_kg_per_week = serializers.FloatField(allow_null=True)
    trend_percent_per_week = serializers.FloatField(allow_null=True)
    entry_count = serializers.IntegerField()
    first_logged_on = serializers.DateField(allow_null=True)
    last_logged_on = serializers.DateField(allow_null=True)
    points = WeightPointSerializer(many=True)
    check_in = CheckInStatusSerializer()
