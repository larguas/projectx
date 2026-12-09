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
- **Détail d'un setup** : canaux, historique des versions (lignée), bouton « Nouvelle version » (avec choix « le placement physique n'a pas changé » qui conserve les calibrations), guide de placement par muscle (texte, référence, image), **suppression** (dialogue de confirmation ; bouton proposé seulement sur la version courante non figée — les autres refus backend, calibrations et versions enfants, sont mappés en messages dédiés).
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
- **Déplacement des capteurs posés** : glisser-déposer au pointeur (seuil de 4 px,
  capture du pointeur) ou flèches du clavier (2 %, Maj = 5 %) tant que le marqueur
  est focus. Au drop, le point est re-hit-testé (`elementsFromPoint`) :
  - même zone → muscle conservé, tiercelle recalculée ;
  - zone différente → muscle réinitialisé au défaut de la nouvelle zone, côté
    recalculé depuis x (sauf zone médiane) ;
  - drop hors zone plaçable → position seule mise à jour (muscle intact).
- **Repli clavier** (`<details>` sous le schéma) : un bouton par zone plaçable de la
  vue, ajout au centroïde de la zone (les paths SVG ne sont pas focusables).
- **Sauvegarde** : même contrat que l'assistant existant — `POST /setups/` puis
  `PUT .../channels/` ; retour à la liste après création. La géométrie
  (`position_x`/`position_y`/`body_view`) est envoyée dans les **deux** niveaux.
- **Détail d'un setup** : les canaux géolocalisés sont rejoués sur le schéma
  (`PlacementPreviewMap`, lecture seule) — une figure par vue utilisée, marqueurs
  numérotés assortis aux lignes de canaux. Les setups saisis classiquement (sans
  coordonnées) n'affichent pas d'aperçu.
- **Ouvert** : l'édition d'un setup existant (nouvelle version) passe encore par
  l'assistant/liste ; le placement visuel n'est pas (pas encore) proposé pour une
  nouvelle version d'un setup figé.

### Résolu côté backend (géométrie du placement)

- `SetupChannel` porte désormais `position_x`/`position_y` (ratios 0..1, nullable)
  et `body_view` (`front`/`back`, nullable) — migration `0005`, bornes 0..1
  validées (400 hors bornes), `null` = « pas de géométrie » (saisie classique).
  La géométrie est disponible dans les **deux** niveaux de détail et ne compte
  pas comme champ détaillé : un placement posé sur le schéma reste au niveau
  « simple » (sémantique de comparaison inchangée, doc backend 05b).
- `new_version` copie la géométrie comme les autres champs du canal.
- L'édition de canaux (`SetupChannelsDialog`/`ChannelRowsEditor`) fait
  **passerelle** de la géométrie : non éditable là, mais conservée au
  remplacement atomique des canaux (sinon les positions seraient perdues).

## Tâches
- [x] Pages et assistant, formulaires RHF + Zod ; photo en option avec limites de taille/type affichées.
- [x] Gestion des états de lecture seule (setup figé) avec action « Nouvelle version ».
- [x] Intégration du niveau de comparabilité et des raisons **telles que fournies par le backend**.
- [x] Guides de placement affichés dans l'assistant.
- [x] Captures Playwright.
- [x] Extension « placement visuel » : onglet « Schéma du corps » (clic sur zone → muscle
      pré-rempli + côté déduit, marqueurs multi-capteurs, repli clavier, note de position
      en mode détaillé). L'ancienne page (liste + assistant) est conservée.
- [x] Géométrie persistée (`position_x`/`position_y`/`body_view`, backend 05b) :
      déplacement des marqueurs (glisser-déposer + flèches clavier), aperçu du
      placement dans le détail d'un setup, pass-through de la géométrie dans
      l'édition de canaux.
- [x] Suppression d'un placement (09/12/2026) : bouton « Supprimer » dans le détail
      (version courante éditable uniquement), dialogue de confirmation nom + version,
      `DELETE /setups/{id}/`, toast + invalidation du cache `setups`, retour à la
      liste ; refus 409 (`setup_frozen`, `has_newer_version`, `has_calibrations`)
      en messages dédiés dans le dialogue. Captures du détail et du dialogue
      (1440 px + 390 px, clair/sombre).

## Tests
- Création d'un setup simple en quelques actions ; création détaillée.
- Setup utilisé : modification refusée côté interface et nouvelle version possible ; devenir des calibrations selon « placement inchangé ».
- Affichage des cinq niveaux de comparabilité.
- Invalidation d'une calibration, permissions (coach avec/sans scope).
- Placement visuel : mapping zone↔muscle pur (unitaire), côté athlète déduit du clic,
  zone non plaçable, repli clavier, corps `POST`/`PUT` envoyés (simple vs détaillé),
  validation canal, onglet visible selon les droits (`SetupsPanel.test.tsx`).
- Géométrie : corps `PUT` avec `position_x`/`position_y`/`body_view` (JSON + multipart),
  déplacement clavier des marqueurs, pass-through dans l'édition de canaux,
  aperçu du détail (figure par vue + numéros assortis, absent sans géométrie).
- Suppression : bouton absent si figé / version aînée / lecture seule, confirmation →
  `DELETE` + retour à la liste, annulation sans appel, refus 409 en messages dédiés
  (`SetupDeleteDialog.test.tsx`, `SetupDetailPanel.test.tsx`).

## Critères d'acceptation
- Un sportif déclare un placement simple facilement ; un coach déclare un placement détaillé.
- `make check` passe.
