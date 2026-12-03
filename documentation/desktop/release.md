# Release macOS — sensor-relay (P17)

Procédure de release du module PC sous macOS : coque Tauri (`.app` + `.dmg`),
sidecar Rust embarqué, auto-mise à jour. Le chemin principal d'installation est le
**`.dmg` glisser-déposer** ; la version développeur (Rust) est dans `INSTALL.md`.

> **Statut de la CI** : le workflow de release n'est pas encore implémenté. Tant
> qu'il ne l'est pas, la release se fait **manuellement** sur un Mac (ci-dessous).
> La procédure ci-dessous décrit le build et la signature attendus ; les secrets et la
> clé de signature de l'updater restent à créer (§ « Auto-mise à jour »).

## Versions et étiquettes

- La version est **unique à la coque** (`desktop/sensor-relay-shell/src-tauri/Cargo.toml`
  → `bundle.version` implicite de Tauri). Elle apparaît dans le nom de l'app et du DMG
  (`EMG-Agent-<version>-<arch>.dmg`).
- Une release = une étiquette git **`agent-v<version>`** (ex. `agent-v0.1.0`), égale à
  `version` du crate de la coque.
- Le sidecar (crate `desktop/sensor-relay/`) embarque sa propre version, propagée
  dans la release comme artefact de build documenté — le **nom du paquet** et la
  **v1.2.3** du produit viennent de la coque.

## Procédure de release (manuelle, sur Mac)

```bash
cd desktop/sensor-relay
make bundle                      # UI → sidecar Rust → Tauri → .app + .dmg
```

Sorties (dans `desktop/sensor-relay-shell/src-tauri/target/release/bundle/`) :

- `macos/EMG Agent.app`
- `dmg/EMG-Agent-<version>-<arch>.dmg`

Le build produit **aussi** les artefacts d'updater (`.app.tar.gz` + `.sig`) si la
configuration d'updater est complète (§ ci-dessous).

### Signature et notarisation (hors périmètre actuel)

Le pipeline actuel produit un `.app` **non signé/notarisé** : Gatekeeper demande un
« Ouvrir » explicite au premier lancement. Pour une release distribuable :

1. Exporter `Developer ID Application` en `.p12` (certificat Apple).
2. Signer avec le hardened runtime (`xcrun codesign --deep --force --options runtime --timestamp …`).
3. Notariser (`xcrun notarytool submit … --wait`) + stapler (`xcrun stapler staple …`).
4. Vérifier : `codesign --verify --deep --strict` + `stapler validate`.

## Auto-mise à jour (Tauri updater)

La coque vérifie **au démarrage** la manifeste de release configurée dans
`desktop/sensor-relay-shell/src-tauri/tauri.conf.json` (section `plugins.updater`) :

- endpoint (défaut) : `https://github.com/larguas/projectx/releases/latest/download/latest.json`
- `bundle.createUpdaterArtifacts: true` — le build produit les artefacts d'updater
  (`.app.tar.gz` + `.sig`) et la signature de la manifeste `latest.json`.

Prérequis de release (**à créer avant la première mise en production**) :

- clé de signature de l'updater (`npx tauri signer generate` / `tauri signer`) — la
  **clé privée** est stockée en secret (`TAURI_SIGNING_PRIVATE_KEY` +
  `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`), la **clé publique** est écrite dans
  `plugins.updater.pubkey` (remplacer `REPLACE_WITH_RELEASE_PUBKEY`) ;
- CI publier `latest.json` (liste des plateformes supportées + URL des artefacts +
  `signature`/`publicSignature`) et les artefacts dans la même release GitHub ;
- la release doit être créée via les GitHub Releases (tags `agent-v*`).

Sans ces prérequis, la bannière de mise à jour n'apparaît jamais (échec silencieux) —
l'app fonctionne normalement.

## Checklist manuelle — Mac « propre »

- [ ] Overture du `.dmg`, glisser-déposer, **sans avertissement** (post-notarisation).
- [ ] Première ouverture : écran de wizard explique les autorisations.
- [ ] Séance complète : enregistrement, envoi (outbox à zéro), fin.
- [ ] Mise à jour : la bannière apparaît si une release plus récente est publiée.
- [ ] Désinstallation complète (§ `INSTALL.md`).

## Désinstallation

Voir `desktop/sensor-relay/INSTALL.md` § Désinstallation.
