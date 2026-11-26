"""Tests de l'API des offres tarifaires (``GET /api/v1/plans/``).

La liste n'est PAS paginée (réponse brute — liste courte, cf. AGENT.md) et
publiques (sans JWT). Les offres seedées (migration 0002) sont présentes.
"""

from apps.subscriptions.tests.factories import PlanFactory


class TestPlansList:
    def test_anonymous_allowed(self, client):
        response = client.get("/api/v1/plans/")
        assert response.status_code == 200
        # Réponse brute — un tableau, jamais une enveloppe paginée.
        assert isinstance(response.json(), list)

    def test_seeded_essential_is_present(self, client):
        response = client.get("/api/v1/plans/")
        assert response.status_code == 200
        slugs = [plan["slug"] for plan in response.json()]
        assert "essential" in slugs

    def test_only_active_plans_are_returned(self, client):
        PlanFactory(slug="visible-plan", is_active=True)
        PlanFactory(slug="hidden-plan", is_active=False)
        response = client.get("/api/v1/plans/")
        assert response.status_code == 200
        slugs = [plan["slug"] for plan in response.json()]
        assert "visible-plan" in slugs
        assert "hidden-plan" not in slugs

    def test_order_by_sort_order(self, client):
        PlanFactory(slug="z-last", sort_order=50)
        PlanFactory(slug="a-first", sort_order=-50)
        response = client.get("/api/v1/plans/")
        assert response.status_code == 200
        slugs = [plan["slug"] for plan in response.json()]
        assert slugs.index("a-first") < slugs.index("z-last")
        # Le tri respecte l'ordre d'affichage : les plans seedés suivent leurs
        # propres sort_order (1, 2, 3) et restent avant les deux fictifs ci-dessus.
        assert slugs.index("essential") < slugs.index("z-last")

    def test_price_and_quotas_are_reflected(self, client):
        response = client.get("/api/v1/plans/")
        assert response.status_code == 200
        body = {plan["slug"]: plan for plan in response.json()}
        athlete = body["athlete"]
        assert athlete["price_monthly_cents"] == 990
        assert athlete["price_annual_cents"] == 7900
        assert athlete["currency"] == "EUR"
        # Essentiel : gratuit, 3 athlètes, 3 séances/mois, 100 Mo.
        essential = body["essential"]
        assert essential["price_monthly_cents"] == 0
        assert essential["max_athletes"] == 3
        assert essential["max_sessions_per_month"] == 3
        assert essential["max_storage_mb"] == 100
        # Coach : 5 athlètes, 5120 Mo.
        coach = body["coach"]
        assert coach["max_athletes"] == 5
        assert coach["max_storage_mb"] == 5120

    def test_anonymous_and_authenticated_see_identical_view(self, client):
        from apps.accounts.tests.factories import UserFactory
        from apps.accounts.tests.helpers import auth_headers

        response_anon = client.get("/api/v1/plans/")
        user = UserFactory()
        response_auth = client.get("/api/v1/plans/", **auth_headers(user))
        assert response_anon.status_code == 200
        assert response_auth.status_code == 200
        assert response_anon.json() == response_auth.json()
