# Architecture mobile

Vue d'ensemble du portage Expo/React Native du frontend EMG.

## Principes

1. **Le backend existant est la seule source** : aucun endpoint ni champ
   ajouté. Le contrat vient de `backend/openapi.yaml`, compilé en
   `src/api/schema.d.ts` (`make api-client`).
2. **Aucune logique métier dupliquée** : comparabilité, caveats, calibration,
   scopes viennent du backend. Le mobile affiche, il ne recalcule pas.
3. **Différence majeure avec le frontend** : acquisition BLE **directe**
   depuis le capteur (MyoWare 2.0), sans relais PC. Voir
   [ble-pipeline.md](ble-pipeline.md).

## Couches

```
┌────────────────────────────────────────────────────────┐
│ src/app/          routes Expo Router (écrans fins)      │
├────────────────────────────────────────────────────────┤
│ src/features/     logique par domaine (UI + hooks + API)│
│ src/components/   kit UI partagé (ui/ + CaveatList)     │
├────────────────────────────────────────────────────────┤
│ src/api/          client openapi-fetch typé             │
│ src/auth/         session, refresh single-flight        │
│ src/ble/          service BLE, profils, parseur         │
│ src/ingestion/    blocs, outbox SQLite, uploader        │
├────────────────────────────────────────────────────────┤
│ src/theme/ i18n/  tokens portés 1:1, fr + en            │
└────────────────────────────────────────────────────────┘
```

### `src/api/`

- `schema.d.ts` — **généré**, ne jamais éditer à la main.
- `client.ts` — instance `openapi-fetch` ; middleware d'auth :
  `onRequest` injecte le Bearer (mémoire), `onResponse` gère le 401 par un
  **refresh single-flight** puis rejoue la requête une fois.
  `ApiError` / `toApiError` normalisent statut + code stable backend.
- `queryKeys.ts` — factory centralisée des clés TanStack Query.

### `src/auth/`

- `sessionStore.ts` (Zustand) — access token **en mémoire uniquement**.
- `tokenStorage.ts` — refresh token dans `expo-secure-store`.
- `refresh.ts` — rotation single-flight (plusieurs 401 simultanés → une
  seule requête de refresh), `ensureFreshAccessToken()` proactif via
  `jwt.ts` (expiration < marge).
- `restoreSession.ts` — reconnexion au démarrage depuis le SecureStore.

### `src/features/`

Un dossier par domaine, miroir des features du frontend :

| Dossier | Contenu |
|---|---|
| `analytics/` | indicateurs d'analyse (F11), runs, reprocess |
| `insights/` | insights structurés + assistant (F15) |
| `signals/` | visualiseur simplifié (enveloppes min/max SVG, F12) |
| `sessions/` | annotations, résumé, formatage |
| `comparison/` | comparaisons (comparabilité backend uniquement) |
| `reports/` | génération + téléchargement/partage (F17) |
| `privacy/`, `sharing/`, `teams/`, `billing/`, `imports/` | réglages vie privée, partage, équipes, abonnement, imports |
| `coaches/`, `coachAi/` | espace coach (F16) + assistant IA coach (F23) |
| `exercises/` | catalogue muscles/groupes (lecture seule) |

### `src/components/`

- `ui/` — kit maison : `Button` (props `icon`, `loading`), `Card` (+ `flush`),
  `Badge` (`label`/`tone`), `TextField` (pas de `maxLength`/`disabled` — RN),
  `SegmentedControl`, `EmptyState`, `LoadingState`, `ErrorState`,
  `Screen`/`ScreenHeader`.
- `CaveatList.tsx` — liste de réserves backend (partagée insights/comparaisons).

### `src/theme/`

`tokens.ts` porté 1:1 de `frontend/src/styles/tokens.css` : couleurs
(clair/sombre), typographie, espacements, rayons, ombres, `chartPalette`.
`ThemeProvider` expose `colors`, `scheme`, `preference`, `setPreference`.

### `src/i18n/`

`createInstance()` i18next, **fr par défaut** + en complet. Détection de la
locale appareil puis persistance. Sections par domaine
(`analytics`, `insights`, `sessions`, `signals`, …) extraites verbatim du
frontend. Pluriels `_one`/`_other` ; `n` plutôt que `count` en interpolation.

## Routing (Expo Router)

```
src/app/
  (auth)/        login, register, verify-email, forgot/reset-password
  (tabs)/        index (dashboard), sessions, live, progress, profile
  session/[id]   détail séance (onglets Résumé/Analyse/Insights/Signaux/Annotations)
  settings/      hub + account/ + privacy/ + écrans domaines
```

- Groupes protégés via `<Redirect>` dans les layouts + `RequireAuth` partagé.
- Le hub `settings/index.tsx` regroupe les features par domaine ; chaque
  entrée du hub a son écran.

## État

- **Données serveur** : TanStack Query exclusivement (clés `queryKeys.ts`).
- **État client** : Zustand (auth, athlète actif, préférences). Jamais de
  copie de données serveur dans Zustand.
- **Conversation assistant IA** : en mémoire de page uniquement (aucun
  stockage).

## Tests

- Jest + jest-expo ; mocks des modules natifs dans `src/test/setup.ts`.
- Logique pure testée sans device : `sampleParser`, `blockBuilder`,
  `sequenceCounter`, `jwt` (voir `*.test.ts` colocalisés).
- Porte qualité : `make check` (typecheck + lint + jest).