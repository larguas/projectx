# P18 — Premier lancement dans la fenêtre native

## Objectif
L'installation et la configuration du relay s'effectuent **dans la fenêtre native** au premier démarrage (jamais par terminal, jamais par navigateur), accessibles par un coach non technique. Remplace le « premier lancement » P14/P16 (`emg-agent setup` CLI + écran Settings de la UI navigateur) par un **wizard dans la fenêtre native**.

Le wizard est le **premier écran affiché** à la toute première ouverture de la coque Tauri (P17). Il n'y a aucun point d'entrée autre que la fenêtre.

## Pré-requis
- P17 (Tauri shell) terminée — fenêtre native, sidecar spawné, IPC.
- Daemon inchangé : `/v1/settings`, `/v1/auth/*`, `/v1/sensors/*`, `/v1/status` (tous exposés et fonctionnels).

## Décisions d'architecture (rappel)
1. **Premier lancement = écran à part** dans la SPA (`/setup`), jamais le Home. Détection côté shell : si la config n'est pas complète, la fenêtre ouvre `/setup?firstRun=1` ; sinon Home.
2. **Aucune logique métier dans la coque** : le wizard appelle les endpoints existants du daemon via l'API locale (même contrat que l'app runtime). Aucune commande CLI n'est invoquée.
3. **Navigateur autorisé uniquement pour l'app web** (flux device code = approbation dans l'app web). L'URL de verification est celle du frontend web (`web_base_url`), jamais localhost.
4. **Configuration persistée via le daemon** : `PUT /v1/settings` (même chemin que les réglages) — le côté shell ne modifie pas le TOML directement.
5. **Idempotent et ré-enterrable** : chaque étape peut être rejouée depuis les réglages (étape de re-configuration) ; un restart entre les étapes conserve la progression.
6. **Aucune donnée métier sans backend** : si le backend est absent/injoignable, l'étape suivante est bloquée avec un message clair (pas de configuration fantasme).

## Détection du premier lancement
Le shell détecte le premier lancement lorsque **une des conditions** est vraie :
- `config.toml` absent (aucune configuration) ;
- `api_base_url` manquant ou invalide (valeur par défaut `http://localhost:8000` non personnalisée) ;
- utilisateur non loggé (`GET /v1/auth/whoami` → `{logged_in: false}`).

La détection est faite **au démarrage**, avant l'affichage de la fenêtre principale :
1. shell lit `daemon.json` + appelle `GET /v1/status` (même sonde que le tray) ;
2. shell appelle `GET /v1/auth/whoami` — si `logged_in: false`, navigue vers `/setup?firstRun=1` ;
3. la page `/setup` affiche le wizard ; à la fin, elle navigue vers `/` (Home).

Le marqueur « premier lancement terminé » n'est **pas** une écriture directe : c'est l'état du daemon qui décide (compte configuré + loggé → pas de premier lancement). Un utilisateur déjà configuré n'affiche jamais le wizard.

## Écrans du wizard (dans la fenêtre native, dans l'ordre)

### Étape 0 — Bienvenue (ordre fixé)
- Image hero / icône + titre (« Bienvenue dans EMG Agent »).
- Explication des autorisations demandées, une par une, avec lien/aide :
  - **Bluetooth** (macOS) : lecture du capteur (NSBluetoothAlwaysUsageDescription) — l'invite apparaît au premier scan ;
  - **Notifications** (macOS/Windows) : capteur perdu, envoi bloqué, séance terminée — l'invite apparaît au premier envoi ;
  - **Trousseau / Keychain** (macOS) : stockage des jetons de connexion — l'invite apparaît au premier login.
- « Continuer » → étape 1. Bouton « Passer » (pour dev/CI) : avance à l'étape suivante sans rien configurer.

### Étape 1 — Serveur backend
- Champ : **URL du backend** (obligatoire) — pré-remplie avec l'URL courante (vide au premier lancement) ;
- Champ : **URL web** (optionnel — pour les liens partagés et le flux device code) ;
- **« Tester la connexion »** : `GET <api_base_url>/protocol/` (avec `--no-check` équivalent — pas de blocage si injoignable, message d'avertissement + confirmation obligatoire) ;
- Bouton « Valider » → `PUT /v1/settings` (api_base_url, web_base_url) + confirmation visuelle → Étape 2.
- Bouton « Passer » : avance sans configurer (pour dev).

### Étape 2 — Connexion (compte)
- État initial : « Vous devez vous connecter pour utiliser l'agent » ;
- Bouton « Se connecter » → `POST /v1/auth/login` (démarre le flux device code) → la page affiche le **code à saisir** (ex. `ABCD-1234`) et le **lien d'approbation** (`verification_uri` → ouvrir l'app web dans le navigateur — jamais localhost) ;
- Polling `GET /v1/auth/login` (toutes les ~2 s) jusqu'à `phase: completed` (succès → étape 3) ou `phase: failed`/`cancelled` (erreur exploitable, bouton « Retenter ») ;
- Bouton « Annuler » → `POST /v1/auth/login/cancel` → retour à « Se connecter ».

### Étape 3 — Capteur
- Bouton « Scanner les capteurs » → `POST /v1/sensors/scan` → liste des capteurs (identifiant, nom, transport) ;
- Sélection du capteur (radio) ;
- Bouton « Connecter » → `POST /v1/sensors/{id}/connect` (téléphone + infos affichées) — optionnel : l'utilisateur peut « Passer » (capteur choisi plus tard dans Capteurs) ;
- État visible (connecté/découvert/erreur) + bouton « Continuer ».

### Étape 4 — Terminé
- Récapitulatif (backend, compte, capteur) — toutes les données affichées viennent du daemon, aucune invention ;
- Bouton « Ouvrir l'agent » → fin du wizard → Home.

## États et erreurs (tous les écrans)
- **Backend injoignable** sur une étape optionnelle (capteur) : bannière explicite, pas de blocage.
- **Backend injoignable** sur le « Tester la connexion » (étape 1) : avertissement + confirmation obligatoire (`PUT /v1/settings` malgré tout — comme `emg-agent setup`) ;
- **Capteur inaccessible** : liste vide (avec « Nouveau scan ») + message clair ;
- **Trousseau indisponible** : message clair + lien de documentation (n'empêche pas le wizard d'avancer) ;
- **Erreur de réseau** pendant le polling du login : message + bouton « Reprendre » ;
- **Lockout partagé** : si `GET /v1/auth/whoami` répond `logged_in: false` en re-entrant, le wizard re-affiche uniquement les étapes manquantes (pas de redémarrage du wizard).

## Hors périmètre
- Connexion dans un navigateur : non ;
- Configuration en CLI : non (le CLI reste pour le dev headless, jamais pour l'utilisateur) ;
- Transfert de données bureau → web : non ;
- Configurer les réglages avancés (block_duration, spool_max) : reste dans les réglages (SettingsScreen) — le wizard ne touche que l'indispensable (backend + compte + capteur) ;
- Autostart (LaunchAgent/HKCU) : reste dans les réglages ;

## IPC et API (inchangés)
Les appels wizard ↔ daemon passent par l'API locale existante :
- `GET /v1/auth/whoami`, `POST /v1/auth/login`, `GET /v1/auth/login`, `POST /v1/auth/login/cancel` ;
- `GET /v1/settings`, `PUT /v1/settings` (via `lib/api.ts` ; base_url + token injectés par IPC P17) ;
- `POST /v1/sensors/scan`, `POST /v1/sensors/{id}/connect` ;
- `GET /v1/status` (état pour bannière).

Le shell ne fait **aucun** accès disque au fichier `config.toml` ; le daemon `PUT /v1/settings` reste l'unique écriture.

## Tâches
- [x] `/setup` route dans la SPA (`App.tsx`) ; wizard hors du layout principal (pas de barre système latérale — plein écran, en-tête minimal).
- [x] Détection du premier lancement — **côté frontend** (`FirstRunGuard` dans `App.tsx`) : `whoami` + `settings` (parallel) → `/setup?firstRun=1` si nécessaire, fail-open. *Écart assumé vs le spec : la détection n'est pas faite dans la coque (le shell ne lit pas le TOML) ; c'est l'état du daemon qui décide (jamais une écriture de config côté coque).*
- [x] Composants du wizard : `SetupWelcome`, `SetupBackend`, `SetupLogin`, `SetupSensor`, `SetupDone` (mêmes patterns que les écrans existants).
- [x] Polling du flux device code : interval ~2 s, cap 3 min (90 tentatives) avec message clair si timeout.
- [x] Bouton « Continuer » / « Passer » par étape ; possibililité de re-entrer depuis les réglages (card « Reprendre la configuration initiale » dans Settings → `/setup`).
- [~] Tests : logique pure du wizard (`setup-logic.ts` — 12 cas : étapes, `isFirstRun` backend/non-loggé/déjà configuré, progression localStorage, re-entrée). **Non couvert** : tests composants par étape (happy path + erreurs), ré-entrée depuis les réglages, bornes de polling et idempotence des PUT (polling encapsulé dans le composant `SetupLogin`).
- [x] i18n FR/EN des écrans du wizard (miroir des écrans Settings existants, parité i18n testée).

## Tests
- Vitest (SPA) : chaque étape (champs, validation, appels API via MSW, boutons, erreurs) ;
- E2E Tauri (tauri-driver, macOS) : parcours complet premier lancement → Home (backend réel ou faux backend) ;
- Aucune régression des tests unitaires python (aucun touch du daemon) ;
- Aucun fichier de config/secrets ne doit être écrit par la SPA — la SPA n'écrit jamais directement le TOML.

## Critères d'acceptation
- [~] Un coach installé l'app, ouvre la fenêtre, et voit le wizard — aucun terminal ni navigateur visible. *Non joué en GUI (headless).*
- [~] Le wizard configure (backend + login + capteur) dans la fenêtre native, sans taper d'URL au clavier d'un terminal. *Non joué en GUI.*
- [x] Au premier lancement réussi, la fenêtre passe au Home (`/connection`, puis `/`) ; les étapes terminées ne se re-déclenchent pas : le marqueur c'est l'état du daemon (compte configuré + loggé), pas un fichier. *Ré-entrée depuis les réglages : le wizard re-démarre à l'étape welcome ou à la progression enregistrée — vérifiée par les tests de progression.*
- [x] Le wizard est **ré-enterrable** depuis Settings (card « Reprendre la configuration initiale » → `/setup`).
- [x] Aucune étape n'écrit le TOML directement ; `PUT /v1/settings` reste l'unique écriture.
- [x] Le wizard n'invite jamais à ouvrir une page localhost dans le navigateur (`verification_uri` du daemon + `open_external` plugin-opener ; jamais d'URL loopback).

## Points ouverts
- Choix de l'étape « Capteur » — non obligatoire au premier lancement (skippable) — confirmé ;
- Notifications/Bluetooth : les invites système du macOS apparaissent aux premiers usages (scan, envoi) ; pas de requête explicite dans le wizard (l'invite est laissée au système).
