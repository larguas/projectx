# F08 — Capteurs, exercices et entraînements

## Objectif
Gérer ses capteurs, parcourir la bibliothèque d'exercices et construire des entraînements.

## Pré-requis backend
Features 04 (devices, device-models) et 05 (muscle-groups, muscles, exercises, workouts).

## Périmètre
Trois sections de l'application.

## Hors périmètre
Placements (F09), séances (F10).

## Écrans
- **Appareils** : liste (modèle, numéro de série, firmware, statut, dernière activité), enregistrement d'un capteur (choix du modèle dans le catalogue, numéro de série, nom), détail (capacités du modèle : canaux, IMU, fréquences), désactivation logique. Un coach voit les appareils de ses sportifs seulement avec le scope `devices:read`.
- **Exercices** : bibliothèque avec recherche et filtres (groupe musculaire, muscle, global/personnel), détail (description, muscles et rôle primaire/secondaire/stabilisateur), création/édition d'exercices personnels, archivage ; les exercices globaux sont en lecture seule.
- **Entraînements** : liste, création, édition ; constructeur d'entraînement avec exercices **réordonnables par glisser-déposer** (dnd-kit, accessible au clavier), séries/répétitions cibles, paramètres.

## Tâches
- [ ] Pages et formulaires avec RHF + Zod ; message clair en cas de numéro de série déjà enregistré.
- [ ] Sélecteurs de muscles (recherche, groupés par groupe musculaire) réutilisables (utilisés en F09).
- [ ] Constructeur d'entraînement : réordonnancement, ajout/suppression, enregistrement via `PUT workouts/{id}/exercises/`.
- [ ] Filtres synchronisés avec l'URL, pagination du backend.
- [ ] États vide/chargement/erreur ; confirmations de suppression/désactivation.
- [ ] Captures Playwright.

## Tests
- Enregistrement d'un capteur (succès, doublon), isolation entre utilisateurs, accès coach avec/sans scope.
- Filtres d'exercices ; exercice global non modifiable.
- Réordonnancement (souris et clavier) et sauvegarde d'un entraînement.

## Critères d'acceptation
- On enregistre un capteur `prototype_v1`, on trouve un exercice par muscle, on crée un entraînement ordonné.
- `make check` passe.
