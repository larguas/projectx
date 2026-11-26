"""Seed des offres tarifaires de la feature 13 (abonnements).

Choix documenté — migration de données plutôt que fixture :
- exécutée automatiquement par ``migrate`` dans TOUS les environnements
  (dev, tests, prod), sans étape ``loaddata`` à ne pas oublier ;
- idempotente : ``get_or_create`` sur le slug (contrainte d'unicité) — relancer
  la migration ne crée aucune ligne en double ;
- le catalogue est donc présent dès la première migration, y compris en base
  de test (critère d'acceptation : ``GET /api/v1/plans/`` sur un checkout vide,
  ``me`` sans abonnement → ``essential``).

Les valeurs reflètent le spec (F04/F19) : « Essentiel gratuit — 3 séances/mois »,
« Athlète 9,90 €/mois ou 79 €/an », « Coach 29 €/mois ou 239 €/an, jusqu'à 5
athlètes ». Les features, le nom et l'accroche sont des chaînes d'affichage (par
langue) ; les prix sont en centimes EUR.
"""

from django.db import migrations


def seed_plans(apps, schema_editor):
    Plan = apps.get_model("subscriptions", "Plan")
    Plan.objects.get_or_create(
        slug="essential",
        defaults={
            "name": {"fr": "Essentiel", "en": "Essential"},
            "tagline": {"fr": "3 séances par mois", "en": "3 sessions per month"},
            "features": {
                "fr": ["3 séances par mois", "Lecture de vos données", "3 sportifs au maximum"],
                "en": ["3 sessions per month", "Your data read access", "Up to 3 athletes"],
            },
            "entitlements": ["basic"],
            "price_monthly_cents": 0,
            "price_annual_cents": 0,
            "max_athletes": 3,
            "max_sessions_per_month": 3,
            "max_storage_mb": 100,
            "is_recommended": False,
            "sort_order": 1,
        },
    )
    Plan.objects.get_or_create(
        slug="athlete",
        defaults={
            "name": {"fr": "Athlète", "en": "Athlete"},
            "tagline": {
                "fr": "9,90 €/mois ou 79 €/an — recommandé",
                "en": "€9.90/month or €79/year — recommended",
            },
            "features": {
                "fr": [
                    "Analyses et qualité",
                    "Insights et assistant",
                    "Sportifs illimités",
                    "1 Go de stockage",
                ],
                "en": [
                    "Analytics and quality",
                    "Insights and assistant",
                    "Unlimited athletes",
                    "1 GB storage",
                ],
            },
            "entitlements": ["basic", "analytics", "insights"],
            "price_monthly_cents": 990,
            "price_annual_cents": 7900,
            "max_athletes": None,
            "max_sessions_per_month": None,
            "max_storage_mb": 1024,
            "is_recommended": True,
            "sort_order": 2,
        },
    )
    Plan.objects.get_or_create(
        slug="coach",
        defaults={
            "name": {"fr": "Coach", "en": "Coach"},
            "tagline": {
                "fr": "29 €/mois ou 239 €/an — jusqu'à 5 athlètes",
                "en": "€29/month or €239/year — up to 5 athletes",
            },
            "features": {
                "fr": [
                    "Espace coach",
                    "Analyses et qualité",
                    "Insights et assistant",
                    "Jusqu'à 5 athlètes",
                ],
                "en": [
                    "Coach space",
                    "Analytics and quality",
                    "Insights and assistant",
                    "Up to 5 athletes",
                ],
            },
            "entitlements": ["basic", "analytics", "insights", "coach"],
            "price_monthly_cents": 2900,
            "price_annual_cents": 23900,
            "max_athletes": 5,
            "max_sessions_per_month": None,
            "max_storage_mb": 5120,
            "is_recommended": False,
            "sort_order": 3,
        },
    )


def remove_plans(apps, schema_editor):
    Plan = apps.get_model("subscriptions", "Plan")
    Plan.objects.filter(slug__in=["essential", "athlete", "coach"]).delete()


class Migration(migrations.Migration):
    dependencies = [
        ("subscriptions", "0001_initial"),
    ]

    operations = [
        migrations.RunPython(seed_plans, remove_plans),
    ]
