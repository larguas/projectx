# 05 — Nom d'affichage des profils sportifs partagés (`display_name`)

## Problème constaté

Le backend ne renvoyait aucun nom pour les profils sportifs vus via un grant
actif (coach ou équipe) : le schéma `AthleteProfile` ne contenait que des champs
du profil (sport, date de naissance…) et l'email du propriétaire — ce dernier
restant volontairement masqué (`email: null`) pour les non-propriétaires.

Le frontend ne pouvait donc pas désigner un sportif partagé : la fonction
`athleteDisplayName()` retombait sur le sport, puis sur l'ID tronqué
(« #a1b2c3d4 »). Cf. le commentaire « Le backend ne renvoie pas de nom pour les
profils partagés (point ouvert F07) » dans
`frontend/src/features/athletes/athleteDisplay.ts` et
`frontend/docs/F07-athletes-coaches-sharing.md`.

## Correction

Ajout du champ dérivé `display_name` dans `AthleteProfileSerializer`
(`apps/athletes/serializers.py`) :

- valeur : « Prénom Nom » dérivé du compte utilisateur propriétaire
  (`user.first_name` / `user.last_name`), chaque partie est *strippée* puis les
  parties non vides sont jointes par **une** espace ; si les deux sont vides →
  `None` (le frontend retombe alors sur son repli sport/ID) ;
- visibilité : tous ceux qui peuvent voir le profil — propriétaire **et**
  coach/équipe via grant actif. Décision assumée et documentée dans la docstring
  du sérialiseur : c'est une donnée moins sensible que l'email (simple libellé
  d'affichage, pas d'identifiant de contact), et c'est précisément l'objet de la
  correction ;
- `email` est **inchangé** : il reste renseigné uniquement pour le propriétaire
  (`get_email` non modifié) — jamais exposé aux non-propriétaires ;
- champ dérivé (pas de colonne, pas de migration).

Fichiers touchés : `apps/athletes/serializers.py`,
`apps/athletes/tests/test_athlete_detail.py`,
`apps/athletes/tests/test_athlete_list_create.py` (+ régénération de
`openapi.yaml`).

## Contrat API

Champ `display_name` du schéma `AthleteProfile` (détail **et** liste, même
sérialiseur) :

- type : `string`, `nullable: true`, `readOnly: true` ;
- valeurs possibles : « Prénom Nom » (une seule partie si l'autre est vide), ou
  `null` si le compte n'a ni prénom ni nom ;
- visibilité par rôle : propriétaire → présent ; coach/équipe avec grant actif →
  présent ; sans accès au profil → 404 comme le reste du payload.

Le champ `email` conserve son contrat existant : renseigné uniquement pour le
propriétaire, `null` sinon (le frontend détecte « soi » via `email !== null`).

## Tests

- Propriétaire : `display_name` = « Prénom Nom » ET `email` présent
  (comportement existant conservé) ; strip + jointure par une espace
  (`"  Camille "` / `"Durand"` → `Camille Durand`) ;
- Coach avec grant actif : `display_name` présent, `email` = `null` ;
- Utilisateur sans prénom ni nom : `display_name` = `null` (vu par le
  propriétaire ET vu par un coach via grant — repli frontend sport/ID) ;
- Liste `GET /api/v1/athletes/` : champ présent pour les profils partagés
  (grant coach **et** grant équipe, avec `email` = `null`) comme pour le sien ;
- Création `POST /api/v1/athletes/` : champ présent dans la réponse 201.

## À savoir côté frontend

- Relancer `make api-client` : `display_name` apparaît dans le type généré
  `components['schemas']['AthleteProfile']`.
- `athleteDisplayName()` (`athleteDisplay.ts`) peut consommer `display_name` en
  **premier** choix de repli, avant le sport puis l'ID tronqué ; le commentaire
  « point ouvert F07 » et la signature `Pick<…, 'id' | 'sport'>` peuvent être
  mis à jour (`null` → repli existant).
- `email` reste propriétaire-only : ne pas l'utiliser pour autre chose que la
  détection « soi » (`email !== null`) — il est `null` sur les profils partagés.
