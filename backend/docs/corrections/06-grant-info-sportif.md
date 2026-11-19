# 06 — Identité du sportif dans les réponses `AccessGrant`

## Problème constaté

Le frontend remontait que `GET /api/v1/access-grants/` renvoie des grants SANS
identité du sportif : un coach qui reçoit une invitation ne sait pas QUI l'invite.
Référence : commentaire de `frontend/src/features/sharing/InvitationsPanel.tsx`
(lignes 20-27, « à corriger côté backend ») — le panneau n'affichait que les
scopes, la date d'expiration et le statut.

Le détail `GET /athletes/{id}/` renvoie volontairement 404 tant que le grant est
`pending` (`core.access.can_see_athlete`) : c'est par CONCEPTION (ne pas révéler
l'existence du profil). La correction consiste donc à IMBRIQUER l'information
dans le grant, pas à ouvrir le détail athlète.

## Correction

Dans `AccessGrantSerializer` (`apps/teams/serializers.py`) :

- `athlete_id` (uuid, read-only) : déjà présent, conservé ;
- `athlete_display_name` (str | null, read-only) : « Prénom Nom » dérivé de
  `obj.athlete.user.first_name` / `last_name` (strip, UNE espace ; `null` si les
  deux vides). MÊME règle que le champ équivalent de l'app `athletes`, dérivée
  localement (pas d'import croisé entre apps) ;
- JAMAIS l'email du sportif dans ce sérialiseur (donnée personnelle, règle «
  données privées par défaut » documentée en tête de `apps/athletes/serializers.py`).

Ces champs apparaissent donc dans TOUTES les réponses grant (liste, création,
accept, deny, revoke) : c'est voulu. Aucune migration nécessaire.

## Contrat API

Aucune nouvelle route ; le schéma `AccessGrant` gagne un champ, présent sur :

- `GET /api/v1/access-grants/`
- `POST /api/v1/access-grants/`
- `POST /api/v1/access-grants/{id}/accept/`
- `POST /api/v1/access-grants/{id}/deny/`
- `POST /api/v1/access-grants/{id}/revoke/`

Nouveau champ : `athlete_display_name: string | null`. Codes d'erreur stables
inchangés.

## Tests

`apps/teams/tests/test_grant_identity.py` (+ assertions dans `test_grant_views.py`) :

- coach destinataire voit `athlete_id` + `athlete_display_name` sur le grant
  `pending` qui lui est adressé ;
- aucun email du sportif dans la réponse (assertion explicite : pas de champ
  `email`, ni l'adresse nulle part dans le corps) ;
- côté propriétaire, mêmes champs visibles ;
- règles du nom : strip, une seule espace, prénom seul / nom seul, `null` si les
  deux vides ou whitespace-only.

## À savoir côté frontend

- Relancer `make api-client` (le schéma `AccessGrant` a changé).
- Consommer `athlete_display_name` dans `InvitationsPanel.tsx` pour afficher qui
  invite (repli « Sportif inconnu » si `null`) ; `athlete_id` était déjà présent.
- Le commentaire « à corriger côté backend » peut être retiré.
