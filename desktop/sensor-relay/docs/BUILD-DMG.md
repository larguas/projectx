# Build du `.dmg` (macOS) — prompt à donner à opencode

> **But** : produire `dist/EMG-Agent-<version>-<arch>.dmg` **sur un Mac**,
> sans toucher au reste du dépôt et sans lancer le backend/frontend.

## Prompt à donner à l'agent (copie-colle)

````markdown
Rôle : construire le `.dmg` de emg-agent sur ce Mac. Tâche unique, garder le jeu.

Contexte (lecture) :
- Le module est dans `desktop/sensor-relay/` (agent PC `emg-agent`).
- Le build réel : `make build-macos` puis `make dmg` (dans le dossier du module).
- C'est une app PyInstaller onedir (`packaging/emg-agent.spec` + spec).
- Architecture par défaut : Apple Silicon (arm64). Pour Intel : `EMG_ARCH=x86_64`.

Tâches (dans cet ordre) :
1. `cd desktop/sensor-relay`
2. `uv sync` (ou `uv sync --extra macos` si la barre de menus n'est pas installée)
3. `make build-macos`   (produit `dist/emg-agent.app`)
4. `make dmg`           (produit `dist/EMG-Agent-<version>-<arch>.dmg`)
5. Vérifier :
   - `dist/emg-agent.app/` existe (bundle complet, `Contents/Info.plist` présent)
   - `dist/EMG-Agent-*.dmg` existe et la commande a affiché « DMG OK »
   - afficher le chemin réel + la taille du `.dmg`
6. S'arrêter. Rapporter : le chemin du `.dmg`, sa taille, et la version
   (`pyproject.toml`). Ne rien installer, ne rien lancer.

INTERDITS (le faire = échec) :
- Modifier, supprimer ou déplacer : `backend/`, `frontend/`, `shared/protocol/`,
  `desktop/sensor-relay/src/`, `desktop/sensor-relay/tests/`, `desktop/sensor-relay/docs/`,
  `Makefile`, scripts packaging, `.gitignore`.
- Lancer le backend (django, `manage.py`), le frontend (npm/vite), ou tout service.
- Lancer l'app, l'installer dans Applications, créer un LaunchAgent, signer, noteriser.
- Commiter, pousser, ou modifier n'importe quel fichier temporairement (le build génère
  `dist/`, `build/`, `packaging/Info.plist.rendered` — gitignored, ne pas les valider).
- Installer create-dmg / brew / Xcode si absents : `make dmg` a un fallback hdiutil
  en dessous (voir `packaging/make_dmg.sh`) ; le laisser faire, ne rien contourner.
- Exécuter de tests (`make check`) — non nécessaire pour le build.

Si un échec survient (permission, réseau, disque, compilation, architecture) :
rapporter la sortie exacte de la commande et s'arrêter. Ne pas « contourner » une
contrainte pour faire avancer le build.
````

## Pourquoi c'est écrit ainsi

- `make build-macos` / `make dmg` se refusent hors macOS (`[ "$(uname -s)" = "Darwin" ] || ...`).
- Le `.dmg` est la cible livrable (glisser-déposer dans Applications) — l'installation
  et la vérification visuelle restent **Manuelles** : agent ne les fait pas.
- `Info.plist.rendered` est un artefact de build (généré par `build_macos.sh`) ;
  il est listé dans `.gitignore` du module pour ne pas polluer `git status`.
- Signature / notarisation : uniquement avec un vrai certificat Developer ID et
  credentials notarisation (`make sign` / `make notarize`, voir
  `documentation/desktop/release.md`) — **jamais sans credentials**.

## Chemin de release CI (alternative, non utilisé par ce prompt)

Tag `agent-v<version>` → workflow `.github/workflows/agent-release.yml` — build +
signature + notarisation + DMG (arm64/x86_64) → GitHub Release. Nécessite les secrets
CI listés dans `documentation/desktop/release.md`. Ce prompt reste hors CI.

## Artefacts générés (attendus, gitignored)

| Artefact | Chemin |
|---|---|
| App | `dist/emg-agent.app` (+ `dist/emg-agent` non visuel) |
| Image disque | `dist/EMG-Agent-<version>-<arch>.dmg` |
| Plist rendu | `packaging/Info.plist.rendered` |
| Build PyInstaller | `build/` (onedir) |
