# P08 — Orchestration d'une séance

> ⚠️ **SUPERSEDED PAR P19** (livrée le 2026-12-05). Ce document décrit
> l'architecture historique — le relay orchestrait la séance (state machine,
> CLI `record`, marqueurs, `/v1/session/*`). **Tout cela est supprimé** : le
> relay est une machine matérielle (voir
> `P19-material-only-relay.md`). Les blocs ci-dessous restent une
> **trace historique** — ne pas s'y référer pour une évolution.


## Objectif
Dérouler le scénario du spec §12.2 : choisir le sportif, le placement et le capteur, démarrer, enregistrer, terminer proprement, y compris après un crash ou une coupure.

## Pré-requis backend
Features 03 (scopes), 04 (appareils), 05b (setups), 06 (séances, annotations). Avant la 07 : faux backend étendu.

## Périmètre
Machine à états locale, préparation, contrôle préalable, enregistrement, fin de séance, reprise, calibration, marqueurs, bus d'événements.

## Hors périmètre
API locale/CLI (P09), UI (P12).

## États (`sessions/controller.py`)
```text
idle → preparing → ready → recording → stopping → flushing → completing → done
                              ↓                                   ↑
                        needs_attention ───────────────────────────┘
failed / cancelled depuis n'importe quel état actif
```
Persistés dans `local_sessions` (P05).

## Préparation
- Sportif : liste via le backend ; vérifier le scope `sessions:write` (message clair sinon : « demande l'autorisation au sportif »).
- Placement : `suggested-setup` (« même placement que la dernière fois ? »), ou création d'un setup `simple` ; sans setup, la séance reste possible (`setup_not_declared`, avertissement affiché).
- Démarrage : si l'appelant ne fournit pas de placement (et que la séance n'est pas une calibration), le placement de la dernière séance du sportif est appliqué automatiquement (`suggested-setup`) — transparent, jamais inventé.
- Capteurs : chaque capteur connecté est rattaché à un `Device` du backend par numéro de série (création si absent, modèle via `device-models`) — **au moment de la connexion** (best-effort : la connexion reste valide si l'enregistrement échoue, l'échec est rapporté dans la réponse, les logs et une alerte) et de nouveau à la préparation de séance (contrôle strict : échec 422, message explicite). Le modèle est résolu dans le catalogue (`id`/`name`, correspondance exacte puis normalisée) ; la résolution n'invente jamais de modèle. Si le capteur n'expose pas de numéro de série (Device Information illisible) ou si son modèle n'est pas au catalogue, l'enregistrement est refusé avec un message explicite et actionnable — le code ne fabrique ni série ni modèle, et ne poste pas à l'aveugle une charge invalide dont le backend répondrait 400.
- **Exception Modèle temporaire (P08 — capteur de test)** : un modèle explicitement marqué `temporary: true` au catalogue (migrations 0006/0007) autorise une séance avec un `Device` enregistré **sans série** — c'est le cas du MyoWare 2.0 (SparkFun, serveur de test : aucune Device Information, aucune série). Le relay n'invente aucune série et enregistre un `Device` minimal (`{ name, device_model }`, `serial_number = None`) : la séance démarre normalement, les blocs sont envoyés et ingérés comme pour tout autre capteur, et `last_seen_at` est mis à jour par l'ingestion. L'affichage reste honnête : `temporary_sensor: true` (booléen) + `backend_synced: true` + Device visible dans le frontend (série affichée « — », badge « Capteur temporaire (test) ») et alerte d'information au démarrage (`temporary_sensor_registered`). Aucun autre modèle n'a cette exception — le refus P08 reste inchangé pour tous les autres.
- Côté frontend, les capteurs sont **lus** depuis le backend : l'application ne crée aucun Device — seul le relay enregistre (le frontend envoie jamais de POST /devices/).
- État de synchronisation backend exposé par le relay (`GET /v1/sensors` et `/v1/status`) : `backend_synced` (booléen) + `device_id` + `backend_sync_error` + `temporary_sensor` (booléen) — la dernière tentative d'enregistrement de chaque capteur connecté est consignée et restitue des preuves distinctes à l'utilisateur : en ligne (bluetooth) vs synchronisé avec la plateforme distante (backend) vs temporaire (modèle marqué — Device sans série). Oubliée à la déconnexion.
- Mappage canaux capteur ↔ canaux du setup, validé ; `session_type` = `training`/`calibration`/`test` (+ `calibration_type`).
- **Contrôle préalable** : capteur connecté, qualité OK pendant ~3 s (pas de signal plat/saturé, pertes sous seuil), jeton valide, version de protocole acceptée, réseau disponible, espace disque, décalage d'horloge acceptable.

## Enregistrement et fin
- Création de séance + `PUT channels/devices` + `start`, puis démarrage du pipeline (P04) → outbox → uploader (P07).
- Empêcher la veille de la machine pendant l'enregistrement (`platform.prevent_sleep`).
- Capteur déconnecté : la séance continue, reconnexion automatique, trou enregistré ; au-delà d'un délai configurable → `needs_attention` (attendre, arrêter et terminer, annuler).
- Arrêt : stopper le flux, vider le buffer, **attendre l'envoi et l'accusé de tous les blocs** (progression exposée), vérifier `GET /ingestion/`, puis `complete`, puis purge (P07). Si le réseau manque : état `completing` persisté, reprise automatique. Au délai maximal : proposer « attendre », « terminer en arrière-plan », « forcer la fin (perte déclarée) », « annuler ».
- **Modèle temporaire** : aucun bloc n'est envoyé — la boucle d'attente d'envoi est sautée, la séance est `complete` côté backend (le statut existe), les blocs restent conservés dans le spool local (`unsent_blocks` honnête) et aucune perte n'est déclarée.
- Séance annulée/terminée depuis le web (`409`) : arrêt propre et message.

## Reprise après crash
Au démarrage, lister les séances locales en `recording`/`flushing`/`completing` : proposer de reprendre la synchronisation puis de terminer (le flux capteur interrompu ne reprend pas la même séance).

## Marqueurs et calibration
- `add_marker(kind, text)` : `set_start`, `set_end`, `rep_start`, `rep_end`, `note`, `artifact`, `sync_pulse` ; `offset_ms` calculé avec l'horloge d'acquisition de l'appareil principal ; envoyés via une file d'annotations avec les mêmes garanties de reprise.
- Séances de calibration guidées, définies par des données (pas codées en dur) : repos N s ; MVC = X répétitions de T s avec repos ; pose automatique des marqueurs `set_start/set_end`. Le module **ne calcule pas** la MVC (backend feature 09).
- Plusieurs capteurs : rôle `primary`/`secondary`, marqueur `sync_pulse`.

## Bus d'événements
`events.py` : événements typés (état, qualité, sensor, upload, alerte) consommés par l'API locale (P09).

## Tâches
- [x] Machine à états persistée et testable (horloge injectable).
- [x] Préparation (sportif, setup, appareils, mappage) et contrôle préalable.
- [x] Enregistrement, déconnexions, arrêt avec vidage vérifié, `complete`.
- [x] Reprise après crash et mode `completing` hors ligne.
- [x] Marqueurs, file d'annotations, calibration guidée.
- [x] Bus d'événements typé.

## Tests
- Transitions valides/invalides ; scénarios complets avec capteur simulé + faux backend.
- `kill -9` pendant l'enregistrement puis reprise ; réseau coupé à l'arrêt ; capteur déconnecté 10 s puis 5 min.
- Scope manquant, setup absent, calibration, plusieurs capteurs, offsets des marqueurs.
- `complete` jamais appelé avant l'accusé du dernier bloc.

## Critères d'acceptation
- Une séance simulée de bout en bout apparaît côté (faux) backend, complète, sans trou non déclaré.
- `make check` passe.
