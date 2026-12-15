# Briefing — session opencode « station Mac » (mobile)

> Document d'intégration pour toute session opencode lancée sur le Mac pour
> développer `mobile/`. À lire **avant toute modification**, puis
> [`mobile/AGENTS.md`](../AGENTS.md) (conventions, règles scientifices,
> pièges React Native — non répétés ici).
>
> Créé le 15/12/2026. État vérifié à cette date : `main` = `origin/main`.

## 1. Le projet en une minute

`projectx` est une plateforme EMG/fitness en monorepo :

| Répertoire | Rôle | Développé depuis |
|---|---|---|
| `backend/` | API Django (Postgres, Redis, Daphne) | **serveur Linux** |
| `frontend/` | app web React/Vite | **serveur Linux** |
| `mobile/` | app Expo/React Native (cet écran, celui-ci) | **Mac (station iOS)** |
| `hardware/` | firmware MyoX (Zephyr 4.5.0, nRF52840) + PCB KiCad | **serveur Linux** |
| `shared/` | contrats partagés (dont `protocol/PROTOCOL.md`) | les deux (avec précaution) |

État du mobile au 15/12/2026 : refonte design terminée (navigation 5 onglets
Accueil / Exercices / Capturer / Progrès / Profil, dashboard riche avec body
map + graphs maison, mannequin de mensurations, catalogue d'exercices avec
démos vidéo openGym). Fixes récents : serving `/media/` avec Range HTTP côté
backend (débloque la lecture vidéo iOS) + repli photo→placeholder côté
`ExerciseMedia`. Vérifications à la remise : jest 122 tests, tsc, eslint verts.

**À venir** : l'utilisateur veut revoir « pas mal de chose » au design, **au
fur et à mesure** — attentes incrémentales, une à la fois. Respecter le design
system existant (tokens portés 1:1 du frontend, kit UI maison dans
`src/components/ui/`).

## 2. Répartition des rôles — IMPORTANT

- **Mac = `mobile/` uniquement** : app Expo, builds iOS, dev client, BLE,
  simulateur.
- **Serveur Linux (`192.168.1.44`) = tout le reste** : `backend/`,
  `frontend/`, `hardware/`, services tournants, base de données. La session
  opencode du serveur a le contexte complet (historique, décisions, firmware).
- **Discipline git** :
  1. `git pull` **avant** de commencer chaque session ;
  2. commit + push **immédiatement** après chaque unité de travail
     (Conventional Commits, `feat(mobile): ...`) ;
  3. **jamais** modifier `backend/`, `frontend/`, `hardware/` depuis le Mac —
     si le backend manque quelque chose, le noter pour l'utilisateur (la session
     serveur s'en chargera) ;
  4. jamais le même fichier modifié des deux machines en même temps.
- Les deux sessions n'ont **pas** le contexte conversationnel l'une de
  l'autre : ce document + `AGENTS.md` + `git log` sont la passerelle.

## 3. Services du serveur (dont le mobile dépend)

- **API Django (daphne)** : `http://192.168.1.44:8000` — health :
  `GET /api/v1/health/`. DEBUG=True, médias servies avec support Range.
- **Postgres + Redis** : tournent sur le serveur, jamais depuis le Mac.
- **Compte démo** : `camille.dubois@example.com` / `larguas`.
- **Médias (démos d'exercices)** : `http://192.168.1.44:8000/media/...`
  (5 632 clips openGym, Range HTTP supporté depuis le fix du 15/12).
- **Si l'IP du serveur change** (DHCP) : mettre à jour `mobile/.env` +
  relancer Metro.

## 4. Setup Mac (une fois pour toutes)

1. **opencode** : même auth que le serveur — recopier
   `~/.config/opencode/opencode.json` depuis le serveur, ou `opencode auth login`.
2. **Node 22+** : `brew install node@22` (référence serveur : v22.24.0).
3. **Xcode** (dernière version App Store) + Command Line Tools
   (`xcode-select --install`) + CocoaPods (`brew install cocoapods`).
4. `cd projectx/mobile && npm install` (gestionnaire : **npm**, pas yarn/pnpm).
5. ⚠️ **`mobile/.env` est gitignoré** — le clone ne l'a pas :
   ```bash
   cp .env.example .env
   ```
   puis éditer :
   - `EXPO_PUBLIC_API_BASE_URL=http://192.168.1.44:8000`
     (**IP LAN du serveur** — `127.0.0.1` du `.env.example` ne marche qu'en
     simulateur iOS ; un appareil physique a besoin de l'IP LAN) ;
   - `EXPO_PUBLIC_APP_NAME=EMG`.
6. **Mac + iPhone sur le même Wi-Fi** que le serveur (l'app appellera
   `192.168.1.44:8000` et Metro sur le Mac).

### Expo Go (sans dev client) — vérification des écrans non-BLE

Pour tester les écrans **sans Bluetooth** (suivi, séances, coach…) sur un
iPhone sans build natif :

1. `cd mobile && npx expo start` (Metro sur le Mac, `:8081`) ;
2. scanner le QR avec l'app **Expo Go** de l'iPhone (même Wi-Fi) — ou ouvrir
   directement `exp://<IP-du-Mac>:8081` ;
3. l'app appelle l'API du serveur LAN (`EXPO_PUBLIC_API_BASE_URL`) : le
   serveur doit tourner (`http://192.168.1.44:8000/api/v1/health/`).

⚠️ **Un seul Metro à la fois** : arrêter celui du serveur Linux avant de
lancer celui du Mac (même port `:8081`), sinon l'iPhone peut charger un
bundle périmé. Le BLE reste indisponible sous Expo Go (voir §5).

## 5. Build iOS de développement (prérequis BLE)

**Expo Go ne peut PAS faire de BLE** : `react-native-ble-plx` est un module
natif tiers absent d'Expo Go. Il faut un **dev client** (déjà configuré :
`expo-dev-client` + plugin `react-native-ble-plx` dans `app.json`).

- **Premier build** : `npx expo run:ios --device` (iPhone en USB).
  - iOS 16+ : activer **Mode développeur** (Réglages → Confidentialité →
    Sécurité), puis « faire confiance » au certificat (Réglages → Général →
    Gestion des profils).
  - Apple ID **gratuit** : suffisant, certificat valable **7 jours** (relancer
    `expo run:ios` pour renouveler). Compte Apple Developer payant : 1 an.
- **Itération JS quotidienne** : `npx expo start --dev-client` depuis le Mac
  (Metro sur le Mac `:8081` ; l'iPhone s'y connecte en LAN,
  `exp://<IP-du-Mac>:8081`).
- ⚠️ **Un seul Metro à la fois** : si le Metro du Mac tourne, celui du serveur
  (`:8081`) doit être arrêté (le demander à la session serveur ou à
  l'utilisateur) — sinon l'iPhone peut se connecter au mauvais code.
- **Rebuild nécessaire seulement** si la config native change (plugins
  `app.json`, dépendances natives) — pas pour des changements JS.
- Le HTTP vers `192.168.1.44:8000` est autorisé dans les builds de dev
  (template prebuild Expo : `NSAllowsArbitraryLoads`) — aucune modif ATS
  nécessaire.

## 6. Test BLE — trois scénarios

Le profil déjà implémenté et validé sur matériel (cf. `src/ble/profiles.ts`,
valeurs vérifiées sur MyoWare réel le 04/12/2026) :

- **MyoWare 2.0 Wireless Shield** (SparkFun DEV-23387) :
  - préfixe de nom diffusé : `MyoWare` (ex. « MyoWareSensor1 ») ;
  - service GATT : `ec3af789-2154-49f4-a9fc-bc6c88e9e930` ;
  - caractéristique notify : `f3a56edf-8f1e-4533-93bf-5601b2e91308` ;
  - payload : **un float ASCII par notification** (ex. `12.34`), ~331 Hz,
    unité mV, canal `ch_01`.

| Scénario | Prérequis | Couverture |
|---|---|---|
| **a. Carte MyoWare physique** | la carte SparkFun | pipeline complet : scan → connexion → flux live → outbox SQLite → upload backend |
| **b. Simulation sans capteur** | 2e téléphone (idéalement Android) + **nRF Connect for Mobile** en mode périphérique : nom « MyoWareSensor1 », service + caractéristique notify aux UUID ci-dessus, envoi manuel de valeurs « 12.34 » | scan / connexion / parse / affichage (pas le débit réel — notifications manuelles) |
| **c. Firmware MyoX sur nRF52840-DK** | DK Nordic | ⚠️ **non reconnu tel quel** : le firmware (`hardware/firmware/`, Zephyr 4.5.0) utilise ses **propres UUID GATT** (service `37129cba-…`, notifies EMG + IMU, protocole binaire `shared/protocol/PROTOCOL.md`). Il faut ajouter un profil `MYOX` dans `src/ble/profiles.ts` (archi « profile-driven » prévue pour) + adapter le parseur au format binaire. Contexte firmware côté serveur → coordonner avec la session serveur. |

Rappel : le BLE ne se teste **pas en simulateur** (appareil réel requis) ; la
logique pure (parseur, builder, séquence) est couverte par jest sans device
(voir `src/ble/*.test.ts`, `src/ingestion/`). Pipeline détaillé :
[`docs/ble-pipeline.md`](ble-pipeline.md).

## 7. Vérification avant chaque commit

```bash
cd mobile && make check   # typecheck (tsc --noEmit) + lint (eslint --max-warnings=0) + jest
```

- Visuel sur appareil/simulateur pour tout écran modifié, **thèmes clair et
  sombre**.
- i18n : fr + en pour toute nouvelle chaîne (jamais de texte en dur ;
  pluriels `_one`/`_other`, interpolation `n` jamais `count`).
- Si le schéma OpenAPI du backend change (côté serveur) : `git pull` puis
  `make api-client` (régénère `src/api/schema.d.ts`).

## 8. Pièges connus (détails dans `../AGENTS.md`)

- RN 0.88 : `TextInput` → prop `editable` (pas `disabled`) ; refs typées
  `TextInputInstance` / `ScrollViewInstance`.
- Tokens : `colors.voltMuted` **n'existe pas** (utiliser `colors.muted`) ;
  `withAlpha` depuis `@/lib/chart` ; `chartPalette` depuis `tokens.ts`.
- react-native-svg : pas de tap sur `<Path>` → overlay `Pressable`.
- BLE : toujours déconnecter / annuler les souscriptions dans les effects de
  cleanup ; le scan et les notifications vivent dans `src/ble/BleSensorService.ts`.
- Client API **généré uniquement** (openapi-fetch depuis `backend/openapi.yaml`) ;
  exception autorisée : interfaces locales étroites + guards runtime pour les
  champs `unknown` du schéma (documentée module par module).
- Règles scientifices non négociables (comparabilité/caveats backend
  uniquement, fatigue = indicateur indirect, aucune interprétation médicale) :
  voir `../AGENTS.md`.

## 9. En attente (état au 15/12/2026)

- [ ] Vérification **visuelle** du mannequin de mensurations sur iPhone
      (Homme/Femme, Face/Dos, taps sur les marqueurs).
- [ ] **Test BLE** (scénarios a/b/c ci-dessus) — le dev client doit d'abord
      être buildé.
- [ ] Améliorations design demandées par l'utilisateur, **au fur et à mesure**.
- [ ] Côté serveur (pas le Mac) : nettoyage `/tmp` (5,6 Go), arrêt du Metro
      serveur quand le Metro Mac prend le relais.

## 10. État de la station Mac après setup (15/12/2026)

Setup §4 fait : Node 26, CocoaPods 1.17, `npm install`, `.env` créé avec
l'IP LAN (`EXPO_PUBLIC_API_BASE_URL=http://192.168.1.44:8000`), Xcode
**27.3** actif (`xcode-select` basculé sur `/Applications/Xcode.app`),
runtime simulateur **iOS 27.3** installé (`xcodebuild -downloadPlatform
iOS`, ~9 Go). `make check` vert (125 tests jest).

- ⚠️ **Xcode 27 : `Simulator.app` n'existe plus.** L'interface simulateur
  vit dans **DeviceHub.app** : `open -a DeviceHub` (ou Xcode → Open
  Developer Tool → Device Hub). Les outils qui appellent `open -a
  Simulator` échouent.
- Simulateur de dev créé : **« iPhone 18 Pro »** (iOS 27.3), UDID
  `B88EC536-376B-43F8-882D-6E609F353824`. Premier build validé via
  `npx expo run:ios -d <udid>` — **aucune signature requise** en
  simulateur (compte Apple inutile pour cette voie).
- Le BLE reste impossible en simulateur : iPhone physique + compte Apple
  dans Xcode requis le jour du test d'acquisition.
- Compte de démo vérifié depuis le mobile : `user0@example.com` (données)
  et `camille.dubois@example.com` (22 séances).
