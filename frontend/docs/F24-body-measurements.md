# F24 — Mensurations corporelles

## Objectif
Suivre ses mensurations au mètre ruban dans la durée, en complément du poids
(F22) : relevés horodatés de prise de mesures sur un catalogue de points
standard (pratique « couturier »), avec un **mannequin interactif** pour la
saisie et des courbes de suivi par point **et par côté** (les membres se
mesurent à gauche et à droite). Strictement **personnel** : l'API est
propriétaire uniquement (404 sur le profil d'un autre utilisateur, sans révéler
son existence).

## Pré-requis
F05, F07 (profil sportif), F22 (coque « Poids & mensurations »). Backend 17
(`/athletes/{id}/body-measurements/` : catalogue, relevés, progression) ;
backend 16 (Coach IA — catégorie `measurements`, divulgation v2).

## Périmètre
`/app/body-weight` devient **« Poids & mensurations »** : coque à onglets
(`?tab=weight|measurements`) — l'onglet « Poids » reste l'existant (F22),
l'onglet « Mensurations » est neuf. Navigation renommée (« Poids &
mensurations »). Le tableau de bord (carte « Poids », F22) n'est pas touché.

## Hors périmètre
Partage avec un coach/équipe (pas de scope — même décision que le poids),
longueurs (bras, cuisse…), objectifs/rappels, IMC/masse grasse, import CSV.
Écarts documentés côté backend (`17-body-measurements.md`).

## Contenu
- **Coque** (`BodyWeightPage`) : `PageHeader` + onglets shadcn `Tabs` synchronisés
  à l'URL (`?tab=`), onglet par défaut → paramètre supprimé de l'URL.
  `BodyWeightPanel` (F22) rendu tel quel dans l'onglet poids (son `PageHeader`
  a été remonté dans la coque — pas de double titre).
- **Mannequin** (`MeasurementCanvas`, `react-muscle-highlighter` — même
  bibliothèque que exercices/tableau de bord) : rendu **Face/Dos** (segmenté)
  et **Homme/Femme** (segmenté ; genre par défaut = `sex` du profil,
  `non_binary` → homme — le coach peut librement changer). Silhouette
  `aria-hidden` ; marqueurs en `<button>` focusables superposés (parité
  clavier/accessibilité) : point mesuré = pilule `bg-primary
  text-primary-foreground` avec la valeur, point non mesuré = simple pastille.
  Les points **bilatéraux** portent un marqueur PAR côté (miroir gauche/droite
  autour de la ligne médiane). Coordonnées des 9 points dans
  `measurement-points.ts` (calibrées, table de référence unique : `{left,
  right}` par genre). `ALL_SLOTS` (23 slugs) défini localement pour éviter tout
  couplage à la feature setups — sans quoi la bibliothèque garde son remplissage
  sombre par défaut.
- **Dialogue de saisie** (`SessionDialog`, création + édition) : le mannequin
  EST la saisie — clic sur un marqueur = champ du point ; les points de la vue
  courante sont aussi listés (`SiteValueList`) comme repli clavier/accessibilité
  (parité corps/liste). Les points bilatéraux portent un **sélecteur de côté**
  (les deux / gauche / droite — par défaut « les deux » à la création, dérivé
  des valeurs stockées à l'édition) avec un champ par côté ; le tronc a un
  champ unique. Formulaire : RHF + zod pour `measured_on` (jamais future) et
  `notes` (≤ 500) ; **valeurs = état local** `Record<string,string>` (clés
  `code` ou `code:side`) validé par un schéma zod construit depuis le catalogue
  — **saisie libre, aucune borne** (« au moins une mensuration » → bannière
  globale). Libellés et repères viennent du catalogue backend (données) ;
  chrome UI via i18n.
- **Courbes** (`MeasurementsChartCard`) : `ChartCard` + Recharts `LineChart`,
  **une courbe par point de mesure et par côté**, TOUTES affichées par défaut :
  popover « Courbes » à cases à cocher choisit ce qui est comparé (par exemple
  biceps gauche + biceps droit), compteur visible/total sur le bouton. Chaque
  série a sa teinte catégorielle (palette du thème portée à **14 teintes** =
  maximum du catalogue : 4 points du tronc + 5 bilatéraux × 2 côtés). Les
  séries sont fusionnées par date (trous = `null`, la courbe les traverse).
  **L'échelle Y suit les séries cochées** : domaine borné par les données
  visibles (padding proportionnel), graduations « rondes » (0,5 / 1 / 2 / 5 /
  10 / 20 / 50 cm) choisies pour ≤ 8 graduations — comparer deux courbes
  proches resserre l'axe (pas de 0,5 cm) et garde les écarts de ~1 cm lisibles.
  Animation d'apparition des courbes désactivée sous `prefers-reduced-motion`
  (convention `ProgressChart`). Valeurs servies par `GET …/progress/`
  (calculs 100 % serveur).
- **Dernières mensurations** (`LatestBodyCard`, à côté des courbes) : le corps
  avec la DERNIÈRE valeur par point ET côté (`latest_cm` de la progression —
  calculs serveur), même rendu que le mannequin de saisie via son **mode
  lecture seule** (`MeasurementCanvas` sans `onSitePress` : marqueurs non
  interactifs en spans — valeur en infobulle, calque `aria-hidden` — et choix
  Homme/Femme masqué, silhouette figée sur le sexe du profil). Le choix
  Face/Dos reste disponible (points répartis entre les deux vues). Les valeurs
  sont énoncées par une liste sr-only (point + côté + tour de mètre).
- **Historique** (`SessionList`, motif `EntryList` de F22) : liste
  antéchronologique (date, points saisis, notes), édition (PATCH — `values` =
  remplacement complet), suppression avec confirmation, pagination serveur.
- **Sans profil sportif** : état vide + lien « Créer mon profil sportif »
  (même motif que F22).
- **i18n** : namespace `bodyMeasurements.*` (fr + en), libellés nav
  « Poids & mensurations » / « Weight & measurements »,
  `coachAi.disclosure.categories.measurements` (divulgation v2 — consentement
  redemandé à tout le monde, intentionnel).

## Tâches
- [x] Dossier `src/features/body-measurements/` : API typée sur le schéma
  généré, hooks TanStack Query (clés `queryKeys.bodyMeasurements`),
  composants (`MeasurementCanvas`, `SiteValueList`, `SessionDialog`,
  `MeasurementsChartCard`, `SessionList`, `MeasurementsPanel`), table de
  coordonnées `measurement-points.ts`.
- [x] Coque `BodyWeightPage` en onglets (`?tab=`), refactor `BodyWeightPanel`
  (PageHeader remonté dans la coque), entrée de navigation renommée.
- [x] i18n fr/en complet (aucune chaîne en dur), tokens uniquement.
- [x] Tests unitaires (23) : table de coordonnées (11) + panneau/dialogue
  (12) : affichage + écart, état vide sans profil, création via mannequin +
  parité marqueurs/liste, bannière « au moins une », sélecteur de côté +
  valeur par côté (bilatéral), silhouette suivant le sexe du profil, 409
  `entry_exists`, édition (PATCH remplacement complet), suppression avec
  confirmation, pagination.
- [x] E2E `f24-body-measurements.spec.ts` : affichage, création + nettoyage,
  parcours BILATÉRAL (choix du côté, champ par côté, marqueurs par côté),
  3 états × 2 viewports × 2 thèmes, axe clair/sombre. `f22-body-weight.spec.ts`
  aligné sur le nouveau titre.
- [x] Seed démo : relevés de mensurations pour Awa (4 relevés, taille
  87,5 → 84,0, cou 39,0 → 38,0 — membres par côté, droite légèrement
  dominante) et Lucas (biceps 38,5 → 40,0 — gauche dominante).
- [x] Vérification visuelle Playwright (1440/390, clair/sombre) — captures
  relu, alignement des marqueurs face/dos vérifié.
- [x] Carte « Dernières mensurations » à côté des courbes (`LatestBodyCard`) :
  mannequin en lecture seule avec la dernière valeur par point/côté, mode
  lecture seule de `MeasurementCanvas`, i18n fr/en, 2 tests unitaires,
  captures Playwright relues (1440/390, clair/sombre) + axe clair/sombre.
- [x] Graphe multi-courbes : une courbe par point/côté affichées par défaut,
  cases à cocher « Courbes » (popover), palette catégorielle 14 teintes
  (tokens `--chart-9..14`), échelle Y adaptative sur les séries visibles
  (graduations rondes, décimales quand nécessaire), `ChartCard` enrichi
  (`fill` pour les grilles à hauteur égale, `swatchColor` en légende),
  animation neutralisée en reduced-motion, captures stabilisées (mesure
  stable du graphique). i18n fr/en, tests unitaires (affichage multi-courbes
  + comparaison par cases à cocher + tout décocher), e2e réécrit, captures
  relues (1440/390, clair/sombre).

## Tests
- Unitaires : see Tâches (27 tests, MSW typé : création, bilatéral, 409,
  PATCH, suppression, pagination, états vides, carte « dernières mensurations »
  en lecture seule, courbes multi-séries + cases à cocher).
- E2E : parcours complet contre le vrai backend avec données de démonstration,
  captures + axe.

## Critères d'acceptation
- Le propriétaire voit SES mensurations ; l'isolation (404) n'est jamais
  contournée ni révélée dans l'interface.
- Aucune règle métier dupliquée : catalogue (côtés bilatéraux), séries, écarts
  viennent du backend ; le frontend affiche sans interpréter (aucune couleur
  « bien/mal »). La saisie est LIBRE (aucune borne : l'utilisateur saisit ce
  qu'il mesure).
- Saisie accessible : mannequin (souris/tactile) ET liste des points
  (clavier), mêmes données, même validation ; un marqueur par côté pour les
  points bilatéraux.
- Le libellé « séance » n'apparaît nulle part dans l'interface (la saisie est
  « des mensurations ») ; le vocabulaire backend (modèles, admin) est inchangé.
- `make check` passe (lint, format, typecheck, api-client-check, tests, build).
