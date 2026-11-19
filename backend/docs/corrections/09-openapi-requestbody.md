# 09 — `requestBody` manquant dans le schéma OpenAPI (invitations & grants)

## Problème constaté

Le client frontend généré depuis `backend/openapi.yaml` (`openapi-typescript`)
n'exposait aucun sérialiseur de requête pour deux opérations :

- `POST /api/v1/teams/{team_id}/members/` (opération `teams_members_create`) ;
- `POST /api/v1/access-grants/` (opération `access_grants_create`).

Les deux opérations étaient émises **sans `requestBody`** (`requestBody?: never`
côté client généré), contraignant le frontend à redéfinir les formes en dur
(voir les commentaires « à corriger côté backend » dans
`frontend/src/features/sharing/grantsApi.ts` et
`frontend/src/features/teams/teamApi.ts`).

## Correction

Deux causes conjuguées :

1. `MemberListView` et `AccessGrantListView` (vues génériques
   `ListCreateAPIView`) portent leur `serializer_class` sur des
   ModelSerialiseurs **entièrement read-only** (`TeamMembershipSerializer`,
   `AccessGrantSerializer`) ; avec `COMPONENT_SPLIT_REQUEST: True`, drf-spectacular
   inférait un schéma de requête vide et omettait le `requestBody`.
2. Les décorateurs `@extend_schema(request=...)` posés sur l'override
   `create()` étaient **invisibles** : drf-spectacular inspecte la méthode HTTP
   (`getattr(view, method.lower())` → `post`, cf.
   `drf_spectacular/generators.py::create_view`) et non l'override `create` des
   vues génériques DRF.

La correction consiste à porter le décorateur sur la méthode HTTP réellement
inspectée : les overrides `create()` de `MemberListView` et `AccessGrantListView`
sont renommés `post()` (le corps est identique ; DRF dispatche POST → `post`) et
portent désormais :

- `@extend_schema(request=serializers.InviteMemberSerializer)` sur
  `MemberListView.post` ;
- `@extend_schema(request=serializers.CreateGrantSerializer)` sur
  `AccessGrantListView.post`.

Les `operationId` sont inchangés (`teams_members_create`,
`access_grants_create`) : ils sont dérivés de la méthode HTTP via
`method_mapping`, pas du nom de la fonction Python — aucun impact sur le client
généré existant, qui gagne simplement le `requestBody`.

Fichier touché : `apps/teams/views.py` (+ régénération de `openapi.yaml`).

## Contrat API

- `POST /api/v1/teams/{team_id}/members/` → `requestBody` = `InviteMemberRequest`
  (`user_id`, `role`) ;
- `POST /api/v1/access-grants/` → `requestBody` = `CreateGrantRequest`
  (`athlete`, `grantee_type`, `grantee_id`, `scopes`, `expires_at?`).

## Tests

Les tests existants d'invitation et de création de grant continuent de couvrir
ces endpoints (le renommage `create` → `post` est transparent pour DRF). La
vérification du schéma est assurée par `make schema-check` (la dérive échoue la
suite) : les deux opérations émettent désormais leur `requestBody`.

## À savoir côté frontend

- Relancer `make api-client` : les types `InviteMemberRequest` /
  `CreateGrantRequest` deviennent consommables, les corps définis en dur dans
  `teamApi.ts` (`InviteInput`) et `grantsApi.ts` (`CreateGrantInput`) peuvent
  être remplacés par les types générés.
