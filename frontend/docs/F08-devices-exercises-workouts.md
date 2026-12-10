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
- **Appareils** : liste en **lecture seule** (modèle, numéro de série, firmware, statut, dernière activité), détail (capacités du modèle : canaux, IMU, fréquences + connexion/battery/acquisition P19), désactivation logique. Un coach voit les appareils de ses sportifs seulement avec le scope `devices:read`. Les capteurs sont **enregistrés par le relay de capture** (module desktop, au moment de la connexion) — l'application n'enregistre aucun capteur.
- **Connexion / présence (P19)** : chaque capteur porte une badge **En ligne**/**Hors ligne** (`connected` du registre backend — jamais déduit de `last_seen_at`), un niveau **batterie** (`null` — BLE n'expose pas de service, honnête) et un **état d'acquisition** (`idle`/`recording`/`paused`/`stopping`, + quality `{frames, samples, rate_hz}` si le relay rapporte l'acquisition). Seul l'acquisition d'**un relay enregistré pour ce capteur** est affiché. Un capteur **hors ligne** reste visible mais ses actions (détail, désactivation) sont **désactivées** — jamais sélectionnable. Le sélecteur de canaux des séances ne propose que les capteurs en ligne.
- **Exercices** : bibliothèque avec recherche et filtres (groupe musculaire, muscle, global/personnel), détail (description, image ou clip animé, muscles et rôle primaire/secondaire/stabilisateur, étapes « Comment réaliser », étiquettes équipement/zone/catégorie), création/édition d'exercices personnels, archivage ; les exercices globaux sont en lecture seule. La vignette est une boucle vidéo (lecture automatique muette, pause hors écran, bascule au clic, respecte `prefers-reduced-motion`) quand l'exercice a un clip (`animation_url`), photo sinon, placeholder neutre sinon. La recherche occupe une ligne pleine largeur (input grand + bouton effacer) ; la photo d'un exercice est optionnelle et stockée backend (jamais en `public/frontend`) : au choix dans la bibliothèque partagée (`GET /exercises/images/library/`) ou uploadée (JPEG/PNG/WebP, 5 Mo max) — la photo souhaitée est affichée en vignette (ligne) et en vignette du même format (détail) — le détail n’affiche plus une grande photo (trop imposante) ; les exercices sans photo affichent un placeholder neutre. En lot 2 : la vignette est `size-16` et le filigrane du picker réduit à `max-w-40`.
- **Entraînements** : liste, création, édition ; constructeur d'entraînement avec exercices **réordonnables par glisser-déposer** (dnd-kit, accessible au clavier), paramètres. Ajout via un **picker d'exercices** (dialogue : recherche serveur `?search=` avec anti-rebond 300 ms, filtres zone corporelle / équipement / catégorie alimentés par les facettes `GET /exercises/facets/`, liste paginée côté serveur `page_size=50` non archivée avec « Charger plus » et total affiché, exercices déjà au plan désactivés « déjà ajouté »). **Prescription openGym par ligne** : séries (1–10, requis), **répétitions (1–100) OU temps (5–3600 s)** — bascule de mode « Répétitions » / « Temps » avec XOR garanti côté UI (basculer vide l'autre champ), poids (kg, 0–9999.99, pas 0.25) et repos (s, 0–3600, `null` = défaut plateforme **90 s** — indication « 90 s par défaut » dans le champ) ; tous optionnels sauf les séries (lignes « séries seules » autorisées). À l'ajout depuis le picker : défauts openGym du contrat — 3 séries, 10 répétitions (mode reps), repos 90 s, poids vide.

## Tâches

- **Clips animés** : import du catalogue openGym (`import_catalogue`) — clips Gym Visual (couverts par l'AGPL d'openGym, utilisés à la demande de l'exploitant qui en dispose des droits) et texte des 4 309 entrées non MIT importées par la même commande ; 1 323 entrées ExerciseDB (MIT) réutilisent leurs lignes existantes, seule l'animation rejoint la ligne.
- [x] Pages et formulaires avec RHF + Zod (panneau appareils en lecture seule).
- [x] Sélecteurs de muscles (recherche, groupés par groupe musculaire) réutilisables (utilisés en F09).
- [x] Constructeur d'entraînement : réordonnancement, ajout/suppression, enregistrement via `PUT workouts/{id}/exercises/`.
- [x] Prescription openGym par ligne (séries 1–10, reps 1–100 OU temps 5–3600 s avec XOR UI, poids kg 0–9999.99, repos s 0–3600 défaut 90 s) + picker d'exercices (recherche serveur, facettes `GET /exercises/facets/`, « Charger plus », déjà-ajoutés désactivés). Schéma backend à jour (champs de prescription, filtres `body_part`/`equipment`/`category`, endpoint facettes) : client régénéré, plus aucun pont `MOCK(backend-27)`. Les deux écarts de schéma signalés sur `target_weight` en lecture ont été corrigés côté backend (`nullable: true` ajouté, plages harmonisées `[0, 9999.99]`) : le type généré `number | null` est utilisé directement, sans `Omit`.
- [x] Filtres synchronisés avec l'URL, pagination du backend.
- [x] États vide/chargement/erreur ; confirmations de suppression/désactivation.
- [x] Photos d'exercices stockées backend (migrations `0006`–`0008`, admin `ExerciseImageLibrary`) ; picker bibliothèque (parcours + recherche côté serveur) / upload dans le formulaire (`POST /exercises/{id}/image/`).
- Illustrations de la bibliothèque : **RepDB Free tier** (illustrations plates 512×512 WebP, licence Free tier v1.0 — attribution requise), 1 231 entrées seedées depuis le manifest committé (`backend/apps/exercises/library_manifest.json`) ; les fichiers WebP ne sont pas embarqués dans le repo (licence 3 — pas de redistribution) et sont téléchargés au déploiement via `make library-images` (extraction du ZIP officiel dans `backend/media/exercise-images/library/`). L'attribution « Exercise data by RepDB (repdb.co) » est affichée dans le pied de page de l'application et dans `README.md` (cf. `docs/photo-credits.md`).
- [x] Captures Playwright.

## Tests
- Liste des capteurs (succès, doublon hors périmètre — l'enregistrement appartient au relay), isolation entre utilisateurs, accès coach avec/sans scope.
- Filtres d'exercices ; exercice global non modifiable.
- Photo d'exercice : picker bibliothèque (parcours + recherche `?search=` côté backend, anti-rebond 300 ms, état vide/erreur, choix, retrait) et upload (JPEG/PNG/WebP, 5 Mo) — formulaire (succès, erreurs inline), API (JSON `library_slug`, multipart `photo`, `image_library_unknown`), seed (15 photos attachées aux exercices globaux, re-pointées sur les slugs canoniques par la migration `0008`).
- Réordonnancement (souris et clavier) et sauvegarde d'un entraînement.
- Prescription openGym : picker (recherche avec anti-rebond, filtres facettes, accumulation « Charger plus », total, déjà-ajoutés désactivés, états chargement/vide/erreur + « Réessayer »), édition des lignes (bascule de mode reps↔temps avec XOR, effacement → `null`, validations bloquantes 1–10 / 1–100 / 5–3600 / 0–9999.99 / 0–3600, payload `PUT` complet, contrôle dirty, chargement d'un plan existant avec `target_seconds`/`rest_seconds`, ajout avec les défauts openGym 3/10/90).

## Critères d'acceptation
- Un capteur enregistré par le relay apparaît et est retrouvé, on trouve un exercice par muscle, on crée un entraînement ordonné.
- `make check` passe.

## À corriger côté backend
- (résolu) `WorkoutExercise.target_weight` en lecture : `nullable: true` ajouté au schéma backend et plages harmonisées `[0, 9999.99]` (mêmes bornes qu'en écriture) — le pont `Omit` de `features/workouts/workoutApi.ts` a été retiré, le type généré `number | null` est utilisé directement.
