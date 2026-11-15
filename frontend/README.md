# Frontend web

Application web React + TypeScript (Vite) de la plateforme EMG.

- Conventions et règles : [`AGENTS.md`](./AGENTS.md)
- Découpage en features F01 → F21 : [`docs/`](./docs/)

## Prérequis

- Node.js >= 20
- pnpm (version épinglée dans `package.json` via `packageManager`)

## Démarrage

```sh
make install
cp .env.example .env.local   # optionnel : les valeurs par défaut suffisent
make dev
```

L'application est servie sur http://localhost:5173.

## Commandes

`make help` liste toutes les cibles (dev, api-client, test, e2e, lint, format, typecheck, build, check…).
Le contrôle complet local et CI est `make check`.

## Environnement

Variables publiques `VITE_*` documentées dans [`.env.example`](./.env.example) ; accès typé via [`src/lib/env.ts`](./src/lib/env.ts).

## Client d'API

Généré depuis `../backend/openapi.yaml` (`openapi-typescript` + `openapi-fetch`) : après tout changement du schéma, relancer `make api-client`. Le fichier généré n'est ni modifié à la main ni formaté par Prettier.
