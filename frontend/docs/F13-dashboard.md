# F13 — Tableau de bord

## Objectif
La page d'arrivée après connexion : vue d'ensemble claire de l'activité de l'athlète actif, et guide de démarrage pour les nouveaux utilisateurs.

## Pré-requis
F10, F11 (séances et indicateurs). Données de démonstration (F02).

## Périmètre
`/app` : cartes, dernières séances, tendances, onboarding.

## Hors périmètre
Comparaisons détaillées (F14), vue coach multi-sportifs (F16).

## Contenu
- **Salutation** discrète et sélecteur d'athlète actif visible.
- **Cartes statistiques** (`StatCard`) : séances sur la semaine/le mois, durée cumulée, dernière séance (date, heure, exercice), nombre de séances avec avertissements — chacune « graph-first » : un mini-graphe léger (barres 7 j, comparaison période actuelle/précédente, aire de durée, anneau des séances à examiner, barres groupes musculaires, sparkline de la zone la plus sollicitée) au bas de la carte, alimentée aux mêmes agrégations backend. Chaque graphique est interactif (survol et tabulation) : une chip d'info montre la date, le nombre de séances, la durée ou le µV du point visé.
- **Tendance** (Recharts) : un indicateur choisi (par ex. RMS moyen par séance) sur la période, avec la mention des conditions de comparabilité quand elles ne sont pas garanties.
- **Heatmap annuelle** (façon openGym « stats ») : grille d'une colonne par semaine (lundi → dimanche) sur les 365 derniers jours UTC — une case par jour, intensité = séances terminées démarrées ce jour-là (quartiles du jour le plus chargé, palette séquentielle du thème), libellés de mois et jours (L/M/J), ligne d'inspection au survol (date, séances, durée) portant par défaut la synthèse de l'année, échelle « Moins → Plus » ; défilement horizontal sur mobile.
- **Dernières séances** : liste compacte avec statut et accès direct.
- **À examiner** : séances échouées ou avec données manquantes, analyses en erreur.
- **Actions rapides** : nouvelle séance, connecter le module PC, déclarer un placement.
- **Onboarding** (si peu de données) : étapes à cocher — activer le profil sportif, connecter un capteur (via le relay de capture), installer et autoriser le module PC, réaliser une première séance ; chaque étape a un lien et un état.

## Tâches
- [x] Page et composants du tableau de bord, mise en page responsive.
- [x] Données : agrégations servies par `GET /api/v1/athletes/{id}/summary/` (côté serveur, jamais recalculées ici) ; la liste compacte « Dernières séances » reste `GET /sessions/` (une seule page courte).
- [x] Graphique de tendance avec choix de l'indicateur et de la période ; réserves de comparabilité affichées.
- [x] Onboarding dérivé de l'état réel (profil, capteurs, séances), jamais d'un état local arbitraire.
- [x] États vide très soignés (première connexion), chargement (squelettes), erreur partielle par carte.
- [x] Captures Playwright (nouvel utilisateur vs utilisateur de démonstration).
- [x] Phase 2 : synthèse étendue branchée — activité quotidienne (14 j), groupes/muscles avec équilibre G/D et schéma anatomique cliquable (zone ciblée filtrant la tendance), cartes statistiques enrichies (delta fenêtre précédente, zone la plus sollicitée).
- [x] Refonte visuelle : schéma anatomique rendu par `react-muscle-highlighter` (une vue à la fois — onglets Face/Dos —, intensité par cran de 1 à 5, silhouette selon le genre du profil), mapping pur groupes ↔ slugs testé (`body-map-mapping.ts`), légende accessible au clavier (`aria-pressed`), delta 30 jours sur les cartes de séances.
- [x] Phase 3 : cartes statistiques « graph-first » — chaque carte est portée par un mini-graphe (barres 7 j, comparaison 30 j actuel/précédent, aire de durée, anneau des séances à examiner, barres des groupes les plus actifs, sparkline de la zone la plus sollicitée, barre de durée de la dernière séance) ; la variation devient un chiffre gras + une légende muted ; la date de dernière séance est rendue date + heure séparées ; chaque graphe est interactif (chip au survol/tabulation : date, séances, durée, µV, plage horaire).
- [x] Heatmap annuelle (façon openGym « stats ») : bloc backend `heatmap` (365 jours UTC les plus récents, sémantique `daily_activity` — séances terminées démarrées ce jour-là + durée, fenêtre fixe indépendante de `period`/`metric`) ; mapping pur `toHeatmapWeeks` (colonnes lundi → dimanche, rembourrage en `null`) ; carte `ActivityHeatmapCard` pleine largeur — libellés de mois (règle du 1er), jours de semaine (L/M/J), niveaux par quartiles via les tokens `bg-seq-*` (aucune couleur en dur), ligne d'inspection au survol + synthèse de l'année, échelle « Moins → Plus », grille en `role="img"` avec résumé accessible (les cases ne sont pas des arrêts de tabulation), état vide « tous zéros » comme la carte quotidienne, défilement horizontal mobile.

## Tests
- Rendu avec et sans données, onboarding selon l'état réel, changement d'athlète actif.
- Cartes isolées en erreur sans casser la page.
- Heatmap : mapping `toHeatmapWeeks` (rembourrage lundi/dimanche, 365 jours → 52-53 colonnes, ordre conservé) + carte (grille, libellés de mois, survol date/séances/durée, état vide, squelette, erreur) ; assertions E2E (titre + échelle en démo, état vide nouvel utilisateur).
- **E2E** : connexion → tableau de bord → clic sur une séance.

## Critères d'acceptation
- Un nouvel utilisateur comprend quoi faire ensuite ; l'utilisateur de démonstration voit un tableau de bord riche et lisible.
- `make check` passe.
