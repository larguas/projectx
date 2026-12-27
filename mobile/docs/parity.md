# Parité mobile ↔ frontend — matrice de suivi

Document vivant : état d'avancement du portage des fonctionnalités frontend
vers l'app mobile (`src/app/`, `src/features/`), mis à jour à chaque phase.

Légende : ✅ fait · 🔶 partiel · ⬜ à faire · ➖ non-objectif (assumé).

Règle transverse (voir `AGENTS.md`) : aucune logique métier dupliquée —
comparabilité, réserves, plans et progressions viennent du backend ; le
mobile formate et affiche.

## Suivi corporel

| Fonctionnalité | État | Détail |
| --- | --- | --- |
| F22 Poids (pesées) | ✅ | Synthèse serveur, check-in, courbe + ligne d'objectif, plan (GET/PUT), création/édition/suppression, validation 20–400 kg, 409 `entry_exists` dédié (`features/body-weight/`, `settings/body-weight.tsx`). |
| F24 Mensurations | ✅ | Formulaire complet (date, notes, SideChoice bilatéral, mannequin marqueur→champ), édition PATCH (valeurs en remplacement complet), 409 `entry_exists` dédié, deltas en ton neutre, Intl (dates/valeurs), pagination infinie de l'historique, invalidation `queryKeys` (`features/measurements/`, `settings/measurements.tsx`). Carte « Dernières mensurations » : corps en lecture seule (Face/Dos), marqueurs seulement sur les points renseignés, valeurs listées sous le corps, `latest_cm` serveur via l'endpoint progress — jamais recalculé (`LatestMeasurementsCard`, en-tête de la vue Suivi ; `966e117`). Vues : **Suivi en premier** (défaut), historique ensuite. Marqueurs = pastilles adaptatives centrées (aucune troncature > 2 caractères) ; appui/appui long → alerte valeur exacte (`6fd9faf`). |

## Séances & acquisition

| Fonctionnalité | État | Détail |
| --- | --- | --- |
| Séances — liste | 🔶 | **Onglet « Séances »** (hub d'activité, remplace l'onglet Exercices) : `SegmentedControl` Séances \| Programmes, un segment monté à la fois (`app/(tabs)/sessions.tsx` + `SessionsListPanel`). Pagination Précédent/Suivant (miroir frontend), filtre statut en puces défilantes (dont « échouées »), dates Intl, source en libellé i18n, création manuelle + bouton « Nouvelle séance ». Restent à portér : filtres avancés (sportif, type, exercice, appareil, période, placement non déclaré) et tri — i18n déjà en place, phase 8. |
| Séances — détail | ✅ | Annulation (`POST .../cancel/`) dans l'onglet Résumé : gating `session.editable` && (créée \| enregistrement), confirmation native, 409/403 gérés, invalidation détail + liste. Carte « Programme » (`SessionWorkoutCard`) quand la séance porte un plan : liste des exercices (ordre + prescription openGym), tap → fiche exercice, « Voir le programme » → détail du plan ; carte tuée en silence si le backend refuse la lecture (`f483308`). Onglets au nombre du frontend (Résumé/Analyse/Insights/Signaux/Annotations/Intégrité) — `Intégrité` = placeholder miroir (vue de données à venir, comme le frontend). `SegmentedControl` rendu défilable (6 onglets). Démarrer/Terminer : via le lecteur guidé (ligne ci-dessous) ; pause/reprise d'acquisition : voir non-objectifs. |
| Séances — lecteur guidé (F10) | ✅ | Portage du runner web (`SessionRunPanel`) : route `session/[id]/run` (écran fin), entrée depuis l'onglet Résumé quand la séance porte un plan (créée \| enregistrement \| terminée → « Récapitulatif »). Déroulé par étapes (exercice ou circuit complet) avec « Début/Fin » PAR série (exercice isolé) ou PAR tour (circuit) — miroir du rythme réel ; minuteur de repos montant (`useRestTimer` : ±15 s sur la cible, pause/reprise, « Fin du repos », annonce une fois du repos atteint) ; feuille de validation `StepValidateSheet` (Modal plein écran — miroir du dialog web : champ XOR reps/durée par type de série, poids optionnel, pré-remplissage cibles → journaux en correction → 0 en fin anticipée, bornes miroir backend `999`/`86400`, regroupement par ligne avec médias pour les circuits, confirmation destructive en fin anticipée) ; correction d'étape (remplacement + durées conservées), fin anticipée (séries restantes validées à 0, modifiables), remplacement conditionnel des tours de circuit partiels ; chronos `duration_seconds` (Fin − Début, repli sur la validation précédente, plafond 86 400 s) et `rest_taken_seconds` réellement pris (pauses exclues) ; « déclaré vs fait » (`WorkoutSummaryView` : conformité backend par série, totaux déclarés/réels + volume, séries orphelines, état « aucune série validée ») ; états created (carte démarrer) / recording / completed (récapitulatif) / cancelled / failed / sans plan. Adaptations mobiles : toasts sonner → bandeau de notice inline (3 s) ; dialogue de fin de séance → `Alert` natif ; barre d'action collante → action principale pleine largeur en tête du corps ; squelettes → `LoadingState`. Tests : steps, chrono, formats, séries temporelles (47 cas). |
| Séances — analyse du temps (Bloc 1) | ✅ | `features/sessions/time/` : section `SessionTimeSection` (variantes `summary`/`full`) branchée dans le récapitulatif du lecteur (si séries mesurées) et l'onglet Analyse (miroir frontend : branche `no_run` + `succeeded`, après l'en-tête). 4 graphs NATIFS (react-native-svg / Views — zéro lib de graph, convention mobile) : travail/repos par série (barres empilées horizontales), adhérence au repos (barres groupées verticales), cible par segment (barres + repère cible absolu), allure (primitives kit `AreaChart`) — tap → panneau détail épinglé sous le graph (miroir des tooltips Recharts) ; KPI en cartes locales (pas de `StatCard` générique côté mobile) ; « non mesuré » (`null` backend) jamais affiché comme zéro ; chiffres backend uniquement (autorité), même clé de cache `sessionWorkoutSummary` que le récapitulatif. |
| Séances — canaux (création) | ✅ | Déclaration manuelle à la création (`ChannelRowsEditor`) : appareil (connectés), n° ≥ 1, muscle, côté, type, unités ; uniquement sans placement (règle croisée backend). Édition après création : non-objectif assumé (voir plus bas). |
| Acquisition live | ✅ | Détection capteur, muscles/côté explicites au démarrage (aucun défaut trompeur), outbox SQLite, upload par blocs. |
| Builder d'entraînements (F08) | ✅ | Phase 7 : liste paginée + création (`WorkoutListPanel` — segment « Programmes » du hub Séances et écran Réglages), écran détail lecture seule (média, type de mouvement, prescription avec replis openGym, badge circuit — `workoutDisplay`), édition nom/notes, suppression (`de5d6e4`) ; constructeur `app/workout/[id]/builder.tsx` : lignes dépliables (séries 1–10, XOR reps/durée, poids, repos), picker exercices (recherche serveur anti-rebond, « déjà ajouté »), réordonnancement montées/descentes, suppression avec réparation des circuits, sauvegarde `PUT /exercises/` intégrale (`79126c7`) ; pyramide openGym (presets, cellules 1–100 ou « max », poids/repos par série normalisés) + circuits (dialogue Circuit/EMOM/AMRAP, groupes contigus ≥ 2, champs portés par le circuit masqués sur les lignes membres) (`539faf0`). Validation locale miroir du contrat openGym — backend autorité. Liste : **balayage iOS** des lignes (`SwipeableRow`, kit UI — PanResponder/Animated purs) → Modifier (constructeur direct) + Supprimer (si `editable`, confirmation destructive ; confort — backend autorité) (`fd9f252`) ; **maintien du doigt** → feuille d'édition nom/notes (même `WorkoutEditSheet` que le détail, gating `editable`) (`1d51341`). Restent : édition du rattachement sportif à l'édition (reporté), facettes du picker (zone/équipement/catégorie), édition `parameters` (non-objectif). |
| Setups — liste (placements) | ✅ | Versions courantes du sportif CONSULTÉ (`/athletes/{id}/setups/current/`, cible = athlète actif F07 + `AthleteContextBar`), badges « Figé » (`is_used`) / niveau (`simple`\|`detailed`) / courant, compteur de canaux, état dédié « aucun athlète » (`aa05832`). Tap → écran détail. Pagination frontend reportée (page unique, volume petit). |
| Setups — détail + guides | ✅ | Écran `setup/[id]` : badges (version, niveau, figé, courant), notes, bandeau « figé », canaux numérotés (muscle, côté, capteur, distance inter-électrodes, préparation cutanée, photo en URL absolue `/media/`), historique des versions (chaîne `parent` côté client, plafond 50, tap → version), guides de placement par muscle distinct (`GET /muscles/{id}/placement-guide/`, 404 = état vide attendu) (`bd7c5d5`). Aperçu canvas = non-objectif (DOM couplé). |
| Setups — édition | ✅ | Écritures complètes : `SetupCreateSheet` (nom, niveau = choix d'affichage des champs détaillés — le backend recalcule le niveau réel — canaux, notes ; création non atomique `POST /setups/` + `PUT channels` avec invalidation systématique même si le PUT échoue), `SetupEditSheet` (nom + notes), `SetupChannelsSheet` (remplacement complet, mode détaillé forcé si niveau détaillé ou champ détaillé existant, géométrie `position_x/y/body_view` en passerelle — l'éditeur web n'est pas écrasé), `SetupNewVersionSheet` (option « placement inchangé » → rattache les calibrations), `SetupDeleteSheet` (refus 409 mappés). Codes stables → messages dédiés via `setupErrorMessage` partagé ; gating `setup.editable` (pas de `hasWrite` mobile ; backend autorité, 403/409 gérés). Pas d'upload photo (non-objectif). `d793e33`, `1bc56ff`, `474827c`, `4289388`. |
| Setups — calibrations + comparaison | ✅ | Phase 6d : liste paginée (`GET /athletes/{id}/calibrations/`, filtres serveur version/type/état en puces, bouton « suivant » seul — miroir frontend), état backend (`applicable`/`invalidated_at`/expirée), invalidation avec motif (`POST /calibrations/{id}/invalidate/`, 403 → message dédié) ; comparaison `GET /setups/compare/` (badge niveau + `CaveatList` backend, aucune différence chiffrée) ; onglets placements/comparer/calibrations (`SegmentedControl`). Adaptations : pas de gate `hasWrite` (backend = autorité), pas de toasts, sélecteurs en `ChoiceChips`. |
| Comparaisons (F14) | 🔶 | 3 vues (comparer / progression / équilibre), comparabilité + réserves du backend, athlète consulté (F07), deep link `?view=` (raccourcis coach). Restent : filtres exercice/groupe/période, graphique de progression (liste actuelle ; le graphique vit dans l'onglet Progression) — audit phase 8. |

## Coach & athlète

| Fonctionnalité | État | Détail |
| --- | --- | --- |
| Athlète actif (sélecteur/bannière) | ✅ | Store Zustand persisté (ID seul, validation au chargement → retour sur soi), feuille de sélection « Moi » + sportifs partagés avec badge d'accès, bannière « vous consultez les données de… ». Consommation (F07) : tableau de bord, onglet Progression, Comparaisons et Rapports — avec bannière + sélecteur sur chacun (`features/athletes/`, écrans concernés). Adaptation : sélecteur rendu par écran hôte (pas de barre supérieure globale côté mobile). |
| Espace coach — tableau de bord | ✅ | Sportifs suivis (scopes, activité 30 j, dernière séance, alertes) + invitations en attente (accepter/refuser) + recherche, filtres (tous/direct/équipe/alertes), regroupement par équipe, compteurs 7/30/90 j, expiration des partages (`b20d529`). |
| Espace coach — fiche athlète | ✅ | `settings/coach/[athleteId]` : athlète actif à l'entrée, bannière « données d'un autre utilisateur » + niveau d'accès (`ScopeChips`), raccourcis Séances/Progression/Équilibre/Rapports grisés selon scopes (confort — backend autorité), état 404 « partage révoqué », rapports sur la dernière séance terminée (`SessionReportActions` partagé) (`7f0e31d`). |
| Espace coach — comparaison multi-sportifs | ✅ | `settings/coach/compare` : indicateur commun, sélection N sportifs (présélection des 2 premiers), carte par sportif (dernière valeur, référence, équilibre G/D + badge, réserves backend), encart « Pas de classement » (règle F14), cache partagé avec Comparaisons (`5d3006a`). |
| Profil coach — activation/édition | ✅ | `settings/coach` : 404 → formulaire d'activation (`POST /coaches/`), carte profil → édition inline (`PATCH /coaches/{id}/`), erreurs stables (409/403/404) mappées, 404 à l'édition → retour activation, `coachProfileRules` + 8 tests (`e666c52`). |
| Assistant IA (coach) | ✅ | **Chatbot plein écran** (`84ee8a8`, remplace les anciennes cartes inline) : fil de discussion avec bulles (user volt à droite / assistant carte à gauche), composeur fixe en bas, actions rapides, disclaimer, avatars, refus médical (title + motif), bulles de travail et d'échec de job ; sélection des conversations en feuille (`ConversationSheet`), proposition/intake/review/refine en feuilles ; scroll automatique en fin de fil. Couche API inchangée (`coachAiApi`, polling 2,5 s). Cible l'athlète consulté (F07) ; apply/undo des propositions réservés au propriétaire (`3f4686b`). |

## Divers

| Fonctionnalité | État | Détail |
| --- | --- | --- |
| Upload photo | ⬜ | Phase 8. |
| Édition d'exercice | ⬜ | Phase 8. |
| Détail de rapport | ⬜ | Phase 8. |
| Onboarding (checklist) | ⬜ | Phase 8. |
| Séances — filtres avancés + tri | ⬜ | Phase 8 — athlete/type/exercice/appareil/période/placement non déclaré + tri ; i18n `sessions.filters`/`sessions.sort` déjà portés. |
| Séances — création : sélection du sportif | ⬜ | Phase 8 — le frontend permet de choisir un sportif autorisé ; mobile : figé sur son propre profil (`useMyAthlete`). |
| Profil / compte | ✅ | Y compris date de naissance (parse local, pas d'offset UTC). |
| Notifications (préférences) | ✅ | Centre de notifications + préférences. |
| Navigation — retour en haut | ✅ | Re-tap sur l'onglet courant = retour en haut de la liste (comportement natif iOS/Android) sur les 5 onglets défilables (`useScrollToTopOnTabPress` ; ScrollView via `scrollTo`, FlatList via `scrollToOffset` — les types RN 0.88 n'exposent pas `scrollTo` sur FlatList) (`f25dc7e`, élargi `63e018a`). |

## Non-objectifs assumés (➖)

- Notifications push, WebSocket realtime (le mobile rafraîchit à la demande).
- Pages marketing/légales, retour de checkout.
- Vue de données « Intégrité des données » (onglet présent des deux côtés en
  placeholder — le frontend comme le mobile n'affichent aucune donnée
  inventée ; le branchement de `GET .../ingestion/` reste à faire).
  Visionneuse de signaux complète : enveloppes min/max SVG seulement — voir
  `AGENTS.md`.
- Cartes inline de l'assistant IA côté coach : supersédées par le chatbot
  plein écran (`84ee8a8`) — plus d'écart d'UX à Assumer sur ce point.
- Graphe multi-séries des mensurations : adaptation mobile = une courbe par
  série (tap sur une ligne de suivi → détail AreaChart), plutôt que le
  popover à cases à cocher du frontend. Les séries/deltas viennent du backend.
- Édition des canaux après création d'une séance (`PUT .../channels/`) : le
  frontend web ne câble cet endpoint dans AUCUNE interface — le mobile
  n'ajoute pas d'UI pour un endpoint non utilisé (parité assumée). La
  déclaration manuelle vit dans le formulaire de création uniquement.
- Pause/Reprendre l'acquisition depuis le détail de séance : l'enregistrement
  passe par le flux live BLE mobile (`app/(tabs)/live.tsx`) — ces commandes
  relay relèvent de ce flux. (Démarrer/Terminer sont désormais portés dans le
  lecteur guidé — voir la matrice « Séances — lecteur guidé ».)
- Panneau « Mes sportifs » (accès rapide définir l'athlète actif depuis la
  liste des partageurs) : la gestion des partages vit dans l'écran Partages
  (`settings/account/sharing.tsx`) et le changement d'athlète dans le
  sélecteur des écrans — pas de doublon.
- Guide du module PC.

## Historique des phases

| Phase | Périmètre | Commits |
| --- | --- | --- |
| 0 | Hygiène (dead code, tokens, i18n `{{n}}`) + muscle/côté live explicites | `9e6d1d4`, `71b007b`, `2fa14da` |
| 1 | F22 poids : parité complète | `3795982`, `9dff3f9` |
| 2 | F24 mensurations : parité complète (+ `lib/isoForm` partagé) | `127826a` |
| 3a | Séances — liste : pagination, filtre statut (puces), Intl, i18n source | `aa725f5` |
| 3b | Séances — création manuelle (`SessionCreateSheet`, `ChannelRowsEditor`, `sessionCreate.ts`) + annulation détail + `ChoiceChips` | `51ddba3` |
| 4 | Athlète actif (F07) : store persisté + validation, sélecteur (feuille), bannière, dashboard | `fe821dd`, `45e4b28` |
| 5a | F07 consommation : comparaisons, rapports, progression, coach IA (athlète consulté + bannière/sélecteur) | `c6da94d`, `3f4686b` |
| 5b | Espace coach (F16) : fiche athlète (bannière, scopes, raccourcis, rapports) + `SessionReportActions`/`ScopeChips` partagés | `7f0e31d` |
| 5c | Profil coach : activation (`POST /coaches/`) + édition inline (`PATCH`), erreurs stables, `coachProfileRules` | `e666c52` |
| 5d | Comparaison multi-sportifs (F16) : `settings/coach/compare`, règle « pas de classement », cache F14 partagé | `5d3006a` |
| 5e | Tableau de bord coach étendu : recherche, filtres accès, regroupement équipes, 7/30/90 j, expiration | `b20d529` |
| 5f | Détail séance : onglet Intégrité (placeholder miroir frontend) + `SegmentedControl` défilable | `c34441f` |
| 6a | Setups — liste : cible athlète actif (F07) + contexte, badges figé/niveau, `setupApi` socle lecture | `aa05832` |
| 6b | Setups — détail : canaux numérotés + photos, bandeau figé, lignée `parent` (plafond 50), guides de placement (404 = vide), navigation liste → détail | `bd7c5d5` |
| 6c | Setups — écritures : API + erreurs stables, logique/éditeur de canaux, création, édition, canaux, nouvelle version, suppression | `d793e33`, `1bc56ff`, `474827c`, `4289388` |
| 6d | Setups — calibrations + comparaison : API (`compareSetups`, `calibrationApi`), section calibrations (filtres serveur, pagination, invalidation motivée), vue comparaison, onglets de l'écran | `8e18c0e`, `80b4bee`, `9426d06` |
| 6+ | Setups (éditeur visuel, photo), divers | à venir |
| 7a | Entraînements — API plans (`workoutApi` : liste, détail, écritures, lignes) | `0a97ebf` |
| 7b | Entraînements — écran détail + édition/suppression + liste paginée (`workoutDisplay`, replis openGym) | `de5d6e4` |
| 7c | Constructeur de lignes : logique pure + tests, picker exercices, écran builder (réordonnancement, validation openGym, payload intégral) | `79126c7` |
| 7d | Constructeur — pyramide openGym (presets, cellules) + circuits (Circuit/EMOM/AMRAP, groupes contigus ≥ 2) | `539faf0` |
| UX-a | Retour en haut au re-tap d'onglet (Accueil, Direct, Progression, Profil) | `f25dc7e` |
| UX-b | Carte « Dernières mensurations » — corps en lecture seule, valeurs serveur | `966e117` |
| UX-c | Coach IA redessiné en chatbot plein écran (bulles, composeur, feuilles) | `84ee8a8` |
| UX-d | Détail séance — carte programme : exercices du plan + drill-down | `f483308` |
| UX-e | Onglet « Séances » — hub séances + programmes segmenté ; exercices → route de pile | `63e018a` |
| UX-f | Mensurations : Suivi en premier, marqueurs pastilles adaptatifs + appui → valeur exacte | `6fd9faf` |
| UX-g | Balayage iOS des lignes programmes (`SwipeableRow`) — Modifier / Supprimer | `fd9f252` |
| UX-h | Maintien du doigt sur une ligne programme → édition nom/notes (`WorkoutEditSheet`) | `1d51341` |
| UX-i | Thème clair épuré : volt lime profond (`#4d7c0f`, ~5:1) + texte blanc, bordures adoucies, halo CTA neutre en clair — écart assumé vs palette frontend | `65cc2cd` |
| UX-j | Thème clair affinée (retour utilisateur) : CTA = `primary` quasi-noir premium (texte blanc), le vert lime profond devient un accent DISCRET (icônes, onglets, sélections, marqueurs) ; thème sombre inchangé | `1a30bd0` |
| UX-k | Thème clair « Clean Sport » (investigation web : Strava × Apple × Material 3) : surfaces Apple (`#f5f5f7`/`#1d1d1f`/graphite `#6e6e73`), UN seul accent vert sport frais `#15803d` (~5:1, teinte ~140° — ni olive ni électrique) sur CTA, onglets, icônes et sélections ; thème sombre inchangé | `93be8d7` |
| UX-l | Erreurs contextualisées : la clé i18n `common.error` (inexistante → clé brute affichée, vue dans Signaux séance) remplacée par `errorKeyFromApiError` → `errors.*` dans 5 ErrorState | `5a21861` |
| F10 | Portage mobile du lecteur guidé (F10) + analyse du temps (Bloc 1) — miroir des commits web `9a9b6b8`→`ad18cdf` : socle (schéma API, queryKeys, i18n `sessionRun`/`sessionTime`) + runner/récapitulatif + graphs natifs temps | `20aad96`, `3fae6b5` |