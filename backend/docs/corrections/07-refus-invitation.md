# 07 — Endpoint de refus d'invitation (`deny`)

## Problème constaté

Le spec frontend exige « Invitations reçues (côté coach/équipe) : accepter ou
refuser » (`frontend/docs/F07-athletes-coaches-sharing.md`, ligne 22), mais seule
l'acceptation existait (`POST /access-grants/{id}/accept/`). L'i18n frontend a
déjà les clés deny/denied.

## Correction

Décision d'architecture : nouveau statut TERMINAL `denied` sur `AccessGrant`,
distinct de `revoked` (la révocation est l'action du PROPRIÉTAIRE, le refus est
celle du BÉNÉFICIAIRE ; distinction utile pour l'audit et l'UI).

Fichiers touchés :

- `apps/teams/models.py` : `AccessGrant.Status.DENIED = "denied", "Refusé"` ;
- migration `apps/teams/migrations/0002_alter_accessgrant_status.py` : un seul
  `AlterField` sur les choices du champ `status`. AUCUNE migration de données
  nécessaire : `denied` est une valeur nouvelle, aucune ligne existante ne la
  porte (le `max_length=20` du champ l'accommodait déjà) ;
- `apps/teams/services.py` : `deny_grant(user, grant_id, request=None)`, miroir
  EXACT de `accept_grant` — transaction atomique + `select_for_update`, filter
  `id=grant_id, grantee_type=COACH, grantee_coach__user=user` ; housekeeping
  expiration (pending expiré → bascule `expired` PERSISTÉE puis erreur
  `grant_expired`) ; statut ≠ `pending` → `conflict` ; sinon → `DENIED`. Audit :
  `record_event(user, "access_grant.denied", ...)` ;
- `apps/teams/views.py` : `AccessGrantDenyView` (miroir de
  `AccessGrantAcceptView`, permissions `IsAuthenticated` + `IsEmailVerified`,
  réponse sérialisée par `AccessGrantSerializer`) ;
- `apps/teams/grant_urls.py` : route nommée `access_grant_deny`.

Conséquence connue à connaître : un grant `denied` est terminal et ne peut pas
être révoqué (la révocation ne s'applique qu'aux statuts `pending` / `active`).
Il bloque donc la recréation d'un grant pour le même `(sportif, bénéficiaire)`
(`POST /access-grants/` → 409 `conflict`) tant qu'il existe — point ouvert si on
veut autoriser une ré-invitation après un refus.

## Contrat API

- `POST /api/v1/access-grants/{id}/deny/` — corps vide ; coach authentifié,
  email vérifié.
- Réponses :
  - 200 : le grant complet (schéma `AccessGrant`, statut `denied`, y compris
    `athlete_display_name`, cf. correction n°06) ;
  - 401 `authentication_required` : non authentifié ;
  - 403 `permission_denied` : email non vérifié ;
  - 404 `not_found` (« Aucun grant à refuser pour cet utilisateur. ») :
    l'utilisateur n'est pas le bénéficiaire du grant (y compris le
    PROPRIÉTAIRE — le refus est l'action du bénéficiaire) ;
  - 409 `conflict` (« Ce grant a déjà été traité. ») : statut autre que
    `pending` (`active`, `denied`, `revoked`, `expired`) ;
  - 410 `grant_expired` (« Ce grant est expiré. ») : pending au-delà de
    `expires_at` (le statut est persisté en `expired`).

## Tests

`apps/teams/tests/test_grant_views.py::TestGrantDeny` +
`test_grant_lifecycle.py::TestDenyGrant` (+ `test_models.py`) :

- refus d'un grant `pending` → 200, statut `denied`, événement d'audit
  `access_grant.denied` ;
- refus en double → 409 `conflict` ;
- refus d'un grant actif → 409 ;
- mauvais utilisateur (ni bénéficiaire ni propriétaire) → 404 `not_found` ; le
  propriétaire aussi (le refus n'est pas son action) ;
- grant `pending` expiré → 410 `grant_expired` ET statut persisté `expired` ;
- coach email non vérifié → 403 ; anonyme → 401 ;
- un grant `denied` n'ouvre AUCUN accès : le coach refusant ne voit plus le
  sportif dans `GET /athletes/`, et `core.access.can_see_athlete` /
  `can_access_athlete` / `visible_athletes` sont tous faux (niveau service) ;
- `is_active()` est faux pour le statut `denied`.

## À savoir côté frontend

- Relancer `make api-client` (nouvelle opération `access_grant_deny`).
- Le bouton « Refuser » peut appeler `POST /api/v1/access-grants/{id}/deny/` ;
  après succès, invalider la liste des grants (le statut passe à `denied`).
- Mapping des erreurs stables : 409 → invitation déjà traitée, 410 → expirée,
  404 → invitation inconnue.
