# Backend — points à trancher/faire (desktop BLE, 2026-12-04)

Consigne : ces points sont **destinés à l'agent du serveur backend** — ne pas
les implémenter côté desktop. Ils ont été déclenchés par la correction du
desktop (import du capteur MyoWare 2.0 réel en BLE).

## Contexte

Le relay desktop (`desktop/sensor-relay`, sidecar) a été migré du mode
« synthétique » (stub) au vrai BLE (`btleplug` / CoreBluetooth) :

- scan réel : filtre par préfixe du nom d'annonce `MyoWare`, fenêtre ~5 s ;
- connect : caractéristique documentée `F3A56EDF-8F1E-4533-93BF-5601B2E91308`
  (vérifiée le 2026-12-04 — `documented: true`), repli POC sinon ;
- débit mesuré : **~331 trames/s** (~10 600 trames/10 s), 1 trame = 1 ligne
  ASCII ; `sample_rate` du profil corrigé 50 → **331** ;
- pas de Device Information : modèle/série/firmware restent `None`
  (service non exposé) — l'enregistrement backend est refusé côté relay
  avec un message clair, jamais inventé.

État du backend local : **injoignable** (`http://localhost:8000` renvoie une
page HTML 404, pas l'API). Tout ce qui suit devra être vérifié/fait côté
serveur distant.

## 1. Enregistrement Device — BLOQUÉ par la contract P08 (serial manquant)

Le capteur MyoWare de test **n'expose pas de numéro de série** (pas de service
Device Information). Or le relay implémente la contract P08 :

- connect → tentative d'**enregistrement Device** (par numéro de série) ;
- **session start** ⟹ `link_backend_device()` attend : série + catalogue backend ;
- échec → message clair, la session **ne démarre pas**, rien n'est inventé.

Conséquences actuelles (par conception) :

- `/v1/sensors/{id}/connect` → `connected: true`, `device_registered: false`,
  `registration_error: « ... n'expose pas de numéro de série : le Device
  backend n'est pas enregistré. »` (visible dans l'UI).
- `/v1/session/start` → `Préparation refusée : ...` (visible dans l'UI).

Décisions backend à trancher :

- **(a)** autoriser une session sans Device enregistré pour les périphériques
  « temporaires » explicitement marqués, ou
- **(b)** obtenir la série du capteur (firmware/service Device Information)
  puis réenregistrer, ou
- **(c)** documenter un mode « capteur temporaire » non enregistré qui
  débloque la session.

Aucune de ces options n'est implémentée ici (desktop) — c'est le backend qui
DOIT fournir la contract.

## 2. Catalogue — correspondance `myoware_2_0` → « MyoWare 2.0 » non vérifiée

`resolve_device_model("myoware_2_0")` doit résoudre la fiche backend
« MyoWare 2.0 » (catalogue migré par `0004_seed_myoware_2_0`). Les clés doivent
normaliser identiquement (`myoware20`) — **jamais exercé** : l'enregistrement
est arrêté à l'étape série, avant toute résolution catalogue.
Vérifier avec le backend distant : `resolve_device_model("myoware_2_0")` →
`MyoWare 2.0` (et la fiche expose bien les canaux/unité supposées).

## 3. Contrat P08 — strict (session start exige Device)

`session_start` refuse de démarrer sans Device enregistré. Pour le capteur de
test actuel (sans série), la session ne peut pas démarrer — même avec un
backend joignable. Soit le backend accepte un Device « temporaire non
enregistré » pour ce cas, soit le capteur doit exposser une série.

## 4. Backend distant — base de l'API

`api_base_url` du sidecar local pointe sur `http://localhost:8000`. Le
backend local n'est pas servi (HTML 404). Pour l'usage réel, servir le relay
avec l'URL du serveur distant (`config.toml` : `api_base_url`). Ce n'est
**pas** un défaut de code desktop.

## 5. Fichiers locaux — non backend, à noter

- `~/Library/Application Support/emg-agent/ble-identities.json` contient deux
  entrées pour le même capteur (clé majuscule écrite par l'ancien build + clé
  minuscule). Le relay normalise en minuscules ; la redondance n'est pas un
  bug, mais le ménage manuel est possible.
- `.dmg` d'installation (Desktop) reconstruit le 2026-12-04 depuis le build
  BLE — il reflète le code actuel, pas un artefact ancien.

## État vérifié (desktop, 2026-12-04)

- scan → capteur détecté (`MyoWareSensor1`, UUID `e2f94755-3774-7527-228b-936e11f958af`)
- connect → `connected: true`, `device_registered: false` (+ message série)
- flux de trames : ~331 trames/s (filtre noms `MyoWare`, caractéristique
  documentée sélectée `documented: true`)
- disconnect → flux arrêté, événements propres
