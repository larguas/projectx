# Client d'API

Le mobile consomme le backend Django existant via un client **généré** —
aucun `fetch` écrit à la main, aucun type d'API écrit à la main.

## Schéma généré

- Source : `backend/openapi.yaml` (ne jamais le modifier depuis `mobile/`).
- Cible : `src/api/schema.d.ts`, régénéré par `make api-client`
  (`openapi-typescript`).
- Vérification CI : `make api-client-check` échoue si le fichier committé
  est en retard sur le schéma.

## Client (`src/api/client.ts`)

Instance `openapi-fetch` typée sur le schéma, avec un middleware d'auth
(miroir du frontend) :

- `onRequest` : injecte `Authorization: Bearer <access>` après
  `ensureFreshAccessToken()` (rafraîchissement proactif si le jeton expire
  bientôt — voir `src/auth/jwt.ts`), sauf chemins publics ;
- `onResponse` : sur 401 (hors chemins publics), refresh **single-flight**
  puis relance de la requête une seule fois ; si le refresh échoue, la
  déconnexion propre a déjà été déclenchée.

### Chemins publics

Liste **exacte** (certains chemins sous `/auth/*` sont authentifiés — une
exclusion par préfixe les priverait du jeton) :

```
/api/v1/plans/
/api/v1/auth/login/
/api/v1/auth/register/
/api/v1/auth/refresh/
/api/v1/auth/password/forgot/
/api/v1/auth/password/reset/
/api/v1/auth/email/verify/
/api/v1/auth/email/resend/
/api/v1/auth/device/code/
/api/v1/auth/device/token/
```

### Erreurs

`ApiError` enveloppe le format d'erreur unique du backend
(`ErrorResponse.error` : `message`, `code` stable, `details`) :

- `status` : code HTTP (0 = échec réseau, `ApiError.network()`) ;
- `code` : code stable backend (`session_not_completed`, `no_run`,
  `subscription_required`, …) — les écrans s'appuient dessus, jamais sur le
  message ;
- `toApiError(status, body)` : conversion du corps d'erreur ;
- `unwrap(result)` : extrait la donnée ou lève — à utiliser dans les
  `queryFn` TanStack Query.

## Jetons (`src/auth/`)

- **Access token** : en mémoire uniquement (Zustand `sessionStore`), jamais
  persisté.
- **Refresh token** : `expo-secure-store` (trousseau chiffré).
- **Rotation single-flight** (`refresh.ts`) : plusieurs 401 simultanés
  déclenchent une seule requête `POST /api/v1/auth/refresh/` ; les autres
  attendent le même résultat.
- **Refresh proactif** : `ensureFreshAccessToken()` renvoie un jeton frais
  avant expiration (marge configurable, décodage payload JWT).
- **Logout** : blacklist best-effort du refresh côté serveur
  (`POST /api/v1/auth/logout/`), puis purge locale — toujours réussie côté
  client.

## Configuration (`src/lib/env.ts`, `.env`)

| Variable | Rôle |
|---|---|
| `EXPO_PUBLIC_API_BASE_URL` | origine de base (chemins du schéma inclus `/api/v1/…`) |
| `EXPO_PUBLIC_APP_NAME` | nom affiché (placeholder `EMG`) |

Conventions locales : iOS simulateur → `127.0.0.1` ; Android émulateur →
`10.0.2.2` ; appareil physique → IP LAN.

## Conventions d'appel

- Les clés de cache TanStack Query vivent dans `src/api/queryKeys.ts`
  (factory centralisée) — jamais de tableau de clés littéral éparpillé.
- Les modules `features/*/xxxApi.ts` suivent la même convention que le
  frontend : petite fonction `call()` typée + fonctions par endpoint.
- Champs `unknown` du schéma (`Insight.data`, `AssistantQueryResponse.answer`,
  `metadata`) : interfaces locales **étroites + guards runtime** dans le
  module concerné (seule exception autorisée aux types « écrits à la main »,
  formes documentées dans `backend/docs/12-ai-engine.md`).
- Paramètres non déclarés au schéma (ex. `athlete_id` sur `/reports/`) :
  objets query non littéraux (workaround documenté, même approche que le
  frontend). Corps `DELETE` attendus par le backend : passage par
  `api.DELETE` avec cast commenté.
- Téléchargements de fichiers (rapports, export privacy) :
  `expo-file-system` `File.createDownloadTask` avec en-tête Bearer →
  `expo-sharing` (partage natif).

## Codes d'erreur stables (rappel)

| Contexte | Codes |
|---|---|
| Insights | `session_not_completed` (409), `no_run` / inconnu (404) |
| Signaux | `session_not_completed` (409) |
| Annotations | `validation` (400), `forbidden` (403), `conflict` (409) |
| Rapports | `no_analysis` (400), `forbidden` (403) |
| Coach / assistant | `ai_not_configured`, `consent_required`, `busy`, `cap_reached`, `subscription_required` (404/403 = « pas coach », stable), … |
| Recherche utilisateurs | `q` ≥ 2 caractères sinon 400 (gardé côté client) |