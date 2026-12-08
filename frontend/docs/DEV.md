# DEV — Pile de développement (F02)

Tout se pilote depuis `frontend/`. Le navigateur ne parle qu'à Vite (port 5173) ;
Vite porte `/api`, `/ws` et `/media` vers le backend local. Rien n'est exposé sur
le réseau : tous les ports sont en loopback.

## Démarrage quotidien

```bash
make dev-bg       # Postgres/Redis + API + worker Celery + Vite, en arrière-plan
```

- Premier lancement : pull des images Docker, migrations, puis **attente active**
  de `GET /api/v1/health/` via le proxy (timeout 90 s) avant de rendre la main.
- Idempotent : relancer ne démarre pas deux fois un processus déjà actif.
- Le script affiche les URLs et les identifiants de démo à la fin.

```bash
make dev-stop         # arrête API, worker et Vite (les conteneurs restent)
make dev-stop ALL=1   # + arrête les conteneurs Postgres/Redis
make dev-logs         # suit les logs (.dev/logs/)
make dev-status       # état des processus + santé via le proxy
make smoke            # GET /api/v1/health/ via le proxy doit répondre 200
```

Logs : `frontend/.dev/logs/` (`api.log`, `worker.log`, `vite.log`).
PIDs : `frontend/.dev/pids/`.

## Ports

| Port | Service                                | Écoute sur |
| ---- | -------------------------------------- | ---------- |
| 5173 | Vite — unique point d'entrée navigateur | 127.0.0.1  |
| 8000 | API Django/Daphne (ASGI, feature 10)  | 127.0.0.1  |
| 5432 | Postgres 16 (conteneur `emg-postgres`) | 127.0.0.1  |
| 6379 | Redis 7 (conteneur `emg-redis`)        | 127.0.0.1  |

## Accès distant (code sur un serveur, navigateur local)

Vite écoute sur `127.0.0.1` par défaut : l'accès depuis ton ordinateur passe par
un **tunnel SSH**, sans exposer de port sur le réseau.

```bash
# Sur ton ordinateur, pendant que `make dev-bg` tourne sur le serveur :
ssh -N -L 5173:localhost:5173 utilisateur@serveur
```

Puis ouvrir :

- Application : <http://localhost:5173>
- État de la pile : <http://localhost:5173/_dev/status>

Le tunnel ne porte que Vite ; `/api` et `/ws` sont portés par Vite vers le backend,
rien d'autre à tunnelliser.

### Réseau de confiance (option)

À réserver à un réseau privé de confiance : exposer Vite sur toutes les interfaces
et autoriser l'hôte du navigateur (équivalent `vite --host` + `server.allowedHosts`) :

```bash
VITE_DEV_HOST=0.0.0.0 VITE_DEV_ALLOWED_HOSTS=<ip-du-serveur> make dev-bg
# puis ouvrir http://<ip-du-serveur>:5173/_dev/status
```

Pour exposer aussi l'API directement (port 8000, ex. tests Postman/curl depuis
ton poste) : ajouter `API_HOST=0.0.0.0` à la même commande, puis ouvrir
`http://<ip-du-serveur>:8000/api/v1/health/`. Penser à ajouter
`http://<ip-du-serveur>:5173` à `CORS_ALLOWED_ORIGINS` dans `backend/.env`
si le navigateur appelle l'API en direct (cross-origin).

`VITE_DEV_ALLOWED_HOSTS` accepte une liste séparée par des virgules
(ex. `192.168.1.42,emg.local`). Sans elle, Vite rejette les requêtes dont
l'en-tête Host n'est pas localhost (un avertissement s'affiche au démarrage).

## E2E — throttling du login

Le login est throttlé côté backend (`THROTTLE_LOGIN`, défaut `10/min` par IP).
Les suites E2E l'encaissent de deux façons : un **cache de refresh token** par
compte (les tests d'un fichier sont séquentiels) et une **attente + réessai sur
429** (`e2e/*.spec.ts`, voir `getRefreshToken` / `accessToken`). Les re-runs
complets peuvent donc passer vers le bas de la fenêtre de 10/min — les attentes
sont volontairement courtes, la suite reste fonctionnelle.

Si vous voulez des re-runs rapides en développement, augmentez le taux **dans
votre fichier `backend/.env`** (jamais commité) — **développement uniquement** :

```dotenv
THROTTLE_LOGIN=1000/min
```

Puis redémarrez la pile (`make dev-stop && make dev-bg`). Remettez la valeur de
défaut (`10/min`) pour toute utilisation hors développement (production/CI).

## Comptes de démonstration

Créés par `make demo-data` (idempotent — relancer ne duplique rien) :

| Rôle    | E-mail              | Mot de passe      |
| ------- | ------------------- | ----------------- |
| Sportif | athlete@demo.local  | Demo-Sportif-2026 |
| Coach   | coach@demo.local    | Demo-Coach-2026   |

Le seed crée aussi : le profil sportif, une autorisation coach → sportif (scopes de
lecture), un capteur `prototype_v1` (série `EMG-DEMO-0001`), un placement
« Placement démo » (6 canaux sur les muscles du cyclisme — rectus fémoral, grand
fessier et gastrocnémien, gauche + droite) et 14 séances terminées ET analysées,
générées via la route dev-only `POST /api/v1/sessions/simulate/` (rejouées sur le
vrai pipeline d'acquisition/analyse — la requête dure ~1,5 minute ; les séances
sont horodatées en arrière sur 90 jours, notées « Séance de démonstration » et
attribuées à tour de rôle aux exercices Cycling Endurance / Cycling Sprint /
Hill Climb). Relancer **remplace** le lot de démo (l'ancien est supprimé avant la
nouvelle génération — les séances analysées refusent la suppression API, le
nettoyage passe par `manage.py shell`).

Mots de passe de **développement uniquement** — jamais ailleurs.

## E-mails de développement

Le backend envoie les e-mails (vérification d'adresse, réinitialisation) via le
**console backend** par défaut : les liens s'affichent dans les logs de l'API.

```bash
make dev-logs   # chercher « http:// » dans api.log
```

### Mailpit (optionnel)

La config e-mail du backend est pilotée par variables d'environnement
(`EMAIL_BACKEND`, `EMAIL_HOST`, …). Pour capturer les e-mails au lieu de les lire
dans le terminal, lancer Mailpit **en conteneur séparé** (le Compose de dev n'est
pas modifié) puis pointer le backend dessus :

```bash
docker run -d --name emg-mailpit \
  -p 127.0.0.1:1025:1025 -p 127.0.0.1:8025:8025 \
  axllent/mailpit:latest
```

Dans `backend/.env` :

```dotenv
EMAIL_BACKEND=django.core.mail.backends.smtp.EmailBackend
EMAIL_HOST=127.0.0.1
EMAIL_PORT=1025
EMAIL_USE_TLS=false
```

Puis redémarrer la pile (`make dev-stop && make dev-bg`). Interface Mailpit :
<http://127.0.0.1:8025>. Pour revenir au console backend : remettre
`EMAIL_BACKEND=django.core.mail.backends.console.EmailBackend` dans `backend/.env`,
redémarrer, et `docker rm -f emg-mailpit`.

## Photos de la bibliothèque (RepDB)

Les images d'exercices sont des illustrations plates (WebP 512×512) du **free tier
RepDB**, servies depuis la base de données (`/media/exercise-images/library/`).
Elles **ne sont pas embarquées dans le repo** (licence 3 du Free tier — pas de
redistribution du dataset) : seules les métadonnées sont committées
(`backend/apps/exercises/library_manifest.json`, 1 231 entrées).

```bash
# À faire après un clone ou en cas de manque de fichiers :
cd backend && make library-images
# Télécharge le ZIP officiel RepDB (~30 Mo) et extrait les 1 231 fichiers dans
# backend/media/exercise-images/library/. Idempotent : les fichiers identiques
# sont laissés en place ; un manifest périmé ou un ZIP corrompu échoue explicitement.
```

Après `make library-images`, il n'y a **rien d'autre à faire** : la migration
`0008_expand_library_manifest` a déjà seedé les 1 231 entrées de la bibliothèque.
L'attribution « Exercise data by RepDB (repdb.co) » est affichée dans le pied de
page de l'application (cf. `frontend/docs/photo-credits.md`).

## Remise à zéro

```bash
make dev-stop ALL=1        # processus + conteneurs
# Vider la base : supprime les volumes Postgres/Redis (depuis la racine du repo) :
docker compose down -v     # ajouter sudo si Docker n'est pas accessible
make dev-bg                # redémarrage propre, migrations réappliquées
make demo-data             # recrée les données de démo
```

Attention : `docker compose down -v` efface **toutes** les données de dev, y compris
les comptes créés manuellement. Les volumes s'appellent `<répertoire>_pgdata` et
`<répertoire>_redisdata` (ex. `projectx_pgdata`).

## Admin Django (backend)

L'API tourne sous daphne (ASGI), qui n'ajoute aucune route pour les fichiers
statiques ni les médias. En développement, `config/urls.py` ajoute donc (DEBUG
seulement) des routes de service pour `static/` (CSS/JS de l'admin) et `media/`
(photos) — sans ces patterns, `/admin/` charge son HTML mais tous ses assets
répondent 404 (page « cassée ») et `/media/…` est inaccessible depuis le port
8000.

- Admin : <http://127.0.0.1:8000/admin/> (authentification session, superuser).
- En production, Nginx sert `/static/` et `/media/` (feature F21) — ces routes
  de dev ne s'activent pas.

## Dépannage

| Symptôme | Piste |
| --- | --- |
| `make dev-bg` ne répond pas à la santé (timeout 90 s) | `make dev-logs` : l'API plante souvent sur une migration ou un port occupé ; lire `api.log`. |
| Port 5173 ou 8000 déjà utilisé | Processus orphelin : `make dev-stop`, sinon `lsof -i :5173` / `:8000` puis tuer le PID, et relancer `make dev-bg`. |
| Docker inaccessible (hors groupe `docker`) | Le script détecte `sudo` automatiquement ; sinon ajouter l'utilisateur au groupe `docker` puis se reconnecter. |
| Endpoint « Absent » sur `/_dev/status` | La feature backend correspondante n'est pas encore implémentée (colonne « Feature »). Attendu tant que les features 07–09 manquent : protocole, simulateur, analytics. |
| `/media/…` en 404 | En dev via 5173, `/media/` est servi par Vite (middleware `mediaDevServer` de `vite.config.ts`, fichiers lus de `backend/media/`). En dev via 8000 (admin), `/media/` est servi par l'API (routes DEBUG de `config/urls.py`). En production (ou `vite preview`), le backend ne sert pas encore de fichiers statiques : Nginx est responsable du service des médias (feature F21). |
| E-mails non reçus | Normal : backend console. Lire `api.log` ou activer Mailpit (section e-mails). |
| Tunnel SSH coupé, page blanche côté local | Vérifier que le tunnel vit encore (`ssh -N -L …`), le relancer ; côté serveur, `make dev-status`. |

## Page d'état de dev

`/_dev/status` — route montée **uniquement en `import.meta.env.DEV`** (404 sinon) :

- état de l'API + checks du health (application, base de données, Redis) ;
- version du schéma OpenAPI et version du protocole d'acquisition ;
- utilisateur connecté si un jeton d'accès est collé dans le formulaire (conservé
  uniquement dans ce navigateur, jamais utilisé hors de cette page) ;
- carte de disponibilité des endpoints principaux (présent / protégé / absent /
  erreur), qui alimente la règle des mocks (`docs/MOCKS.md`).
