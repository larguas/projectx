# Feature 04 — Devices : capteurs

## Objectif
Enregistrer et gérer les capteurs, indépendamment du fabricant.

## Périmètre
CRUD des appareils, association à un propriétaire, catalogue de modèles et capacités.

## Hors périmètre
Communication avec les capteurs (module PC / mobile), réception des données (feature 07).

## Modèles
- `devices.DeviceModel` : `manufacturer`, `name`, `temporary` (booléen — un modèle temporaire, ex. capteur de test, autorise au relay un enregistrement Device sans série ; la série n'est jamais inventée et est affichée « — »), `protocol_version`, `connection_types` (liste : `ble`, `usb`, `serial`), `capabilities` (JSON : canaux EMG max, IMU oui/non, `sample_rates` supportés, résolution), catalogue géré en admin.
- `devices.Device` : `owner` (user), `device_model` (FK), `serial_number` (nullable pour un modèle `temporary`, obligatoire sinon), `name`, `firmware_version`, `status` (`active`/`retired`), `last_seen_at`, `calibration_defaults` (JSON), unique `(device_model, serial_number)` (s'applique quand la série existe).

## Endpoints
- `GET/POST /api/v1/devices/` — **POST réservé au relay de capture** (le module desktop) : l'application web n'enregistre aucun capteur, elle n'affiche que les devices enregistrés par le relay. Un utilisateur ne crée pas de capteur depuis l'application.
- `GET/PATCH/DELETE /api/v1/devices/{id}/` (DELETE = désactivation logique)
- `GET /api/v1/device-models/` (lecture seule pour les utilisateurs)

## Tâches
- [x] App `devices`, modèles, migrations.
- [x] Un utilisateur voit ses appareils ; un coach voit ceux de ses sportifs uniquement avec le scope `devices:read` (utiliser `core.access` de la feature 03).
- [x] Contrôle du `serial_number` dupliqué (message d'erreur clair).
- [x] Service `touch_device(device)` pour mettre à jour `last_seen_at` (utilisé par l'ingestion).
- [x] Seed du catalogue : un modèle `prototype_v1` via fixture ou migration de données — puis `MyoWare 2.0` (capteur de test temporaire, cf. P16 du relay).
- [x] Admin Django pour `DeviceModel`.

## Tests
- CRUD, doublon de serial, isolation entre utilisateurs, accès coach avec/sans scope, désactivation logique.

## Critères d'acceptation
- Le relay de capture enregistre un capteur (modèle du catalogue + numéro de série) et le retrouver depuis l'application.
- `make check` passe.
