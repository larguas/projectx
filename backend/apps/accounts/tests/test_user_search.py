"""Tests de la recherche d'utilisateurs ``GET /api/v1/users/search/?q=…`` (feature 02).

La recherche sert aux invitations d'équipe : l'email est cherchable mais jamais
renvoyé ; liste plate plafonnée à 20 résultats, ordonnée par nom.
"""

from apps.accounts.tests.factories import UserFactory
from apps.accounts.tests.helpers import auth_headers

SEARCH_URL = "/api/v1/users/search/"


class TestUserSearch:
    def test_search_by_first_name_case_insensitive_and_ordered(self, client):
        user = UserFactory()
        # Mêmes prénoms, noms différents : la réponse est ordonnée par nom.
        UserFactory(first_name="Camille", last_name="Zébra")
        UserFactory(first_name="Camille", last_name="Besson")
        UserFactory(first_name="Camille", last_name="Arnaud")

        response = client.get(SEARCH_URL, {"q": "cAmIlLe"}, **auth_headers(user))
        assert response.status_code == 200, response.data
        names = [item["display_name"] for item in response.json()]
        assert names == ["Camille Arnaud", "Camille Besson", "Camille Zébra"]

    def test_search_by_last_name_case_insensitive(self, client):
        user = UserFactory()
        target = UserFactory(first_name="Jean", last_name="Dupont")

        response = client.get(SEARCH_URL, {"q": "dupONT"}, **auth_headers(user))
        assert response.status_code == 200
        results = response.json()
        assert [item["id"] for item in results] == [str(target.id)]
        assert results[0]["display_name"] == "Jean Dupont"

    def test_search_by_email_but_never_returns_it(self, client):
        user = UserFactory()
        target = UserFactory(first_name="", last_name="", email="marie.dupont@example.com")

        # L'email est cherchable (insensible à la casse)…
        response = client.get(SEARCH_URL, {"q": "DUPONT"}, **auth_headers(user))
        assert response.status_code == 200
        results = response.json()
        assert [item["id"] for item in results] == [str(target.id)]
        # …mais n'est jamais renvoyé (nom affiché ``None`` si noms vides).
        assert results[0]["display_name"] is None
        for item in results:
            assert set(item) == {"id", "display_name"}

    def test_results_are_capped_at_20(self, client):
        user = UserFactory()
        for index in range(25):
            UserFactory(first_name="Alpha", last_name=f"N{index:02d}")

        response = client.get(SEARCH_URL, {"q": "alpha"}, **auth_headers(user))
        assert response.status_code == 200
        results = response.json()
        assert len(results) == 20
        # Liste plate (non paginée).
        assert isinstance(results, list)

    def test_missing_query_is_invalid(self, client):
        user = UserFactory()
        response = client.get(SEARCH_URL, **auth_headers(user))
        assert response.status_code == 400
        error = response.json()["error"]
        assert error["code"] == "invalid_query"

    def test_short_or_blank_query_is_invalid(self, client):
        user = UserFactory()
        for query in ("a", "   "):
            response = client.get(SEARCH_URL, {"q": query}, **auth_headers(user))
            assert response.status_code == 400, query
            assert response.json()["error"]["code"] == "invalid_query"

    def test_requires_authentication(self, client):
        response = client.get(SEARCH_URL, {"q": "test"})
        assert response.status_code == 401
        assert response.json()["error"]["code"] == "authentication_required"

    def test_no_match_returns_empty_list(self, client):
        user = UserFactory()
        response = client.get(SEARCH_URL, {"q": "inexistant"}, **auth_headers(user))
        assert response.status_code == 200
        assert response.json() == []
