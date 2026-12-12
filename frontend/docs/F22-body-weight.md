# F22 — Suivi du poids de corps

## Objectif
Suivre son poids dans la durée, à la openGym : pesées horodatées, objectif
atteignable et invitations périodiques à peser selon une fréquence de pesée
configurable. Strictement **personnel** : l'API est propriétaire uniquement
(404 sur le profil d'un autre utilisateur, sans révéler son existence).

## Pré-requis
F05, F07 (profil sportif). Backend 15 (`/athletes/{id}/body-weight/` : pesées,
plan, progression, rappels celery-beat).

## Périmètre
`/app/body-weight` : page de suivi personnelle, entrée de navigation,
notification d'invitation à peser. Synchronisation du champ « Poids » du
profil sportif (F07, `/app/account/sport`) avec ce suivi : une saisie du
profil devient la pesée du jour (pas de double saisie). Carte « Poids » du
tableau de bord (F13) : courbe miniature + poids courant, sur le profil
propio uniquement.

## Hors périmètre
Composition corporelle (masse grasse…), suivi du poids d'un autre sportif
(vue coach), modèle d'objectifs large (performances, volumes — voir
`00-index.md`), toute interprétation médicale.

## Contenu
- **Navigation** : entrée « Poids » (icône `Scale`) → `/app/body-weight`. Le
  sélecteur d'athlète actif **ne s'y applique pas** : la page utilise toujours
  le PROPRE profil sportif (`findOwnProfile`), jamais un profil partagé.
- **Invitation à peser** (`CheckInBanner`) : affichée quand le backend indique
  que la pesée est due (`progress.check_in.due`) — avec le nombre de jours de
  retard (pluriels i18next). Le frontend ne recalcule aucune échéance.
- **Synthèse** (3 `StatCard`) : poids actuel (+ date de dernière pesée),
  objectif (écart « X kg à perdre / à prendre » ou « objectif atteint »,
  sens donné par `direction` du backend), tendance hebdomadaire (régression
  linéaire `kg/semaine` + `%`, teinte **neutre** assumée — une variation de
  poids n'est ni bonne ni mauvaise en soi).
- **Courbe** (`WeightChartCard`, Recharts) : toutes les pesées, objectif en
  ligne de référence pointillée ; le domaine de l'axe Y inclut l'objectif ;
  mention « indicateur indicatif, sans interprétation médicale ».
- **Plan de suivi** (carte résumé + dialogue) : objectif optionnel
  (20–400 kg), fréquence de pesée — **liste verticale** (radio sémantique,
  `RadioGroup`) des cinq choix : quotidien / hebdomadaire / bimensuelle /
  mensuelle / personnalisée —, intervalle personnalisé (1–180 jours, requis
  pour « personnalisée » — règle croisée validée localement ET côté serveur),
  invitations activables (`Switch`). PUT tolérant : le formulaire envoie
  toujours le jeu complet ; champ vide = `null` (effacement). La liste évite
  tout problème de wrapping des libellés français (une ligne par choix,
  même en 390 px). Le résumé de la carte omet la parenthèse d'intervalle
  quand celui-ci vaut un jour (« Quotidien » suffit).
- **Dialogue de pesée** (`LogWeightDialog`, création + édition) : date
  (jamais future), masse bornée 20–400 kg (`valueAsNumber` + zod v4 : champ
  vide → « requis »), notes optionnelles (500 caractères). Doublon de jour :
  409 `entry_exists` → message dédié ; erreurs de champs DRF rattachées aux
  champs (`attachFieldErrors`).
- **Historique** (`EntryList`) : liste antéchronologique **compacte** — cinq
  pesées, un « Tout afficher (N) » déplie la page courante (« Replier » pour
  replier) ; la pagination serveur (Précédent/Suivant) ne subsiste que si la
  page déborde. Édition, suppression avec confirmation en dialogue
  (irréversible — pas de composant `AlertDialog` au repo, motif du dialogue de
  confirmation assumé).
- **Carte « Poids » du tableau de bord** (`StatCardsRow` + `WeightArea`) :
  même motif que la carte « Durée cumulée » (aire SVG minimale, chip au survol
  avec date + masse, dernière pesée au focus). Valeurs servies par
  `GET /athletes/{id}/body-weight/progress/` (requête dédiée, `useDashboardWeight`) :
  poids courant, « Dernière pesée : date ». Carte **masquée sur un profil
  partagé** (l'API est propriétaire — 404 sans révéler l'existence) ; teinte
  neutre (`chart-8`) assumée, comme la tendance. État vide : « — » +
  « Aucune pesée enregistrée », pas de graphique.
- **Sans profil sportif** : état vide + lien « Créer mon profil sportif »
  (`/app/account/sport`).
- **Notifications** : type `weight_checkin` (icône `Scale`) → lien vers la
  page ; l'invitation périodique est émise par celery-beat côté backend
  (tâche quotidienne 08:00 UTC, idempotente via `last_reminder_at`).
- **i18n** : namespace `bodyWeight.*` (fr + en), pluriels `*_one`/`*_other`
  (jours de retard, nombre de pesées).

## Tâches
- [x] Dossier `src/features/body-weight/` : API typée sur le schéma généré
  (`make api-client`), hooks TanStack Query (clés `queryKeys.bodyWeight`,
  invalidation du domaine après toute mutation), composants.
- [x] Route paresseuse `/app/body-weight`, entrée de navigation, lien de
  notification, icône par type.
- [x] i18n fr/en complet (aucune chaîne en dur), tokens uniquement.
- [x] Tests unitaires : couche API (MSW typé : 409 `entry_exists`, 404
  d'isolation, filtres, pagination, PUT plan), panneau (invitation, synthèse,
  plan, historique, création, suppression, état vide sans profil).
- [x] Vérification visuelle Playwright (desktop 1440 / mobile 390, clair et
  sombre) contre le vrai backend avec les données de démonstration.
- [x] E2E `f22-body-weight.spec.ts` (+ axe) — 17/17 (3 parcours, 12 captures,
  2 axe) ; le parcours plan couvre personnalisée → quotidienne → restauration
  hebdomadaire.
- [x] Rework UX des fréquences (retour utilisateur) : libellé « Fréquence de
  pesée » (l'ancien « Fréquence de logging » ne disait rien), choix en liste
  verticale, ajout de « Quotidien », « Personnalisée » au lieu de « Perso. » ;
  backend 15 aligné (enum `daily`, intervalle personnalisé 1–180 jours).
- [x] Démo : pesées seedées pour les sportifs de démonstration (Awa « perd
  vers 71 kg » hebdomadaire — invitation due ; Lucas « prend vers 86 kg »
  bimensuelle — à jour). Le seed ne renseigne plus `weight_kg` au profil :
  il est synchronisé depuis les pesées (sinon la sync créerait une pesée du
  jour et ferait disparaître le check-in dû).
- [x] Sync champ poids du profil ↔ pesées : le champ « Poids » du profil
  (F07) est expliqué par un indice (« s'enregistre comme pesée du jour —
  pas besoin de le ressaisir ») et la sauvegarde du profil invalide le
  domaine `queryKeys.bodyWeight`. La logique vit côté backend
  (`bodyweight.services.record_profile_weight`, branché sur la création et
  la mise à jour du profil ; aucune pesée si poids inchangé/vide/hors bornes
  20–400 kg).
- [x] Carte « Poids » du tableau de bord : courbe miniature (`WeightArea`,
  aire SVG + chip au survol, comme « Durée cumulée »), requête de progression
  dédiée masquée sur les profils partagés (API propriétaire), état vide et
  erreur isolés (« Réessayer » propre à la carte).
- [x] Historique compact : cinq pesées + « Tout afficher (N) » / « Replier »
  (`aria-expanded`/`aria-controls`) ; pagination serveur conservée uniquement
  quand la page déborde.

## Tests
- API : liste (filtres `from`/`to`, pagination), création 201, doublon 409,
  PATCH, suppression 204, 404 d'isolation, plan (GET/PUT), progression.
- Panneau : rendu complet (invitation + synthèse + plan + historique),
  invitation masquée si non due, état vide sans profil, création (POST +
  fermeture), suppression (confirmation + DELETE), historique compact
  (5 + déplier/replier, pagination serveur si débordement).
- Tableau de bord : carte « Poids » (profil propio — valeurs, courbe ; masquée
  sur profil partagé sans requête ; erreur isolée avec « Réessayer » ; état
  vide sans pesée), `WeightArea` (aire, chip au survol/focus, pesée unique,
  série vide).
- **E2E** : connexion démo → navigation « Poids » → pesée visible → saisie
  d'une pesée → plan modifiable (personnalisée 10 j → quotidienne →
  hebdomadaire) ; historique compact (5 → « Tout afficher » → « Replier ») ;
  carte « Poids » du tableau de bord démo ; captures desktop/mobile ×
  clair/sombre ; axe.

## Critères d'acceptation
- Le propriétaire voit SON suivi ; l'isolation (404) n'est jamais contournée
  ni révélée dans l'interface.
- Aucune règle métier dupliquée : échéance du check-in, tendance, écart à
  l'objectif viennent du backend.
- `make check` passe (lint, format, typecheck, api-client-check, tests, build).

## Correctifs transverses (composants partagés, exposés par F22)
- `ui/dialog.tsx` : sous `prefers-reduced-motion: reduce`, la durée d'animation
  globale tombe à ~0 ms et l'`animationend` attendue par le `Presence` de Radix
  peut être perdue (course d'images) — le dialogue fermé restait monté ET
  visible par-dessus la page (observé en E2E : test 3, 2ᵉ enregistrement).
  Les animations de sortie sont désormais gateées `motion-safe:` : sous
  `reduce`, aucune animation en sortie → `Presence` démonte immédiatement ;
  hors `reduce`, comportement inchangé. **Dette préexistante** : le même motif
  subsiste dans `popover`, `dropdown-menu`, `select`, `sheet`, `tooltip`
  (hors périmètre F22 — à traiter dans une session dédiée).
- `ui/segmented-control.tsx` : la prop opt-in `wrap` (ajoutée pour le plan de
  suivi) a été **retirée** lors du rework UX des fréquences — le dialogue
  utilise désormais une liste `RadioGroup` (composant existant, une ligne par
  choix). Le contrôle segmenté reste le rendu une ligne d'origine pour ses
  autres usages.

## Bugs corrigés en chemin (script de démo, hors périmètre fonctionnel)
- **Jeton expiré pendant le simulate** : `make demo-data` régénère les
  séances via `POST /sessions/simulate/` (~6 s/séance) ; le jeton d'accès
  expirait avant l'étape pondérale (401). `ensure_body_weight` se reconnecte
  désormais une fois en cas de 401.
- **Purge des rapports** : `SessionReport.session` est une clé PROTECT et
  l'API n'expose aucune suppression de rapport — le purge shell des séances
  démo levait `ProtectedError` dès qu'un rapport existait (latent depuis
  F17). Le purge supprime rapports + fichiers avant les runs d'analyse.