# Frontend web — Découpage en features

Chaque feature = une session opencode. Ordre à respecter (dépendances indiquées). Fichiers nommés `F01` à `F25`.

Parcours voulu : on arrive sur un **site vitrine** élégant, puis on se connecte à **l'application** (séances, graphiques, mesures…). Même application React : routes publiques (`/`, pages légales) et routes protégées (`/app/*`).

| # | Fichier | Feature | Dépend de | Taille |
|---|---|---|---|---|
| F01 | `F01-bootstrap.md` | Socle : Vite, TypeScript, Tailwind, tests, client d'API généré, CI | — | M |
| F02 | `F02-dev-fullstack.md` | Démarrer le vrai backend, proxy, données de démonstration | F01, backend 01 | M |
| F03 | `F03-design-system.md` | Design system « Apple » : tokens, composants, thèmes | F01 | L |
| F04 | `F04-marketing-site.md` | Site vitrine | F03 | L |
| F05 | `F05-app-shell-auth.md` | Coque de l'app, routage, authentification | F02, F03, backend 02 | L |
| F06 | `F06-account-settings.md` | Compte, sécurité, activation du module PC | F05 | M |
| F07 | `F07-athletes-coaches-sharing.md` | Sportifs, coachs, équipes, partage de données | F05, backend 03 | L |
| F08 | `F08-devices-exercises-workouts.md` | Capteurs, exercices, entraînements | F07, backend 04, 05 | M |
| F09 | `F09-setups-calibrations.md` | Placements de capteurs et calibrations | F08, backend 05b | M |
| F10 | `F10-sessions.md` | Liste et détail des séances, annotations | F07, backend 06 | L |
| F11 | `F11-session-analytics.md` | Indicateurs, qualité, traçabilité, retraitement | F10, backend 09 | L |
| F12 | `F12-signal-viewer.md` | Visualiseur de signaux EMG/IMU | F11, backend 09 | L |
| F13 | `F13-dashboard.md` | Tableau de bord | F11 | M |
| F14 | `F14-comparison-progress.md` | Comparaison, progression, équilibre | F11, backend 09, 12 | L |
| F15 | `F15-insights-assistant.md` | Insights et assistant | F14, backend 12 | M |
| F16 | `F16-coach-space.md` | Espace coach / B2B | F07, F13 | L |
| F17 | `F17-import-reports.md` | Import CSV, rapports, exports | F11, backend 11 | M |
| F18 | `F18-realtime-notifications.md` | WebSocket, notifications | F10, backend 10 | M |
| F19 | `F19-subscriptions.md` | Abonnements, tarifs, droits | F06, backend 13 | M |
| F20 | `F20-privacy-audit.md` | Confidentialité, historique d'accès, RGPD | F07, backend 14 | M |
| F21 | `F21-hardening-deploy.md` | Performance, accessibilité, SEO, sécurité, déploiement | toutes | M |
| F22 | `F22-body-weight.md` | Suivi du poids de corps (périodicité, objectif, invitations) | F07, backend 15 | M |
| F23 | `F23-coach-ai.md` | Coach IA génératif (chat local, programmes, propositions) | F07, F10, backend 16 | L |
| F24 | `F24-body-measurements.md` | Mensurations corporelles (mannequin interactif, courbes par point et côté) | F07, F22, backend 17 | M |
| F25 | `F25-i18n-multilingue.md` | i18n multilingue partagée web + mobile (en source ; es/ar ; RTL) | F01, F03 | L |

## Parcours le plus court « voir un graphique »

F01 → F02 → F03 → F05 → F07 (profil sportif seulement) → F10 → F11 → F12.
La vitrine **F04** est indépendante du backend : elle peut se faire en parallèle dès F03. F08 et F09 ne sont pas nécessaires pour **consulter** des séances créées par le simulateur ou par le module PC.
**MVP frontend** = F01 à F07 + F10 à F13 (+ F04). Le reste vient ensuite.

## Prérequis backend par feature

| Feature | Backend nécessaire |
|---|---|
| F01 | 01 (`backend/openapi.yaml` committé) |
| F02 | 01 (Docker, Makefile) ; 07 (simulateur) + 08/09 (analyses) pour les données de démo |
| F05, F06 | 02 (auth, vérification e-mail, device code, clients connectés) |
| F07 | 03 (profils, équipes, autorisations) |
| F08 | 04 (capteurs), 05 (exercices, muscles, entraînements) |
| F09 | 05b (setups, calibrations, comparaison de setups) |
| F10 | 06 (séances, annotations) ; 07 pour l'intégrité des données |
| F11, F12 | 09 (runs, indicateurs, signaux décimés) |
| F14 | 09 (comparabilité) ; 12 (progression, équilibre) |
| F15 | 12 (insights, assistant) |
| F17 | 11 (import, rapports) |
| F18 | 10 (WebSocket, notifications) |
| F19 | 13 (abonnements) |
| F20 | 14 (audit, export, suppression, consentements) |
| F22 | 15 (poids de corps, plan, rappels) |
| F23 | 16 (coach IA : chat, jobs Celery, propositions, consentement LLM) |
| F24 | 17 (mensurations : catalogue, relevés, progression par côté) ; 16 (catégorie `measurements`) |

Le backend est avancé à ton rythme : la page `/_dev/status` (F02) montre quelles fonctions sont disponibles. Quand une fonction manque, voir la règle des mocks dans `AGENTS.md`.

## Décisions d'architecture (à respecter dans toutes les features)

1. **Une seule application** : vitrine et app dans le même projet Vite, avec chargement différé (le code de l'app n'alourdit pas la vitrine). Un prérendu de la vitrine pour le SEO est prévu en F21.
2. **Client d'API généré** depuis `backend/openapi.yaml` ; la CI échoue en cas de dérive (`make api-client-check`).
3. **Développement contre le vrai backend**, via un proxy Vite (`/api`, `/ws`) : un seul port à exposer, pas de CORS en dev.
4. **Authentification** : jeton d'accès en mémoire ; jeton de rafraîchissement stocké localement (le backend renvoie les jetons dans le corps) ; rafraîchissement unique y compris entre onglets (Web Locks + BroadcastChannel) ; déconnexion = blacklist côté serveur.
5. **Athlète actif** : un état global « je consulte les données de … » (moi ou un sportif qui m'a autorisé). Toutes les pages de données y sont rattachées. L'interface s'adapte aux scopes mais le backend décide.
6. **Comparabilité et réserves viennent du backend** ; le frontend les affiche, jamais ne les devine.
7. **Signaux** : séries décimées min/max demandées à la fenêtre visible (zoom → nouvelle requête). Pas de signal brut dans le navigateur. **Suivi en direct sur le web (révisé 2026-12)** : le temps réel web ne transporte TOUJOURS que des événements — l'aperçu live se contente d'invalider la requête fenêtre sur `ingestion.progress` / `session.status_changed` (repli : interrogation périodique si le WS de séance est absent). Les échantillons restent décimés via REST ; le stream brut temps réel demeure dans le module PC.
8. **Graphiques** : Recharts pour les statistiques (cartes, tendances, barres), uPlot pour les signaux (canvas, plusieurs canaux, zoom fluide).
9. **Design** : tokens CSS uniquement, clair/sombre, style Apple épuré (voir F03) ; une seule couleur d'accent ; polices auto-hébergées.
10. **i18n** : aucun texte en dur ; **en devient la langue source et par défaut**, contenu partagé web + mobile dans `i18n/` à la racine du repo (voir F25 — migration en cours).
11. **Réserves de libellé** : fatigue = indicateur indirect, pas d'interprétation médicale, pas de promesse non justifiée (vitrine comprise).
12. **Tests** : Vitest + MSW pour l'unité, Playwright contre le vrai backend pour les parcours ; captures d'écran examinées à chaque page.

## Points à vérifier côté backend (à signaler, pas à corriger depuis le frontend)

- **Recherche d'un coach / invitation par e-mail** : comment un sportif désigne-t-il un coach pour lui accorder l'accès (feature 03) ? Si aucun endpoint de recherche ou d'invitation n'existe, signaler.
- **`verification_uri` du flux « device code »** (feature 02) : doit pointer vers la page `/activate` du frontend (F06).
- **Jetons d'authentification** : le backend les renvoie dans le corps JSON ; un cookie `httpOnly` pour le refresh serait plus sûr (à envisager en feature 14).
- **Tarifs publics** : `GET /api/v1/plans/` doit être accessible sans authentification pour la vitrine (feature 13).
- **Agrégats du tableau de bord (résolu)** : `GET /api/v1/athletes/{id}/summary/` fournit les agrégations côté serveur ; le frontend ne recalcule plus rien (F13).
- **Suivi des objectifs (résolu)** : le suivi pondéral existe (backend 15, F22). Un modèle d'objectifs plus large (performances, volumes) reste à décider avant de l'ajouter à l'interface.
- **WebSocket** : méthode d'authentification par JWT (paramètre d'URL ou sous-protocole) à documenter dans la feature 10.
- **Séance créée sur le web** : le module PC (P08) crée ses propres séances ; une séance « planifiée » sur le web ne pourrait pas être reprise par lui. Hors périmètre pour l'instant.

## À fournir par toi

- **Nom du produit et logo** (placeholders `VITE_APP_NAME` en attendant), couleur d'accent éventuelle.
- **Textes de la vitrine** (des textes provisoires marqués `TODO(copy)` seront posés), visuels ou vidéos réels du capteur.
- **Pages légales** (mentions, confidentialité, CGU) : des modèles provisoires seront créés ; à faire valider par un professionnel.
- **Lien de téléchargement du module PC** une fois packagé (P14).

## Format de chaque fichier

Objectif · Périmètre · Hors périmètre · Écrans/Composants · Tâches (cases à cocher) · Tests · Critères d'acceptation.

## Prompt type pour opencode

```text
Lis frontend/AGENTS.md, puis frontend/docs/00-index.md (section
Décisions d'architecture), puis frontend/docs/Fxx-xxx.md. Implémente
uniquement cette feature, dans l'ordre des tâches, en testant contre le vrai
backend (make dev-bg) et en vérifiant visuellement chaque page. Coche les
tâches terminées. Termine quand `make check` passe (depuis frontend/) et
donne un court compte rendu (décisions, écarts, points ouverts, « à corriger
côté backend »).
```
