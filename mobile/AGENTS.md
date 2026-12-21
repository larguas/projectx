# AGENTS.md — Conventions application mobile (mobile)

À lire au début de CHAQUE session sur `mobile/`. Les règles de `backend/AGENTS.md`
et du module PC **ne s'appliquent pas** ici. Ce fichier mirror les conventions
du frontend (`frontend/AGENTS.md`) adaptées au portage Expo/React Native.

> **Station Mac** (builds iOS, dev client, BLE) : lire d'abord
> [`docs/opencode-mac.md`](docs/opencode-mac.md) — briefing d'intégration
> (setup, répartition des rôles avec le serveur Linux, scénarios de test BLE,
> état du projet).

## Règles de travail

- **Ne pas modifier `backend/` ni `shared/`.** Si le backend manque d'un
  endpoint ou se comporte autrement que prévu, le signaler dans le compte
  rendu, sans contourner en silence.
- Le backend existant est la **seule source** : aucun nouvel endpoint, aucun
  nouveau champ — le mobile consomme `backend/openapi.yaml` tel quel.
- Tests écrits en même temps que le code. Une feature n'est terminée que si
  `make check` passe (typecheck + lint + jest).
- Communication avec l'utilisateur **en français** ; commentaires de code en
  français ; identifiants de code en anglais.
- Commits petits, Conventional Commits (`feat(mobile): ...`).

## Stack

Expo SDK 58, React Native 0.88, React 19, TypeScript strict (~5.9), Expo
Router (`src/app`), TanStack Query, Zustand, react-native-ble-plx,
openapi-fetch (schéma généré), i18next (en source + fr/es/ar, F25), expo-secure-store,
SQLite (outbox), react-native-svg, jest-expo. Gestionnaire : **npm**.

Écarts assumés par rapport au frontend web :

- **BLE direct** : le mobile se connecte au capteur (MyoWare 2.0) sans relais
  PC — c'est la différence majeure avec le frontend.
- **Visualiseur de signaux simplifié** : enveloppes min/max par canal en
  SVG (`src/features/signals/`), pas de minimap, pas d'export PNG, pas de
  superposition/normalisation d'axes.
- **Assistant IA (coach)** : chatbot plein écran natif (bulles, composeur
  fixe en bas, conversations en feuille) — voir `src/app/settings/coach-ai.tsx`.
- Jest + jest-expo au lieu de Vitest.

## Structure

```text
mobile/
├── AGENTS.md  README.md  Makefile  package.json  app.json
├── docs/                      # architecture, pipeline BLE, API
└── src/
    ├── api/                   # schema.d.ts (généré), client.ts, queryKeys.ts
    ├── auth/                  # sessionStore, refresh (single-flight), tokenStorage
    ├── ble/                   # BleSensorService, profils capteurs, sampleParser
    ├── ingestion/             # blockBuilder, sequenceCounter, outbox (SQLite),
    │                          #   uploader, orchestrator, useAcquisition
    ├── features/              # un dossier par domaine (analytics, insights,
    │                          #   signals, sessions, reports, privacy, …)
    ├── components/ui/         # kit UI maison (Button, Card, Badge, …)
    ├── theme/                 # tokens.ts (portés 1:1 de frontend/src/styles/tokens.css)
    ├── i18n/locales/{fr,en}/  # sections par domaine (analytics, insights, …)
    ├── hooks/                 # useMyAthlete, …
    ├── lib/                   # apiErrors, …
    ├── test/                  # setup Jest (mocks modules natifs)
    └── app/                   # routes Expo Router
```

## Règles de code

- **Client d'API généré uniquement** (`openapi-typescript` + `openapi-fetch`
  depuis `backend/openapi.yaml` → `src/api/schema.d.ts`). Pas de `fetch`
  écrit à la main, pas de types d'API écrits à la main — sauf interfaces
  locales **étroites + guards runtime** pour les champs `unknown` du schéma
  (ex. `Insight.data`, `AssistantQueryResponse.answer`) : seule exception
  autorisée, documentée dans le module concerné.
  Regénération : `make api-client` (depuis la racine `mobile/`, voir Makefile).
- **État serveur = TanStack Query** (clés centralisées dans
  `src/api/queryKeys.ts`). **Zustand** seulement pour l'état client global
  (session d'auth, athlète actif, préférences) ; pas de copie de données
  serveur dans Zustand.
- Écrans fins (`src/app/`) : la logique vit dans `features/<nom>/`
  (composants, hooks, services), organisés par fonctionnalité.
- TypeScript : pas de `any`, pas de `@ts-ignore` sans justification
  commentée. `noUncheckedIndexedAccess: true` → garder les indexage de
  tableaux gardés.
- **Tokens uniquement** : couleurs/typographie/espacements via
  `src/theme/tokens.ts` et `useTheme()` — jamais de valeur en dur. Notes :
  `colors.voltMuted` n'existe pas (utiliser `colors.muted`) ; les clés typo
  sont display/title/heading/subheading/body/callout/footnote/caption ;
  `chartPalette` s'importe depuis `tokens.ts` (non exposé par `useTheme()`).
- **i18n partout** : aucun texte en dur dans les écrans. en = source (F25),
  les autres langues complètes. Pluriels via `_one`/`_other` ; éviter `count` comme variable
  d'interpolation (utiliser `n`).
- **Aucune logique métier dupliquée** : niveau de comparabilité, `caveats`,
  disponibilité d'une calibration, scopes d'accès viennent du backend. Le
  mobile les affiche, ne les recalcule pas. Les droits côté interface sont du
  confort : le backend reste l'autorité (gérer proprement les `403`/`409`).
- **Signaux** : ne jamais stocker d'échantillons bruts au-delà de l'outbox
  SQLite non acquittée (supprimée à l'acquittement serveur) ; les écrans
  n'affichent que les séries décimées fournies par le backend.

## Règles de contenu scientifique (non négociables)

Miroir exact des règles du frontend :

1. Comparabilité / réserves de lecture / calibration disponible : **viennent
   du backend uniquement**, jamais recalculées ni déduites côté client.
2. **Aucune différence numérique affichée** quand le backend renvoie un
   niveau `different` ou `unknown`, ou `comparable: false` — présenter les
   réserves, aucune conclusion chiffrée.
3. **Fatigue = indicateur indirect** (dérive de la fréquence médiane) —
   jamais présentée comme une mesure de fatigue.
4. **Aucune interprétation médicale** : ni diagnostic, ni conseil
   thérapeutique ; l'assistant structuré refuse les questions médicales
   (refus testé avant classification, `refusal.code = "medical"`).
5. Les données brutes (signaux, échantillons) ne sont jamais transmises à
   des tiers ni affichées avec une interprétation ajoutée.

## Spécificités React Native (pièges connus)

- RN 0.88 : `TextInput` n'a **pas** de prop `disabled` → utiliser `editable`.
- `TextField` du kit UI : props `label`/`error`/`secure`, pas de `maxLength`,
  pas de `disabled`.
- BLE : toujours déconnecter/annuler les souscriptions dans les effects ;
  le scan et les notifications vivent dans `src/ble/BleSensorService.ts`.
- Fichiers (rapports, export privacy) : `expo-file-system`
  `File.createDownloadTask` avec en-tête Bearer → `expo-sharing`.
- Paramètres de requête non déclarés au schéma (ex. `athlete_id` sur
  `/reports/`) : passer par des objets query non littéraux (workaround
  documenté, même approche que le frontend).

## Vérification

- `make check` (typecheck + lint + jest) doit passer avant de conclure.
- Le Bluetooth ne se teste pas en simulateur : appareil réel requis pour
  l'acquisition ; la logique pure (parseur, builder, séquence) est testée
  par jest sans device.
- Vérification visuelle sur appareil/simulateur pour chaque écran modifié
  (thèmes clair et sombre).