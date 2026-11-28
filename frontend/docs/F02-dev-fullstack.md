# F02 — Développer et tester avec le vrai backend

## Objectif
Pouvoir démarrer, en une commande, le backend (Postgres, Redis, API, worker Celery) et le frontend, avec des données de démonstration réalistes, y compris quand le code est sur un serveur distant et le navigateur sur ton ordinateur.

## Pré-requis
Backend feature 01 (Docker Compose, Makefile). Pour des séances de démonstration complètes : features 07 (simulateur), 08 et 09 (analyses). Sinon le script le signale et crée ce qui est possible.

## Périmètre
Démarrage orchestré, proxy de dev, accès distant, données de démonstration, page d'état de dev.

## Hors périmètre
Modification du code du backend.

## Tâches

### Démarrage orchestré
- [x] `make dev-bg` : `make -C ../backend up` (Postgres/Redis) → `migrate` → lancement en arrière-plan de l'API (`run`), du worker Celery (`worker`) et de Vite ; PID et logs dans `frontend/.dev/` ; attente active de `GET /api/v1/health/` avant de rendre la main ; affiche les URLs et les identifiants de démo.
- [x] `make dev-stop` (arrête les processus lancés, pas les conteneurs sauf `make dev-stop ALL=1`), `make dev-logs` (suivi des logs), `make dev-status`.
- [x] Idempotent : relancer `make dev-bg` ne démarre pas deux fois.

### Proxy et accès distant
- [x] Proxy Vite : `/api` → `http://127.0.0.1:8000`, `/ws` → WebSocket du backend. Le navigateur ne parle qu'au port de Vite (5173). `/media` n'est PAS proxyé : en dev, un middleware Vite (`mediaDevServer`, dans `vite.config.ts`) sert les fichiers depuis `backend/media/` ; en production, c'est Nginx (feature 14 / F21) qui sert les médias.
- [x] Vite écoute sur `127.0.0.1` par défaut. Documenter dans `docs/DEV.md` l'accès depuis ton ordinateur : `ssh -L 5173:localhost:5173 utilisateur@serveur` puis ouvrir `http://localhost:5173`. Option documentée `--host` + `allowedHosts` seulement pour un réseau de confiance.
- [x] E-mails de développement (vérification, réinitialisation de mot de passe) : documenter où lire les liens (logs du backend en mode console) ; si la config du backend le permet par variables d'environnement, proposer un Mailpit optionnel dans le Compose de dev.

### Données de démonstration
- [x] `scripts/development/seed_demo.py` + `make demo-data` : utilise l'**API publique** et, pour marquer les e-mails vérifiés en dev, `manage.py shell` du backend (sans modifier son code). Crée : un utilisateur sportif et un utilisateur coach (e-mails vérifiés), le profil sportif, une autorisation coach → sportif avec les scopes de lecture, un capteur `prototype_v1`, un placement simple, puis plusieurs séances via le simulateur (`make -C ../backend simulate`, durées et canaux variés) et attend la fin des analyses.
- [x] Idempotent (relancer ne duplique pas), refuse de tourner si les réglages du backend ne sont pas ceux de développement, affiche les identifiants (mots de passe de démo en dev uniquement, jamais ailleurs).
- [x] Chaque étape dont la feature backend manque est ignorée avec un message explicite.

### Page d'état de dev
- [x] Route `/_dev/status` (uniquement en `import.meta.env.DEV`) : état de l'API, version du protocole (`GET /api/v1/protocol/`), version du schéma, utilisateur connecté, et **carte de disponibilité du backend** (sonde les endpoints principaux : présent/absent/protégé) pour savoir quelles features du backend sont prêtes. Alimente la règle des mocks (`docs/MOCKS.md`).

### Documentation
- [x] `docs/DEV.md` : démarrage, ports, accès distant, comptes de démonstration, commandes de remise à zéro (`make -C ../backend` pour vider la base), dépannage.
- [x] `docs/MOCKS.md` : liste (vide au départ) des mocks MSW en vigueur.

## Tests
- [x] Script de fumée `make smoke` : après `make dev-bg`, `GET /api/health` via le proxy répond `200`.
- [x] `seed_demo.py` : exécution deux fois de suite sans doublon ; refus hors configuration de dev.
- [x] Test de la page `/_dev/status` avec MSW.

## Critères d'acceptation
- `make dev-bg` puis, depuis ton ordinateur via le tunnel SSH, `http://localhost:5173/_dev/status` affiche l'état du backend.
- `make demo-data` crée des comptes et au moins une séance analysée (si les features backend 07 à 09 sont prêtes).
- `make check` passe.
