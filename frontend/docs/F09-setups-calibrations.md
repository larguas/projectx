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
- **Schéma du corps** en SVG cliquable pour choisir les muscles ; sinon sélecteur de muscles. → **Implémenté** (extension « placement visuel », voir ci-dessous).

## Extension « placement visuel » (schéma du corps cliquable)

Nouvel onglet **« Schéma du corps »** dans la page Placements (création uniquement,
caché en lecture seule). La liste et l'assistant existants sont conservés tels quels.

- **Schéma** : même librairie que le dashboard (`react-muscle-highlighter`), vues
  face/dos, silhouette homme/femme par défaut selon le sexe du profil athlète cible.
- **Clic sur une zone** → capteur ajouté au point cliqué : muscle pré-rempli via un
  mapping pur `visual-placement-mapping.ts` (zone → muscle par défaut + alternatives
  du même groupe, affiné dans la liste), **côté athlète déduit de la position x du
  clic** (la nommage `left`/`right` de la librairie est écran-relatif : en vue face,
  la gauche de l'écran est le côté droit du sportif), marqueur superposé au point.
- **Plusieurs capteurs par muscle** autorisés à des points différents (ex. quadriceps
  haut et bas) ; le numéro de canal est auto-attribué (plus petit libre par capteur).
- **Zones non plaçables** (tête, cou, genoux, chevilles, pieds, mains) : atténuées,
  clic → message dédié.
- **Positionnement précis** : la tiercelle verticale du clic (haut/médian/bas, mesurée
  dans le `bbox` du path) devient une note de position **en mode détaillé uniquement**.
- **Repli clavier** (`<details>` sous le schéma) : un bouton par zone plaçable de la
  vue, ajout au centroïde de la zone (les paths SVG ne sont pas focusables).
- **Sauvegarde** : même contrat que l'assistant existant — `POST /setups/` puis
  `PUT .../channels/` ; retour à la liste après création.
- **Ouvert** : l'édition d'un setup existant (nouvelle version) passe encore par
  l'assistant/liste ; le placement visuel n'est pas (pas encore) proposé pour une
  nouvelle version d'un setup figé.

### À corriger côté backend (limites rencontrées, sans contournement)

- `SetupChannel` **n'a aucun champ coordonnée** (x/y) : la position exacte d'un
  capteur sur le schéma n'est pas persistable. Contournement assumé côté frontend :
  note de position (tiercelle verticale) en mode détaillé via `position_note` ;
  en mode simple, seuls muscle + côté sont enregistrés (notice affichée à l'utilisateur).
  Un couple `(x, y)` normalisé par canal permettrait de rejouer le placement exact.

## Tâches
- [x] Pages et assistant, formulaires RHF + Zod ; photo en option avec limites de taille/type affichées.
- [x] Gestion des états de lecture seule (setup figé) avec action « Nouvelle version ».
- [x] Intégration du niveau de comparabilité et des raisons **telles que fournies par le backend**.
- [x] Guides de placement affichés dans l'assistant.
- [x] Captures Playwright.
- [x] Extension « placement visuel » : onglet « Schéma du corps » (clic sur zone → muscle
      pré-rempli + côté déduit, marqueurs multi-capteurs, repli clavier, note de position
      en mode détaillé). L'ancienne page (liste + assistant) est conservée.

## Tests
- Création d'un setup simple en quelques actions ; création détaillée.
- Setup utilisé : modification refusée côté interface et nouvelle version possible ; devenir des calibrations selon « placement inchangé ».
- Affichage des cinq niveaux de comparabilité.
- Invalidation d'une calibration, permissions (coach avec/sans scope).
- Placement visuel : mapping zone↔muscle pur (unitaire), côté athlète déduit du clic,
  zone non plaçable, repli clavier, corps `POST`/`PUT` envoyés (simple vs détaillé),
  validation canal, onglet visible selon les droits (`SetupsPanel.test.tsx`).

## Critères d'acceptation
- Un sportif déclare un placement simple facilement ; un coach déclare un placement détaillé.
- `make check` passe.
