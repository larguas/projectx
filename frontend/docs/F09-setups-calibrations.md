# F09 — Placements de capteurs et calibrations

## Objectif
Rendre le **placement des électrodes** et la **calibration** visibles et faciles à déclarer, car ils conditionnent la comparabilité des mesures (spec §8.5).

## Pré-requis backend
Feature 05b : `setups` (versions, canaux), `placement-guide`, `setups/compare`, `calibrations` (liste, invalidation). Réutilise les sélecteurs de muscles de F08.

## Périmètre
Liste et édition des setups, assistant de création, versions, comparaison, calibrations.

## Hors périmètre
Calcul de la MVC (backend), séances de calibration (module PC).

## Principes à refléter dans l'interface
- Un setup est **déclaré une fois**, puis réutilisé (« même placement que la dernière fois »).
- Un setup utilisé par une séance est **figé** : toute modification crée une **nouvelle version** ; l'interface l'explique clairement.
- Deux niveaux : **simple** (muscle + côté) et **détaillé** (position, distance inter-électrodes, préparation cutanée, photo).
- Une séance sans placement reste possible mais est marquée.

## Écrans
- **Placements** (de l'athlète actif) : liste avec version courante, niveau, nombre de canaux, dernière utilisation.
- **Assistant de création** : choix du niveau → canaux (un par ligne : canal du capteur, muscle, côté ; champs détaillés en option) → enregistrement. « Déclarer un placement simple » doit tenir en une étape courte.
- **Détail d'un setup** : canaux, historique des versions (lignée), bouton « Nouvelle version » (avec choix « le placement physique n'a pas changé » qui conserve les calibrations), guide de placement par muscle (texte, référence, image).
- **Comparer deux setups** : niveau (`identical`, `equivalent`, `approximate`, `different`, `unknown`) avec `ComparabilityBadge` et liste de raisons (`CaveatList`).
- **Calibrations** : liste par setup et canal (MVC, repos), validité, état (applicable, expirée, invalidée) ; invalidation manuelle avec confirmation ; explication : « une calibration n'est valable que pour un placement précis ».
- *(Optionnel)* **Schéma du corps** en SVG cliquable pour choisir les muscles ; sinon sélecteur de muscles.

## Tâches
- [x] Pages et assistant, formulaires RHF + Zod ; photo en option avec limites de taille/type affichées.
- [x] Gestion des états de lecture seule (setup figé) avec action « Nouvelle version ».
- [x] Intégration du niveau de comparabilité et des raisons **telles que fournies par le backend**.
- [x] Guides de placement affichés dans l'assistant.
- [x] Captures Playwright.

## Tests
- Création d'un setup simple en quelques actions ; création détaillée.
- Setup utilisé : modification refusée côté interface et nouvelle version possible ; devenir des calibrations selon « placement inchangé ».
- Affichage des cinq niveaux de comparabilité.
- Invalidation d'une calibration, permissions (coach avec/sans scope).

## Critères d'acceptation
- Un sportif déclare un placement simple facilement ; un coach déclare un placement détaillé.
- `make check` passe.
