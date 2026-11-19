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

Conséquences connues :

- un grant `denied` est terminal et ne peut pas être révoqué (la révocation ne
  s'applique qu'aux statuts `pending` / `active`) ;
- **ré-invitation après refus : AUTORISÉE** (point d'architecture levé). Le
  contrôle de conflit de `grant_access` n'exclut que les grants EN COURS — un
  grant `denied` (comme un `revoked`) ne bloque plus la recréation pour le même
  `(sportif, bénéficiaire)` : le propriétaire relance simplement
  `POST /access-grants/`, ce qui crée un NOUVEAU grant `pending` ; l'ancien
  grant refusé reste en base comme historique d'audit. C'est cohérent avec la
  règle des memberships (un membre retiré peut être réinvité sans dupliquer
  l'historique). Le coach voit alors à nouveau une invitation à traiter dans sa
  liste (`GET /access-grants/` côté bénéficiaire liste les grants `pending`).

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
- `is_active()` est faux pour le statut `denied` ;
- ré-invitation après refus : `test_grant_creation.py::TestGrantAccess::test_recreate_after_denial_allowed`
  (service) et `test_grant_views.py::TestGrantCreate::test_reinvite_after_denial_allowed`
  (API complète : création → refus du coach → recréation 201 `pending`, l'ancien
  grant restant `denied` en base).

## À savoir côté frontend

- Relancer `make api-client` (nouvelle opération `access_grant_deny`).
- Le bouton « Refuser » peut appeler `POST /api/v1/access-grants/{id}/deny/` ;
  après succès, invalider la liste des grants (le statut passe à `denied`).
- Après un refus, le propriétaire peut réinviter le même bénéficiaire (nouveau
  `POST /access-grants/`) : aucun nettoyage n'est nécessaire côté API, la
  nouvelle invitation apparaît comme `pending` dans la liste du coach.
- Mapping des erreurs stables : 409 → invitation déjà traitée, 410 → expirée,
  404 → invitation inconnue.
