# 08 — Recherche d'utilisateurs pour les invitations d'équipe

## Problème constaté

Le propriétaire invite un membre par `user_id`
(`POST /api/v1/teams/{team_id}/members/`), mais aucun endpoint ne permettait de
trouver un utilisateur : le frontend l'indiquait dans
`frontend/src/features/teams/teamApi.ts` (« `user_id` doit désigner un
utilisateur existant (aucun endpoint de recherche d'utilisateur côté API) »),
dans `frontend/docs/F07-athletes-coaches-sharing.md` (ligne 31 : « Si l'endpoint
manque, le signaler et limiter l'interface à ce qui est possible ») et dans
`TeamsPanel.tsx` (« L'ajout par invitation n'est pas implémentable côté
interface »).

## Correction

Nouvel endpoint **authentifié** de recherche d'utilisateurs :

- `apps/accounts/services.py` : `search_users(query)` — lecture seule,
  `icontains` sur `first_name`, `last_name` et `email`, ordonnée par nom
  (`last_name`, `first_name`), plafonnée à 20 résultats
  (`USER_SEARCH_MAX_RESULTS`).
- `apps/accounts/serializers.py` : `UserSearchResultSerializer` (léger,
  read-only) — `id` + `display_name`. **L'email est cherchable mais jamais
  renvoyé** (confidentialité).
- `apps/accounts/views.py` : `UserSearchView` (`IsAuthenticated`) ; validation
  de `q` en vue (obligatoire, minimum 2 caractères après `strip`).
- `apps/accounts/user_urls.py` : `path("search/", …, name="users_search")`.

## Contrat API

- `GET /api/v1/users/search/?q=<terme>` — authentifié (JWT).
- Paramètre `q` (requête, obligatoire) : terme de recherche sur prénom, nom ou
  email, insensible à la casse.
- Réponse 200 : liste **plate** (non paginée), plafonnée à 20 résultats,
  ordonnée par nom :
  ```json
  [ { "id": "uuid", "display_name": "Prénom Nom" } ]
  ```
  `display_name` = « Prénom Nom » (espaces réduits) ; `null` si les deux noms
  sont vides.
- Codes d'erreur stables : 400 `invalid_query` (`q` absent ou < 2 caractères),
  401 `authentication_required`, 429/500 standards.

## Tests

`apps/accounts/tests/test_user_search.py` :

- recherche par prénom (insensible à la casse) + ordre par nom ;
- recherche par nom (insensible à la casse) ;
- recherche par email (insensible à la casse), email absent de la réponse,
  `display_name: null` quand les noms sont vides ;
- résultats plafonnés à 20 (liste plate non paginée) ;
- `q` absent / trop court / vide → 400 `invalid_query` ;
- non authentifié → 401 `authentication_required` ;
- aucun résultat → liste vide.

## À savoir côté frontend

- Relancer `make api-client` : nouvelle opération `users_search` et nouveau
  schéma `UserSearchResult`.
- L'invitation par recherche devient implémentable dans `TeamsPanel.tsx` :
  combobox de recherche (`q`, min 2 caractères) → sélection d'un
  `{id, display_name}` → `POST /api/v1/teams/{team_id}/members/` avec ce
  `user_id`. Le résultat ne contient pas l'email : l'interface doit donc
  identifier la personne par son nom affiché.
