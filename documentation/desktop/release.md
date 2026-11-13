# Release macOS — EMG Agent (P14)

Procédure de release du module PC sous macOS : build, signature, notarisation,
DMG, et désinstallation. Le chemin principal d'installation est le **`.dmg`
glisser-déposer** ; le chemin `uv` (développeur) reste documenté dans
`INSTALL.md`.

## Pré-requis

- Compte **Apple Developer Program** : certificat « Developer ID Application »
  + identifiants de notarisation. Sans eux, l'app fonctionne en local mais
  macOS affiche des avertissements Gatekeeper.
- Machine macOS (Apple Silicon recommandé) ou la CI de release (ci-dessous).

## Versions et étiquettes

- La version est unique : `pyproject.toml` (`[project].version`) =
  `CFBundleShortVersionString` de l'app = en-tête `X-Client-Version`.
- Une release = une étiquette git **`agent-v<version>`** (ex. `agent-v0.2.0`),
  qui doit être égale à la version de `pyproject.toml` (vérifié par la CI).

## Procédure de release (CI)

1. Bump de la version dans `desktop/sensor-relay/pyproject.toml`, commit + tag :
   ```bash
   git tag agent-v0.2.0 && git push origin agent-v0.2.0
   ```
2. Le workflow `.github/workflows/agent-release.yml` (sur tag `agent-v*`) :
   - build `emg-agent.app` (PyInstaller, `make build-macos`) ;
   - signature Developer ID hardened runtime (`make sign`) ;
   - notarisation + stapler (`make notarize`) ;
   - vérifications automatiques : `codesign --verify --deep --strict`,
     `stapler validate` ;
   - DMG glisser-déposer avec raccourci Applications (`make dmg`) ;
   - artefacts `emg-agent-arm64.dmg` / `emg-agent-x86_64.dmg`.

### Secrets GitHub (Settings → Secrets and variables → Actions)

| Secret | Contenu |
|---|---|
| `EMG_SIGN_IDENTITY` | `Developer ID Application: Nom (TEAMID)` |
| `APPLE_CERTIFICATE` | certificat `.p12` en base64 |
| `APPLE_CERTIFICATE_PASSWORD` | mot de passe du `.p12` |
| `KEYCHAIN_PASSWORD` | mot de passe du keychain éphémère CI |
| `APPLE_ID` / `APPLE_APP_PASSWORD` / `APPLE_TEAM_ID` | notarisation |

## Architectures

- **Apple Silicon d'abord** ; **Intel en build séparé** (`EMG_ARCH=x86_64`).
- Pas de `universal2` : non garanti avec numpy/pyobjc (binaire double = taille
  et signature aléatoires). Deux DMG, un par architecture.

## Build local (sans CI)

```bash
cd desktop/sensor-relay
make build-macos          # dist/emg-agent.app (EMG_ARCH=arm64|x86_64)
make sign                 # EMG_SIGN_IDENTITY="Developer ID Application: …"
make notarize             # APPLE_ID / APPLE_APP_PASSWORD / APPLE_TEAM_ID
make dmg                  # dist/EMG-Agent-<version>-<arch>.dmg
```

Variables d'environnement optionnelles : `EMG_BUNDLE_ID` (défaut
`com.emgagent.desktop`), `EMG_PRODUCT_NAME` (défaut `EMG Agent`). L'identifiant
de bundle est variable en build ; le nom du produit n'est pas figé.

## Checklist manuelle — Mac « propre »

À faire sur une machine vierge ou une session utilisateur neuve :

- [ ] Ouverture du `.dmg`, glisser-déposer dans Applications, **sans avertissement**.
- [ ] Première ouverture : écran d'accueil expliquant les autorisations
      (Bluetooth, notifications, Trousseau) avant qu'elles ne soient demandées.
- [ ] Invite Bluetooth au premier appairage du capteur ; connexion OK.
- [ ] Séance simulée (`--fake`) puis séance réelle : enregistrement, envoi, fin.
- [ ] Réglages → « Démarrage automatique » : le LaunchAgent est créé/supprimé
      (`~/Library/LaunchAgents/<bundle-id>.plist`) ; redémarrage → app relancée.
- [ ] `spctl --assess --type execute -v /Applications/EMG\ Agent.app` (post-notarisation).
- [ ] Désinstallation complète (ci-dessous), vérification qu'aucun résidu actif.

## Démarrage automatique

LaunchAgent `~/Library/LaunchAgents/<bundle-id>.plist` (label = identifiant de
bundle, `RunAtLoad`, journaux dans le dossier de logs standard du module).
Activable/désactivable depuis les réglages de l'app (`PUT /v1/settings`,
`autostart_enabled`). Désinstaller supprime le plist.

## Désinstallation

1. Désactiver « Démarrage automatique » (ou supprimer directement le LaunchAgent) :
   `~/Library/LaunchAgents/<bundle-id>.plist`.
2. Supprimer l'app : `/Applications/EMG Agent.app` (ou `emg-agent.app`).
3. Données utilisateur (optionnel, irréversible — **contient les séances non purgées**) :
   - données/outbox : dossier de données `platformdirs` (`emg-agent`) ;
   - configuration : dossier de configuration `emg-agent` ;
   - journaux : dossier de logs `emg-agent`.
4. Trousseau : supprimer l'entrée du module (jetons backend) depuis
   « Gestionnaire d'identifiants » — sans elle, la prochaine installation
   demandera une reconnexion.
