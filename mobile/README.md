# EMG Mobile

Application mobile iOS/Android (Expo) du projet EMG : portage complet du
frontend web avec, en plus, une **connexion directe aux capteurs Bluetooth**
(MyoWare 2.0) — le frontend web passe par le relais PC, le mobile acquire
directement depuis le capteur.

## Stack

- **Expo SDK 58** / React Native 0.88 / React 19 / TypeScript ~5.9
- **Expo Router** (`src/app`) — navigation par fichiers
- **TanStack Query** — données serveur (cache, invalidation)
- **Zustand** — état client (session auth, préférences)
- **react-native-ble-plx** — Bluetooth Low Energy
- **openapi-fetch** + schéma généré depuis `backend/openapi.yaml`
- **i18next** — français (défaut) + anglais
- **expo-secure-store** — refresh token chiffré
- **SQLite** (outbox) — file d'attente d'acquisition hors-ligne
- **react-native-svg** — visualisation des signaux décimés

## Démarrage

```bash
cd mobile
npm install
cp .env.example .env   # puis adapter EXPO_PUBLIC_API_BASE_URL (IP LAN en physique)
npx expo start         # ou : make start
```

Un appareil réel est requis pour le Bluetooth (les simulateurs n'exposent pas
le BLE). Build de développement : `npx expo run:ios` / `run:android` ou
`eas build --profile development`.

### Tester sans Mac (Expo Go)

Expo Go (l'app « Expo Go » de l'App Store) exécute le bundle JS servi par
Metro — mais n'embarque **pas** les modules natifs tiers : le BLE y est
indisponible. L'écran « Acquisition » affiche alors une carte explicative ;
toutes les autres fonctionnalités (auth, séances, analyses, insights, réglages,
privacy…) marchent contre le vrai backend.

1. iPhone et serveur sur le **même réseau Wi-Fi** ;
2. `.env` avec l'IP LAN du serveur : `EXPO_PUBLIC_API_BASE_URL=http://<ip>:8000`
   (le backend doit écouter sur `0.0.0.0` — voir `API_HOST` dans
   `frontend/scripts/development/dev-stack.sh`) ;
3. `npx expo start` puis scanner le QR affiché avec Expo Go
   (ou l'app Appareil photo de l'iPhone) ;
4. Le BLE complet exige un **build de développement** (section Démarrage
   ci-dessus) — seule voie pour connecter un capteur.

## Commandes

```bash
make check    # typecheck + lint + tests (porte qualité)
make test     # jest uniquement
make lint     # expo lint
make typecheck
```

## Architecture (résumé)

```
src/
  api/          client openapi-fetch typé + schéma généré + query keys
  auth/         session, refresh token single-flight, SecureStore
  ble/          service BLE + profils capteurs + parseur de samples
  ingestion/    blocs protocole v1.0, compteurs de séquence, outbox SQLite,
                uploader gzip, orchestrateur d'acquisition
  features/     logique par domaine (analytics, insights, signals, sessions,
                reports, privacy, teams, coachAi, …)
  components/   kit UI (Button, Card, Badge, SegmentedControl, …) + CaveatList
  theme/        tokens portés 1:1 du frontend (clair/sombre)
  i18n/         fr (défaut) + en, sections par domaine
  app/          routes Expo Router ((auth), (tabs), session, settings)
```

Détails complets : [docs/architecture.md](docs/architecture.md),
[docs/ble-pipeline.md](docs/ble-pipeline.md), [docs/api.md](docs/api.md).

## Règles de contenu scientifique

Elles sont rappelées dans [AGENTS.md](AGENTS.md) et doivent être respectées
par toute nouvelle vue :

- comparabilité, réserves et calibration disponible viennent **uniquement du
  backend** — jamais recalculées côté client ;
- aucune différence numérique affichée quand le backend renvoie
  `different`/`unknown` ou `comparable: false` ;
- la fatigue est un **indicateur indirect** (dérive de fréquence médiane) ;
- aucune interprétation médicale ;
- les signaux bruts ne sont jamais stockés côté client au-delà de l'outbox
  non acquittée.

## Identité

- Nom : **EMG** (placeholder), slug `emg-mobile`, scheme `emg`
- Bundle/package : `com.emg.mobile`
- Splash sombre `#07080C`