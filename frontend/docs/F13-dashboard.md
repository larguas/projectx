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
- **Cartes statistiques** (`StatCard`) : séances sur la semaine/le mois, durée cumulée, dernière séance (date, exercice), nombre de séances avec avertissements.
- **Tendance** (Recharts, graphique en aire dégradé) : un indicateur choisi (par ex. RMS moyen par séance) sur la période, sur un panneau sombre immersif plein largeur en tête de page (halo volt, grille de points, tons inverses), avec la mention des conditions de comparabilité quand elles ne sont pas garanties. Les cartes statistiques restent en dessous.
- **Dernières séances** : liste compacte avec statut et accès direct.
- **À examiner** : séances échouées ou avec données manquantes, analyses en erreur.
- **Actions rapides** : nouvelle séance, connecter le module PC, déclarer un placement.
- **Onboarding** (si peu de données) : étapes à cocher — activer le profil sportif, enregistrer un capteur, installer et autoriser le module PC, réaliser une première séance ; chaque étape a un lien et un état.

## Tâches
- [x] Page et composants du tableau de bord, mise en page responsive.
- [x] Données : agrégations servies par `GET /api/v1/athletes/{id}/summary/` (côté serveur, jamais recalculées ici) ; la liste compacte « Dernières séances » reste `GET /sessions/` (une seule page courte).
- [x] Graphique de tendance avec choix de l'indicateur et de la période ; réserves de comparabilité affichées.
- [x] Onboarding dérivé de l'état réel (profil, capteurs, séances), jamais d'un état local arbitraire.
- [x] États vide très soignés (première connexion), chargement (squelettes), erreur partielle par carte.
- [x] Captures Playwright (nouvel utilisateur vs utilisateur de démonstration).
- [x] Phase 2 : synthèse étendue branchée — activité quotidienne (14 j), groupes/muscles avec équilibre G/D et schéma anatomique cliquable (zone ciblée filtrant la tendance), cartes statistiques enrichies (delta fenêtre précédente, zone la plus sollicitée).
- [x] Phase 3 : héro immersif — la tendance est portée par un panneau sombre plein largeur (halo volt, grille de points, graphique en aire dégradée, tons inverses) ; les cartes statistiques restent en dessous.
- [x] Refonte visuelle : schéma anatomique rendu par `react-muscle-highlighter` (une vue à la fois — onglets Face/Dos —, intensité par cran de 1 à 5, silhouette selon le genre du profil), mapping pur groupes ↔ slugs testé (`body-map-mapping.ts`), légende accessible au clavier (`aria-pressed`), delta 30 jours sur les cartes de séances.

## Tests
- Rendu avec et sans données, onboarding selon l'état réel, changement d'athlète actif.
- Cartes isolées en erreur sans casser la page.
- **E2E** : connexion → tableau de bord → clic sur une séance.

## Critères d'acceptation
- Un nouvel utilisateur comprend quoi faire ensuite ; l'utilisateur de démonstration voit un tableau de bord riche et lisible.
- `make check` passe.
