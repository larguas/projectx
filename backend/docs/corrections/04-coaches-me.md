# 04 — Endpoint `/coaches/me/` + champ `is_owner` pour repérer « soi »

## Problème constaté

Le frontend ne permettait pas de repérer son propre profil coach dans
l'annuaire : aucun champ propriétaire sur le schéma `CoachProfile`, aucun
endpoint dédié. Il contournait en persistant l'ID du profil dans
`localStorage` à l'activation et en le validant au chargement via
`GET /coaches/{id}/` (voir le commentaire de tête de
`frontend/src/features/coaches/coachProfileStore.ts` — « à corriger côté
backend » — et `frontend/src/features/coaches/CoachProfilePanel.tsx`, ~ligne
183 ; périmètre F07, `frontend/docs/F07-athletes-coaches-sharing.md`).

## Correction

Côté backend (app `coaches` uniquement) :

- `apps/coaches/views.py` : nouvelle vue `CoachMeView`
  (`generics.RetrieveAPIView`, permission `IsAuthenticated`) dont
  `get_object()` renvoie `get_object_or_404(CoachProfile, user=request.user)`
  — 404 si l'utilisateur n'a pas activé son profil coach ;
- `apps/coaches/urls.py` : route `me/` déclarée **avant** `<uuid:pk>/`
  (clarté + sécurité) ;
- `apps/coaches/serializers.py` : champ read-only `is_owner`
  (`SerializerMethodField`) sur `CoachProfileSerializer` — vrai si le profil
  appartient à l'utilisateur de la requête, faux sinon (pas de request dans le
  context, ou utilisateur différent). L'email reste non exposé (règle
  existante du sérialiseur, inchangée).

Fichiers touchés : `apps/coaches/views.py`, `apps/coaches/urls.py`,
`apps/coaches/serializers.py`, `apps/coaches/tests/test_coach_views.py`
(+ régénération de `openapi.yaml`).

## Contrat API

- `GET /api/v1/coaches/me/` (opération `coaches_me`) — authentifié (JWT),
  pas de corps ni de paramètres :
  - `200` → schéma `CoachProfile` (`id`, `organization_name`, `bio`,
    `created_at`, `updated_at`, `is_owner` — toujours `true` ici) ;
  - `401` → code stable `authentication_required` (non authentifié) ;
  - `404` → code stable `not_found` (pas de profil coach).
- Champ `is_owner: boolean` (read-only) ajouté au schéma `CoachProfile`, donc
  présent sur toutes les réponses qui le sérialisent : `GET /api/v1/coaches/`
  (annuaire), `POST /api/v1/coaches/` (création, `true` dans la réponse),
  `GET/PATCH /api/v1/coaches/{id}/`.

## Tests

- `GET /coaches/me/` : 200 avec les données du propre profil (`is_owner`
  vrai, pas d'email) ; 404 `not_found` sans profil ; 401 non authentifié.
- Annuaire `GET /coaches/` : `is_owner` vrai sur son propre profil, faux sur
  celui d'un autre coach.
- Détail `GET /coaches/{id}/` : `is_owner` vrai sur le propre profil, faux
  sur le profil d'autrui.

## À savoir côté frontend

- Relancer `make api-client` : l'opération `coaches_me` et le champ
  `CoachProfile.is_owner` apparaissent dans les types générés.
- Le store local `coachProfileId` (`coachProfileStore.ts`) peut être remplacé
  par `GET /coaches/me/` : un 404 signifie « mode activation », et l'annuaire
  peut marquer « soi » directement via `is_owner`, sans persister d'ID en
  local.
