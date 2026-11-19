# 01 — Tri serveur des listes principales (`sort_by` + `order`)

## Problème constaté

Le frontend signalait que le tri serveur n'était pas exposé par l'API :
`frontend/src/features/sessions/SessionsPanel.tsx` (lignes 52-54) — « Le tri
serveur n'est pas exposé par l'API (point signalé au compte rendu) : ordre
`created_at` décroissant par défaut ». L'interface ne pouvait donc proposer
qu'un ordre fixe (ou re-trier localement une seule page) ; la même contrainte
valait pour les autres listes principales : sportifs, coachs, membres
d'équipe et autorisations de partage.

## Implémentation

Mécanisme générique dans `core/pagination.py`, réutilisé par les cinq vues de
liste (chacune déclare sa liste blanche en attribut de classe
`SORTABLE_FIELDS`, nom public → chemin de colonne) :

- `apply_sorting(queryset, request, allowed_fields)` : lit `sort_by` /
  `order`. Sans paramètre, renvoie le queryset **inchangé** (l'ordre par
  défaut du modèle s'applique tel quel). `sort_by` hors liste blanche ou
  `order` hors `asc`/`desc` → lève `InvalidSortError`. Un `order` invalide
  sans `sort_by` est ignoré (aucun tri demandé).
- `InvalidSortError(APIException)` : 400 au **code stable** `invalid_sort`
  (attribut `stable_code`, lu par le handler global de `core/exceptions.py` —
  même mécanisme que `ClientRevokedError`) ; le corps porte les détails par
  champ (`sort_by` ou `order`).
- `sorting_query_parameters(allowed_fields)` : les deux paramètres OpenAPI
  (`sort_by` avec enum des valeurs autorisées, `order` avec enum
  `asc`/`desc`), à passer à `@extend_schema(parameters=…)` sur la méthode
  `get` de la vue (les réponses d'erreur restent injectées par
  `EMGAutoSchema`).

Champs triables par endpoint :

| Endpoint | Champs triables (`sort_by`) |
|---|---|
| `GET /api/v1/sessions/` | `created_at`, `started_at`, `ended_at`, `status`, `session_type`, `source` |
| `GET /api/v1/athletes/` | `display_name`, `sport`, `created_at` |
| `GET /api/v1/coaches/` | `organization_name`, `created_at` |
| `GET /api/v1/teams/{team_id}/members/` | `role`, `status`, `created_at` |
| `GET /api/v1/access-grants/` | `status`, `grantee_type`, `granted_at`, `expires_at`, `created_at` |

Décisions :

- **Point d'appel** : `apply_sorting()` dans le `get_queryset()` de chaque
  vue — une requête invalide renvoie 400 **avant** le comptage/traçage d'audit
  de la liste (overrides `list()` de `SessionListView` et
  `AthleteListView`) ; un tri invalide n'émet donc aucun événement d'audit.
- **Ordre par défaut inchangé sans paramètre** : `Session` conserve
  `-created_at`, les autres modèles conservent `created_at` croissant ;
  `.order_by()` n'est appelé que si des paramètres valides sont présents.
- **NULL toujours en fin de liste**, dans les deux sens (Postgres
  `NULLS LAST`) : une séance sans `started_at`, un grant sans
  `granted_at`/`expires_at`, restent en fin de liste en `asc` comme en
  `desc`.
- **Champs visibles mais non triables** : les champs dérivés ou calculés sont
  exclus des listes blanches (`email` pour les membres et les sportifs,
  `athlete_display_name` et `scopes` pour les grants, `is_owner` pour les
  coachs) ; un `sort_by` sur un tel champ renvoie 400 `invalid_sort`. Les
  champs techniques/références de la liste séances (`protocol_version`,
  références `athlete`/`setup`/…) sont également exclus.
- **`display_name`** (sportifs) est trié sur deux colonnes —
  `user__last_name` puis `user__first_name` ; en conséquence
  `AthleteListView.get_queryset()` ajoute `select_related("user")` (le
  sérialiseur lit déjà le compte).
- **Tri réservé au GET** : l'override porte sur la méthode `get()` (décorée
  pour OpenAPI) et appelle `super().get()` ; le chemin de création `POST` est
  inchangé.

## Contrat API

Paramètres de requête optionnels, communs aux cinq endpoints GET ci-dessus :

- `sort_by` : nom du champ, valeur dans l'enum propre à chaque endpoint (voir
  tableau) ;
- `order` : `asc` (défaut) ou `desc`.

Comportements :

- sans paramètre → réponse identique à avant cette correction (ordre par
  défaut conservé) ;
- tri effectif en base (pas de re-tri côté client), combinable avec les
  filtres existants (`?athlete=…&sort_by=created_at`, `?role=coach&sort_by=…`) ;
- valeurs NULL toujours en fin de liste ;
- erreur : **400 `invalid_sort`** si `sort_by` est hors liste blanche ou si
  `order` est invalide, corps au format d'erreur unique avec détails par
  champ :
  ```json
  {
    "error": {
      "code": "invalid_sort",
      "message": "La demande est invalide.",
      "details": {
        "sort_by": ["Le champ « height_cm » n'est pas triable sur cette liste (champs autorisés : …)."]
      }
    }
  }
  ```

## Tests

Un fichier par app, même couverture pour chaque vue de liste :

- `apps/sessions/tests/test_sorting.py` (8 tests) ;
- `apps/athletes/tests/test_sorting.py` (7 tests) ;
- `apps/coaches/tests/test_sorting.py` (5 tests) ;
- `apps/teams/tests/test_sorting.py` (16 tests, membres + grants).

Couverture par vue : ordre par défaut conservé sans paramètre ; tri asc puis
desc sur chaque champ de la liste blanche (dont NULLs-last pour
`started_at`, `granted_at`, `expires_at` et multi-colonnes pour
`display_name`) ; combinaison tri + filtre ; `sort_by` hors liste blanche →
400 `invalid_sort` ; `order` invalide → 400 `invalid_sort` ; 400 sans
événement d'audit (séances, sportifs) ; non-membre → 404 même avec paramètres
de tri (membres).

## À savoir côté frontend

- Relancer `make api-client` : les opérations `sessions_list`,
  `athletes_list`, `coaches_list`, `teams_members_list` et
  `access_grants_list` exposent désormais `sort_by` (enum) et `order`
  (`asc`/`desc`) en paramètres de requête.
- Le tri serveur devient implémentable dans `SessionsPanel.tsx` (et ses
  équivalents) : envoyer `sort_by` + `order` avec la requête de liste, gérer
  le 400 `invalid_sort`, et retirer le commentaire « Le tri serveur n'est pas
  exposé par l'API ». Sans paramètre, l'ordre reste celui d'avant (`created_at`
  décroissant pour les séances) : aucun écran existant ne change de
  comportement.
