# Notes BLE — relay d'acquisition (P10)

- **Date** : 2026-11-12
- **Statut** : ⚠️ Architecture livrée ; **mesures physiques en attente du capteur**
  (même raison que `SENSOR_FINDINGS.md` : aucun périphérique connecté au démarrage).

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
| 1 | Débit réel (trames/s, échantillons/s) vs taux nominal du profil | `sensors dump --seconds 60` + analyse du .npz | — |
| 2 | Pertes sur 10 min continues (compteur d'échantillons : trous, doublons) | `sensors dump --seconds 600`, vérifier `dropped_samples`/stats | — |
| 3 | Reconnexion : éloignement jusqu'à déconnexion puis retour ; reprise sans doublon | test hardware + observation des événements | — |
| 4 | Bluetooth coupé/réactivé, veille/réveil du Mac | checklist manuelle (docs/P10) | — |
| 5 | MTU / intervalles négociés (non contrôlables côté macOS) : les consigner ici | logs bleak + observation | — |
| 6 | Confirmation du profil : UUID réels, agencement de trame, compteur, horodatage capteur | capture brute + ajustement du TOML | — |

> Tant que le capteur n'est pas branché, toute valeur dans le profil reste une hypothèse.
