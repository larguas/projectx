# P19 — Relay comme machine matérielle — acquisition pilotée par le backend

> **État : livré (2026-12-05).** Cette feature remplace l'architecture P08/P09/P12
> du relay : le relay n'orchestre **plus** de séance — il est une **machine
> matérielle**. Toutes les décisions de séance (création, démarrage, pause,
> reprise, arrêt, annulation, choix du sportif/placement/capteurs) sont prises
> par l'**application web** (frontend), qui pilote le relay **uniquement** par
> le canal WebSocket relay→backend.

## Objectif

Rendre le relay **matériel pur** : scan/pair/connexion/batterie/qualité/
acquisition/spool/upload. Le frontend (web) pilote la séance, choisit le
sportif/placement/exercices/workouts, affiche l'état du capteur en direct.

## Périmètre

- **Relay** (Rust, `desktop/sensor-relay/`) : matériel uniquement.
- **Backend** (Django, `backend/`) : source de vérité séance + présence des
  capteurs (registre en mémoire), envoi des commandes WS au relay.
- **Frontend** (web, `frontend/`) : console opérateur — séances
  (créer/démarrer/pause/reprendre/terminer/annuler), exercices/workouts/
  placement, capteurs en ligne/hors ligne, affichage de la qualité et de
  l'acquisition.
- **Shell** (Tauri, `desktop/sensor-relay-shell/`) : écran « machine
  matérielle » — capteurs, connexion, accueil, réglages, journal — sans pilotage
  de séance.

## Hors périmètre

- Aucune logique de séance côté relay (les routes `/v1/session/*` sont supprimées).
- Aucun marqueur (`/v1/markers`, `MarkerAdded`, `add_marker` supprimés).
- Le relay ne crée/termine/annule jamais une séance : le backend le fait.
- Pas de frontend → relay direct : la frontend ne parle jamais au relay ; elle
  passe par le backend REST.

## Architecture

```text
┌─────────────────┐   REST (JWT)    ┌──────────────────┐
│  Frontend web    │ ──────────────► │   Backend        │
│  (operator)      │ ◄────────────── │  (source de vérité)│
└─────────────────┘                 └────────┬─────────┘
                                              │ WS /ws/agent/
                                              │ (le relay initie, dial → backend)
                                              ▼
                                    ┌──────────────────┐
                                    │ Relay (Rust)     │
                                    │ machine matérielle│
                                    └──────────────────┘
```

- **WS relay→backend** (`wss://…/ws/agent/`) : le relay **initie** la connexion ;
  token en query param `?token=`. Dialé en `wss://` (ou `ws://`) à partir de
  `api_base_url`. Le relay n'est jamais détenu par le backend.
- **Blocks** : HTTP POST `/sessions/{id}/data/` (inchangé, gzip) — le WS est
  réservé au contrôle et à l'état, jamais aux données brutes.

### Messages WS (relay → backend)

| Message | Déclencheur | Contenu |
|---|---|---|
| `agent.register` | reconnect | `relay_label` + `devices[]` (`device_id` + `identifier`, uniquement les capteurs enregistrés) |
| `agent.status` | battement périodique (défaut 2 s, configurable) | `devices[]` (`connected`, `battery_level`, `quality`, `acquisition_state`, `session_id`) + `session{session_id}` |
| `agent.ack` | réponse à une commande | `type: "agent.ack"`, `event`, `session_id`, `ok`, + `state` / `pending_blocks` / `error` |

### Commandes WS (backend → relay)

Enveloppée par le backend : `{type: "session.command", payload: {type:
"session.*", session_id, device_id, ...}}` vers le groupe `agent-{relay_id}`.
Le relay traite chaque commande dans sa propre tâche (le battement continue).

| Commande | Effet côté relay | Ack |
|---|---|---|
| `session.start` | pipeline démarré avec `session_id` + `device_id` (source de vérité pour les blocs) | `{ok: true}` |
| `session.pause` | frames jetées, tampon partiel **vidé** (dernier bloc émis avec l'horodatage de son premier échantillon — aucun bloc ne chevauche la suspension) | `{ok: true, state: "paused"}` |
| `session.resume` | reprise de la production | `{ok: true, state: "recording"}` |
| `session.stop` | drop du sender → flush des blocs bufferisés → drain du writer → outbox → ack avec `pending_blocks` (top-level) | `{ok: true, pending_blocks, state: "idle"}` |

Le backend complete la séance lui-même (après l'ack `session.stop`).

### Registre backend (présence des capteurs)

- En mémoire, dans le processus daphne (jamais déduit de `last_seen_at`).
- Stale = aucun battement en `HEARTBEAT_STALE_SECONDS = 10.0 s`.
- `device.connection_changed` émis uniquement sur **transition** à
  `notifications-{user_id}` (propriétaire + grants avec `devices:read`).
- Hors ligne → jamais sélectionnable (liste picker filtrée), visible-mais-
  désactivée dans la page Capteurs.
- Limitation connue (honnête) : l'état en mémoire ne survit pas à un redémarrage
  du backend. Le relay détecte la coupure (WS) et se reconnecte+réenregistre
  automatiquement (backoff 1 s → 30 s, puis `register` au reconnect) — les
  capteurs réapparaissent en ligne quelques secondes après le redémarrage. Pas
  de persistance du registre : il n'y en a pas — seuls les battements et le
  register du relay en font la vérité.

### État d'acquisition (relay)

`Idle` / `Recording` / `Paused` / `Stopping`. Le relay ne rapporte la qualité
que pour le capteur qui détient l'acquisition ; les autres capteurs reportent
`quality: null`. `battery_level` est rapporté `null` (pas de service batterie
en BLE — jamais inventé).

`acquisition_timestamp` d'un bloc est l'instant de la **première trame incluse**
dans le bloc (horodaté à la prise), jamais l'instant de construction du bloc —
évidement utile à travers une pause ou un ralentissement du processeur.
`client_sent_at` reste l'instant d'émission du bloc côté relay.

### Pause

La pause est une commande **acquisition** (relay l'ack) ; le statut de séance
reste `recording`. L'UI affiche l'état d'acquisition (en cours/en pause).

Mécanique (relay) : l'arrêt de la pompe et la fermeture du pipe font flush le
tampon partiel par le block task (dernier bloc émis avec l'horodatage de sa
première trame) puis le block task se termine — aucune trame de l'avant-pause
ne survit à la reprise. À la reprise : pipe et block task frais (le pipeline
partagé, avec tampon/qualité/séquence, est conservé) — aucune frame jetée
apparaît dans un bloc post-reprise, aucun bloc ne chevauche la suspension.
L'ack de pause attend ce flush (borné à 5 s ; au-delà, le task se termine en
arrière-plan — comportement borné, comme à l'arrêt).

## Configuration

| Variable | Défaut | Rôle |
|---|---|---|
| `SENSOR_RELAY_AGENT_HEARTBEAT_MS` | `2000` | Battement WS (ms, ≥ 250) |
| `SENSOR_RELAY_API_BASE_URL` | `http://localhost:8000` | URL du backend (source du WS `wss://…`) |

Le relay lit `api_base_url` non modifié depuis P19 — la coque et la CLI n'en
touchent pas la valeur par défaut.

## Sécurité / contrat

- Refus strict des Device non-enregistrés (modèle non-temporaire) : série
  obligatoire — jamais inventée.
- Device temporaire (modèle marqué `temporary`) : Device minimal sans série,
  affichage honest (« — », badge « Capteur temporaire (test) »).
- La relay ne crée ni termine jamais une séance et ne déclenche aucun streaming
  de données — uniquement l'acquisition matérielle.

## Tests

- Relay (cargo) : 16 tests (acquisition, WS client, settings, status).
- Backend : registres, commandes, transitions relay-gated (sessions),
  enrichment Device (`connected`, `battery_level`, `acquisition`).
- Frontend : pause/resume + acquisition display, picker filtré en ligne,
  badges capteurs en ligne/hors ligne, invalidations realtime.

## Critères d'acceptation

- [x] Relay : matériel uniquement (routes `/v1/session/*` supprimées).
- [x] Frontend : séances pilotées, capteurs filtrés en ligne, pause/resume.
- [x] Backend : registre WS + commandes + transitions relay-gated.
- [x] Shell : écrans capturés sans session (journal/debug, settings, home).
- [x] Docs mises à jour (P08/P09/P12/P17/P18 superseded, BACKEND-HANDOFF,
  SENSOR_FINDINGS, 04-devices).
