# AGENTS.md — Conventions frontend web (frontend)

À lire au début de CHAQUE session sur le frontend. Les règles Django de `backend/AGENTS.md` et celles du module PC **ne s'appliquent pas** ici.
Chaque feature a son fichier `frontend/docs/Fxx-*.md` : ne traiter que la feature demandée.

## Règles de travail

- Une session = une feature. Ne pas déborder sur les suivantes.
- Lire uniquement : ce fichier + `frontend/docs/00-index.md` (section « Décisions d'architecture ») + le fichier de la feature.
- **Ne pas modifier `backend/` ni `shared/`.** Si le backend manque d'un endpoint ou se comporte autrement que prévu, le signaler dans le compte rendu (section « À corriger côté backend »), sans contourner en silence.
- Tests écrits en même temps que le code. Une feature n'est terminée que si `make check` passe.
- À la fin : cocher les tâches dans le fichier de la feature, puis compte rendu court (décisions, écarts, points ouverts, « à corriger côté backend »).
- Commits petits, Conventional Commits (`feat(web): ...`).

## Tester avec le vrai backend (obligatoire)

- Dès la F02, toute feature se développe **contre le vrai backend** lancé en local (voir F02), pas contre des maquettes.
- Démarrer les serveurs **en arrière-plan** (`make dev-bg`), jamais en avant-plan bloquant : la session ne doit pas rester coincée. Logs dans `frontend/.dev/logs/`, arrêt avec `make dev-stop`.
- Vérifier chaque écran avec les vraies données de démonstration (`make demo-data`).
- Si une feature backend n'est pas encore disponible : utiliser des fixtures MSW **typées avec le schéma généré**, les marquer `// MOCK(backend-NN)` et les lister dans `docs/MOCKS.md`. Les retirer dès que le backend est prêt. Ne jamais présenter un mock comme une donnée réelle.
- **Vérification visuelle** : pour chaque page créée ou modifiée, prendre des captures Playwright (desktop 1440 px et mobile 390 px, thème clair et sombre) dans `.dev/screenshots/`, les regarder, et corriger ce qui est cassé, mal aligné ou illisible avant de conclure.

## Stack

React, TypeScript (strict), Vite, Tailwind CSS v4, shadcn/ui, React Router, TanStack Query, Zustand, React Hook Form + Zod, Recharts (graphiques de statistiques), uPlot (visualiseur de signaux, voir F12), i18next (en source + fr/es/ar, F25), Vitest + React Testing Library + MSW, Playwright (E2E et captures), ESLint + Prettier. Gestionnaire de paquets : **pnpm** uniquement.
Écarts assumés par rapport au spec : Vitest au lieu de Jest (même API, natif Vite) ; uPlot en plus de Recharts pour les signaux haute densité.

## Structure

```text
frontend/
├── AGENTS.md  docs/  Makefile  package.json  vite.config.ts  index.html
├── public/
├── e2e/                      # Playwright
└── src/
    ├── main.tsx  router.tsx
    ├── api/                  # client généré (schema.d.ts), intercepteurs, clés de requêtes
    ├── components/ui/        # shadcn/ui personnalisé (design system)
    ├── components/           # composants partagés (StatCard, CaveatList, …)
    ├── layouts/              # MarketingLayout, AuthLayout, AppLayout
    ├── pages/                # pages fines (marketing/, auth/, app/)
    ├── features/             # authentication, dashboard, athletes, coaches, teams, sharing,
    │                         # devices, exercises, workouts, setups, sessions, analytics,
    │                         # signals, comparison, insights, reports, imports,
    │                         # notifications, subscriptions, privacy
    ├── services/  hooks/  stores/  types/  utils/  lib/
    ├── i18n/                 # fr/, en/
    ├── styles/               # tokens.css (design tokens), globals
    └── test/                 # setup, handlers MSW
```

## Règles de code

- **Client d'API généré uniquement** (`openapi-typescript` + `openapi-fetch` depuis `backend/openapi.yaml`). Pas de `fetch` écrit à la main, pas de types d'API écrits à la main. Après un changement du schéma backend : `make api-client`.
- **État serveur = TanStack Query** (clés centralisées dans `src/api/queryKeys.ts`). **Zustand** seulement pour l'état client global (session d'auth, athlète actif, préférences d'interface) ; pas de copie des données serveur dans Zustand.
- Formulaires : React Hook Form + Zod ; les erreurs de champs renvoyées par le backend sont rattachées aux champs.
- Pages fines : la logique vit dans `features/<nom>/` (composants, hooks, services), organisés par fonctionnalité.
- TypeScript : pas de `any`, pas de `@ts-ignore` sans justification commentée.
- **Aucune logique métier dupliquée** : le niveau de comparabilité, les `caveats`, la disponibilité d'une calibration, les scopes d'accès viennent du backend. Le frontend les affiche, ne les recalcule pas. Les droits côté interface (boutons grisés) sont du confort : le backend reste l'autorité (gérer proprement les `403`).
- **Signaux** : ne jamais demander ni stocker d'échantillons bruts dans le navigateur ; uniquement les séries décimées fournies par le backend.
- Pas de secret dans le code : variables `VITE_*` publiques uniquement (`.env.example` versionné). Jamais de jeton, e-mail ou donnée de santé dans les logs ni dans `localStorage` au-delà du strict nécessaire (voir F05).
- Textes : toujours via i18n (aucune chaîne en dur dans les composants), en
  d'abord (langue source, F25).
- Accessibilité : navigation clavier, focus visible, contrastes AA, `prefers-reduced-motion` respecté, libellés ARIA. Responsive mobile d'abord.

## Règles de design (style Apple, épuré)

- Utiliser **uniquement les tokens** de `styles/tokens.css` (couleurs, rayons, espacements, ombres, durées). Aucune couleur ou taille « en dur » dans les composants.
- Beaucoup d'espace, typographie grande et sobre, une seule couleur d'accent, surfaces claires/sombres neutres, coins arrondis généreux, ombres très douces, flou translucide pour barres fixes, animations courtes et fluides.
- Thème clair et sombre (suit le système, commutable). Icônes `lucide-react` en trait fin. Polices auto-hébergées (jamais de CDN de polices : confidentialité).
- Ne pas copier la marque, les logos ni les images d'Apple : on s'inspire du style, pas de l'identité.
- Chaque écran a ses états : chargement (squelettes), vide (message + action), erreur (message + « Réessayer »).

## Règles de contenu scientifique (libellés)

- La fatigue est toujours présentée comme un **indicateur indirect**, jamais comme une mesure physiologique.
- Aucune interprétation médicale ni promesse de performance ; mentionner les limites quand les données sont insuffisantes.
- Toute comparaison (entre séances, côtés gauche/droite, périodes) affiche ses réserves via `<CaveatList>` ; si le backend indique `comparable: false`, **aucune différence chiffrée n'est présentée**.
- Une séance sans placement déclaré ou sans calibration applicable le montre clairement (badge + explication).
- Les valeurs en % MVC ne s'affichent que si le backend les fournit.

## Tests

- Vitest + RTL : composants, formulaires, pages, appels d'API (MSW), états de chargement/erreur, permissions.
- Playwright : parcours (inscription → connexion → séance → graphique) contre le vrai backend avec les données de démonstration ; captures d'écran.
- axe (accessibilité) sur les pages principales.

## Commandes (Makefile, dans `frontend/`)

| Commande | Rôle |
|---|---|
| `make install` | `pnpm install` |
| `make dev` | serveur Vite (avant-plan) |
| `make dev-bg` | backend + worker + Vite en arrière-plan (F02) |
| `make dev-stop` / `make dev-logs` | arrêt / suivi des logs |
| `make demo-data` | crée utilisateurs et séances de démonstration (F02) |
| `make api-client` | régénère le client depuis `backend/openapi.yaml` |
| `make api-client-check` | échoue si le client généré diffère du schéma |
| `make test` / `make test-cov` | Vitest |
| `make e2e` | Playwright (pile de dev lancée) |
| `make lint` / `make format` / `make typecheck` | ESLint, Prettier, `tsc --noEmit` |
| `make build` / `make preview` | build de production / aperçu |
| `make check` | lint + format --check + typecheck + api-client-check + test + build |