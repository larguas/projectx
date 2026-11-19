# 15 — `editable` incohérent sur setup gelé + `used_at` exposé

## Problème constaté

Le champ `editable` de la réponse `SensorSetup` (`GET /api/v1/setups/`,
`GET /api/v1/setups/{id}/`) était calculé uniquement à partir des droits
d'écriture du demandeur (propriétaire du profil, superutilisateur, ou grant
actif `setups:write` — cf. `selectors.can_write_setup`). Il ignorait
complètement l'état de gel du setup : un setup **utilisé par une séance**
(`is_used = true`, figé) renvoyait donc `editable: true` pour son propriétaire,
alors que toute mutation effective est refusée en service avec 409
`setup_frozen` (PATCH, DELETE, remplacement des canaux). Le frontend ne pouvait
pas s'appuyer sur ce drapeau pour désactiver les contrôles d'édition sans
reproduire la règle de gel lui-même.

En parallèle, l'instant du fige — le marqueur `used_at` (première utilisation
par une séance, posé par mise à jour en base ciblée dans
`apps.sessions.services.create_session`) — n'était pas exposé : seul le booléen
dérivé `is_used` l'était. Le frontend ne pouvait donc ni afficher « utilisé le
… » ni distinguer un setup figé par le marqueur d'un setup simplement référencé
par une séance (les deux cas de la double vérification de `is_used`).

## Correction

Dans `apps/setups/serializers.py` (`SensorSetupSerializer`) :

1. `get_editable` renvoie désormais `False` dès que `obj.is_used` est vrai,
   **avant** de consulter les droits d'écriture : le gel prime sur le scope.
   Le seul chemin de modification d'un setup figé reste
   `POST /api/v1/setups/{id}/new-version/`, qui n'est PAS concerné par ce
   drapeau (il continue de fonctionner sur un setup utilisé — couvert par
   `test_owner_creates_version_of_used_setup`) ; le frontend pilote cette
   affordance séparément via `is_used`.
2. Le champ `used_at` (datetime nullable, lecture seule) est ajouté au
   sérialiseur et à `Meta.fields`, juste après `is_used`. Il n'est jamais
   écrit par l'API : seul le service de création de séance le pose, par
   mise à jour en base ciblée (jamais de `save()` — un setup figé refuse d'être
   sauvegardé au niveau modèle).

Fichiers touchés : `apps/setups/serializers.py` (+ tests dans
`apps/setups/tests/test_api_permissions.py` + régénération de `openapi.yaml`).

## Contrat API

- `SensorSetup` (schéma OpenAPI) gagne la propriété `used_at` :
  `type: string, format: date-time, nullable, readOnly`.
- Sémantique de `editable` : `true` uniquement si le demandeur porte l'écriture
  **ET** que le setup n'est pas utilisé. Sur un setup figé, `editable` est
  `false` pour tout le monde (propriétaire, coach avec `setups:write`,
  superutilisateur).
- Aucune opération d'écriture ne change : les mutations sur setup utilisé
  restent en 409 `setup_frozen` ; `new-version` reste ouvert.

## Tests

Dans `apps/setups/tests/test_api_permissions.py` (`TestSetupDetailRead`) :

- `test_owner_reads_used_setup_not_editable_with_used_at` : propriétaire, setup
  marqué utilisé → `is_used: true`, `editable: false`, `used_at` rempli ;
- `test_write_grant_on_used_setup_not_editable` : coach avec grant
  `setups:write` sur un setup figé → `editable: false` (le gel prime sur le
  scope) ;
- `test_list_exposes_editable_coherent_with_freeze` : la liste expose la même
  cohérence pour un setup figé et un setup neuf côte à côte ;
- `test_owner_reads_without_audit_and_editable` renforce les assertions du cas
  non utilisé (`is_used: false`, `editable: true`, `used_at: null`).

La vérification du schéma est assurée par `make schema-check` : la propriété
`used_at` figure désormais dans le composant `SensorSetup`.

## À savoir côté frontend

- Relancer `make api-client` : le type `SensorSetup` gagne `used_at?: string |
  null` (date-time ISO) et son champ `editable` devient fiable — il peut
  désactiver directement les contrôles d'édition sans recalculer la règle de
  gel.
- L'affordance « créer une nouvelle version » doit continuer à s'appuyer sur
  `is_used` (et non sur `editable`) : c'est le seul chemin de modification d'un
  setup figé, et il reste ouvert par construction.
