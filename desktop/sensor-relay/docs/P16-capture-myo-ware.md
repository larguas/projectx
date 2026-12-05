# P16 — Capture du MyoWare 2.0 Wireless Shield (CAPTURE TEMPORAIRE)

> ℹ️ **Premier lancement** : la configuration au premier démarrage est déplacée
> dans la fenêtre native (wizard P18), pas dans le CLI. P16 garde le profil
> capteur (myoware) inchangé.

## Objectif
Capturer le capteur de test **MyoWare 2.0 Wireless Shield** (SparkFun DEV-23387)
avec le relay (`emg-agent`), via une feature explicite ajoutée au module —
**temporaire**, en attendant la fabrication du capteur maison.

## Pourquoi ce fichier existe
Le spike 06b (`documentation/acquisition-protocol/SENSOR_FINDINGS.md`) n'a jamais
été déclenché avec le vrai capteur : aucun profil réel n'existe. Le POC
`myo_live.py` (2026-11-29, sur Mac) a en revanche validé en conditions réelles
les faits ci-dessous et la méthode de capture. Cette feature les transforme en
profil + parser + adaptateur testé — sans changer le code backend ni
`shared/protocol/`.

## Faits établis par le POC (à confirmer par une mesure relay réelle)
- BLE peripheral (ESP32-WROOM, firmware `MyoWareBLEPeripheral`) ;
- annonce un nom commençant par `MyoWare` (`MyoWareSensor1`…) ;
- chaque notification = **UNE** mesure : chaîne ASCII (`Float`) —
  `String(myoware.readSensorOutput(outputType))` ;
- **pas** de compteur d'échantillons, pas d'horodatage capteur, pas de CRC ;
- le signal est ENV/RAW selon le firmware configuré (mV — voir le code du shield) ;
- les UUID documentés par la lib Arduino officielle :
  service `EC3AF789-2154-49F4-A9FC-BC6C88E9E930`,
  caractéristique `F3A56EDF-8F1E-4533-93BF-5601B2E91308`.

⚠️ **Confirmé sur le shield réel** (2026-12-04, capture relay, `ble.frames_parsees`) :
- débit réel mesuré : **~331 trames/s** (fenêtres de 10–45 s : 320–345 Hz) — `sample_rate` du profil corrigé de 50 → 331 ;
- caractéristique documentée `F3A56EDF-…` répond (uuid sélectionné, `documented: true`) ;
- le service Device Information n'est **pas** exposé (modèle/série/firmware = None) —
  l'enregistrement DeviceBackend échoue donc avec message clair (comportement voulu :
  aucune série inventée) ;
- nature/amplitude du signal : non mesurée ici (besoin d'un enregistrement brut).

## Enregistrement côté backend
Le modèle `MyoWare 2.0` est présent dans le catalogue backend (migration
`0004_seed_myoware_2_0`, taux corrigés `0005`, flag `temporary` ajouté
`0006`), résolu par le relay via `resolve_device_model()`. Au moment de la
connexion du capteur, le relay tente l'enregistrement du Device (par numéro de
série) — best-effort : la connexion reste valide même si l'enregistrement
échoue (message actionnable dans la réponse/l'UI/les logs, jamais forcé).

Le MyoWare de test n'expose pas Device Information (modèle/série/firmware =
None) et est **explicitement marqué temporaire** (`DeviceModel.temporary =
True`, migration `0006`). Aucune série n'est inventée : pour ce modèle, le relay
enregistre un `Device` minimal (`{ name, device_model }`, `serial_number` jamais
« inventé » et affiché « — ») et **autorise la séance normalement** (P08 —
exception explicite pour les modèles temporaires marqués, migration `0007` pour
la série nullable). La série absente est affichée honnêtement (`temporary_sensor`,
badge « Capteur temporaire (test) », Device visible côté frontend avec série « — »)
et les blocs sont envoyés et ingérés comme pour tout autre capteur. Refus P08
inchangé pour tout autre modèle.

## Périmètre
- `adapters/profiles/myoware_2_0.toml` : profil capteur (UUID BLE, préfixe d'annonce, un canal).
- `adapters/myoware/parser.py` : parser pur `bytes → [SampleFrame]` (chaîne ASCII → valeur).
- `adapters/parsers.py` : registre profil → parser (ajout de ligne pour un nouveau capteur).
- `adapters/ble.py` : découverte filtrée par préfixe d'annonce (comme le POC :
  nom d'annonce `local_name`, repli `name` de l'OS, fenêtre de 10 s, **toutes** les
  annonces correspondantes dédupliquées par adresse) ; repli « POC »
  (première caractéristique non standard avec notify) si l'UUID documenté ne convient pas.
- CLI : `--adapter myoware` (daemon/app/run/sensors) ; valeur par défaut du capteur
  au premier lancement ; `emg-agent setup` (configuration d'installation).
- `docs/P16-capture-myo-ware.md` + mise à jour de `SENSOR_FINDINGS.md` et INSTALL.md.

## Hors périmètre
- Aucun changement backend, ni de `shared/protocol/`.
- Aucun `.dmg` construit dans ce dépôt : il est produit **sur un Mac**
  (`make build-macos` + `make dmg`, ou la release CI `agent-v*` — voir INSTALL.md).
  Seuls le profil/parser/tests sont livrés dans le dépôt.
- Pas de remplacement du capteur simulé pour le CI.

## Interfaces / modules
- Profil chargé par `profiles.profile_path("myoware_2_0")` + `load_profile()`.
- Parser pur, sélectionné via `parsers.parser_for(profile)` (pas d'import
  implicite du modèle de capteur dans le reste du code).
- Transport : `BleAdapter(profile=…)` — découvre par préfixe d'annonce,
  s'abonne à la caractéristique documentée (ou repli dynamique POC),
  relaie les compteurs (`invalid_payloads`, etc.).

## Tâches
- [x] `myoware_2_0.toml` + parser pur (nettoyage chaîne, garde-fous NaN/Inf, bornes)
- [x] Registre de parsers + câblage `ble.py` (préfixe d'annonce + repli POC)
- [x] Découverte POC-fidèle : `adv.local_name` → repli `name`, 10 s, toutes les annonces (jamais qu'un seul résultat)
- [x] CLI `--adapter myoware` + défaut du daemon/app ; commande `setup`
- [x] Fix `.app` : lancement par double-clic → mode barre de menus (`main()`)
- [x] Packaging : parser MyoWare remonté dans `emg-agent.spec`
- [x] Tests (unitaires parser/profil, adaptateur avec faux client, CLI `setup`)
- [x] Mesure réelle sur Mac et correction `sample_rate` — ~331 Hz (2026-12-04)
- [x] Confirmation des UUIDs réels du shield — caractéristique `F3A56EDF-…` répond (2026-12-04)

## Tests
- Parser : chaînes valides (espaces, NULs, notation scientifique, négatifs),
  payloads invalides comptés, `scale`/`offset` appliqués, état après payload corrompu.
- Profil : chargement valide, UUIDs documentés, `samples_per_frame == 1`,
  rejet des codes inconnus (`profile_path`).
- Adaptateur (faux client) : découverte par préfixe d'annonce ; connexion via
  l'UUID documenté ; repli dynamique si l'UUID ne répond pas ; pertes comptées.
- CLI : `sensors scan/info/dump` défaut, `_daemon_args` (défaut myoware),
  `setup` écriture/validation de la configuration.

## Critères d'acceptation
- `make check` passe (lint, format, mypy, tests).
- `emg-agent sensors scan` (défaut `myoware`) s'abonne au shield réel via le
  profil `myoware_2_0` ou le repli POC — sans perte silencieuse.
- L'app empaquetée lancée par double-clic démarre la barre de menus
  (mode `app` implicite) — c'est ce qui permet la détection dans le DMG.

## Remarque (temporaire)
Ce profil sera à remplacer par le vrai profil du capteur maison (P16 → nouveau
profil + parser) dès sa fabrication. Tant qu'il existe, `--adapter ble` (profil
`prototype_v1`, hypothèse) reste disponible pour la compatibilité/CI.
