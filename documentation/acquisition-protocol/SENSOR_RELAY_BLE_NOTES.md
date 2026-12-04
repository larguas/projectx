# Notes BLE — relay d'acquisition (P10)

- **Date** : 2026-12-04 (mise à jour : capture relay réelle)
- **Statut** : mesures partielles — **débit réel mesuré** (~331 Hz, voir en bas de page) ;
  pertes / reconnexion / veille-réveil restant à mesurer sur la checklist hardware.

## Ce qui est prêt (sans matériel)

- Profil hypothétique `prototype_v1` (`desktop/sensor-relay/src/emg_agent/adapters/profiles/prototype_v1.toml`) —
  UUID, taux, résolution et agencement de trame sont des **hypothèses** à confirmer.
- Parser pur testé en CI (trames valides, bouclage du compteur u32, doublons, paquets tronqués/aléatoires).
- Adaptateur BLE (`adapters/ble.py`) : scan filtré, Device Information (série/firmware),
  notifications, identités UUID↔série persistées, reconnexion sans doublon via le Device Manager.
- Commandes réelles : `emg-agent sensors scan --adapter ble`, `sensors info`,
  `sensors dump --seconds 30 --out fichier.npz` (remplace le script du spike).

## À mesurer avec le vrai capteur (`make test-hw`)

| # | Mesure | Outil | Résultat |
|---|---|---|---|
| 1 | Débit réel (trames/s, échantillons/s) vs taux nominal du profil | capture relay (2026-12-04) : ~331 trames/s sur 45 s | **331 Hz** (profil mis à jour de 50 → 331) |
| 2 | Pertes sur 10 min continues (compteur d'échantillons : trous, doublons) | `sensors dump --seconds 600`, vérifier `dropped_samples`/stats | — |
| 3 | Reconnexion : éloignement jusqu'à déconnexion puis retour ; reprise sans doublon | test hardware + observation des événements | — |
| 4 | Bluetooth coupé/réactivé, veille/réveil du Mac | checklist manuelle (docs/P10) | — |
| 5 | MTU / intervalles négociés (non contrôlables côté macOS) : les consigner ici | logs bleak + observation | — |
| 6 | Confirmation du profil : UUID réels, agencement de trame, compteur, horodatage capteur | capture brute + ajustement du TOML | — |

> Tant que le capteur n'est pas branché, toute valeur dans le profil reste une hypothèse.

---

# Notes série/USB — relay d'acquisition (P11)

- **Date** : 2026-11-12
- **Statut** : ⚠️ Architecture livrée ; **mesures physiques en attente du capteur**.
- Protocole encadré HYPOTHETIQUE : `[A5 5A][longueur u16 LE][payload][CRC16-CCITT u16 LE]`
  (polynôme 0x1021, init 0xFFFF, CRC sur longueur+payload). À confirmer par capture brute.

## Pilotes macOS (Apple Silicon)

| Puce | Pilote natif Ventura/Sonoma+ | Port créé | Remarques |
|---|---|---|---|
| FTDI FT232/FT2232/FT4232 | oui (CDNSSerial) | `/dev/cu.usbserial-*` | rien à installer |
| CP210x (Silicon Labs) | oui depuis macOS 12.4+ | `/dev/cu.usbmodem*` | sinon [pilote officiel](https://www.silabs.com/documents/sw/CP210x_VCP_MAC_os.zip) (universal2 disponible) |
| CH340/CH341 | **non** natif | — | pilote tiers requis (ex. `ch341` de lichee, ou Homebrew) ; à tester sur ARM64 avant livraison |

- La découverte ne retient que `/dev/cu.*` sous macOS (`adapters/serial.py`) : les paires
  `/dev/tty.*` dupliquent la même puce et peuvent se verrouiller.
- VID/PID du profil hypothétique : `0xCAFE:0xD001` — **à remplacer** par ceux du vrai capteur
  (`lsusb` sous Linux / `system_profiler SPUSBDataType` sous macOS).

## À mesurer avec le vrai capteur (`make test-hw`)

| # | Mesure | Outil | Résultat |
|---|---|---|---|
| 1 | Débit réel (trames/s) vs nominal ; perte sur flux continu ≥ 10 min | `sensors dump --adapter serial --seconds 600`, vérifier stats (`invalid_frames`, `garbage_bytes`, `dropped_frames`) | — |
| 2 | Resynchronisation : bruit/coupure USB en cours de flux, reprise sans trame en double | test hardware + observation des compteurs | — |
| 3 | Débranchement/branchement à chaud : `AdapterDisconnected` puis reconnexion | `test_serial_hardware.py::test_unplug_and_reconnect` | — |
| 4 | Confirmation du protocole : octets de synchro, sens du CRC, taille réelle du payload | capture brute (`sensors dump`) + ajustement de `serial_protocol.py` et du TOML | — |
