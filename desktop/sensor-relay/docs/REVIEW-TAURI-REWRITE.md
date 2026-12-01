# Prompt de revue complète — réécriture Tauri (P17/P18)

> Copier et coller ce contenu dans une nouvelle session. Objectif : **revue
> complète et critiquée** de l'ensemble de la réécriture Tauri, en une passe,
> sans modifier la codebase. La sortie attendue est un rapport, pas des
> changements.

---

## Prompt (à coller)

Tu es en pleine revue de la réécriture Tauri du module PC (`desktop/sensor-relay/`),
qui remplace l'ancienne « UI locale servie en localhost » (P12) + packaging
PyInstaller (P14/P15) par une coque Tauri native avec sidecar Python inchangé et
premier lancement dans la fenêtre native.

### Ton rôle
Tu revois — tu ne développes pas. Tu ne modifies **aucun** fichier ni code.
Ton livrable est un **rapport structuré** avec des verdicts par section.

### Ce que tu dois lire d'abord
- `desktop/sensor-relay/AGENTS.md` (règles de travail, stack, structure)
- `desktop/sensor-relay/docs/00-index.md` (décisions d'architecture + tableau des features)
- `desktop/sensor-relay/docs/P17-tauri-shell.md` (la spec principale — ~146 lignes)
- `desktop/sensor-relay/docs/P18-first-launch-setup.md` (wizard de premier lancement — ~115 lignes)
- `desktop/sensor-relay/docs/P12-local-ui-menubar.md`, `P14-packaging-macos.md`, `P15-windows-port.md`, `P16-capture-myo-ware.md` (contexte + bandeau supersession)

### Ce que tu dois vérifier (chaque point, avec preuve — fichier:ligne)

**1. Cohérence des specs entre elles**
- P17 et P18 disent la même chose (même nom de dossier de la coque `sensor-relay-shell/`, même contrat IPC, même détection du premier lancement, mêmes triggers de notifications, mêmes dépendances P17 → P18).
- L'index (`00-index.md`) et `AGENTS.md` reflètent les deux nouvelles features (lignes P17/P18, bandeau supersession P12/P14/P15, stack double Python+Tauri, Règles de découplage) — rien en contradiction avec la spec.
- Les bandes supersession sont présentes en tête de P12/P14/P15/P16 et n'invalident pas un usage produit encore documenté ailleurs (README, INSTALL.md, Makefile, documentation/).

**2. Alignement avec le code réel**
- Endpoints cités par P17/P18 existent tels quels dans `src/emg_agent/control/api.py` (`/v1/status`, `/v1/settings` GET/PUT, `/v1/auth/*`, `/v1/sensors/*`, `/v1/session/*`, `/v1/live`, `/v1/events/ws`) — l'API citée dans chaque spec existe, avec les mêmes noms de champs.
- Le daemon expose bien `/v1/settings` (GET+PUT), `/v1/auth/login` (POST démarre, GET statut, POST cancel), `/v1/auth/whoami`, `/v1/sensors/scan`, `/v1/sensors/{id}/connect`, `/v1/settings` (GET+PUT) : confirmer noms et formes de réponses (et pas des noms inventés).
- `daemon.json` (`runtime_file()`) : schéma `{ port, pid, started_at }` et permissions 0600 — non modifié par P17.
- `control-token` (`security.load_or_create_token`) : toujours le même fichier et le même mécanisme (0600, temps constant).
- Tray/état : les fonctions pures `tray_state_for`, `label_for`, `session_active`, `ACTIVE_SESSION_STATES`, `MenuController` (notifications) existent dans `ui/app.py` avec exactement les sémantiques décrites dans la spec ; aucune mécanique de polling non documentée (1 s).
- CLI citée par les specs (`daemon`, `login`, `setup`, `status`, `sensors scan/info/dump`, `record`) : elle existe dans `cli.py` et n'est pas impactée.
- `ui/static.py` (`/ui/`) : le spec dit qu'il devient dev-only ; vérifier qu'il reste bien servi en dev et qu'aucun test ne dépend de sa suppression.

**3. Couverture du périmètre décidé**
- Tauri v2 + Rust (coque) + SPA React embarquée : tout ce qui est prévu est dans P17 ou explicitement marqué hors périmètre.
- Sidecar Python inchangé : aucun item de P17 n'enfreint la règle (pas de modification `src/emg_agent/`, aucune réévaluation du `.spec` PyInstaller).
- Premier lancement dans la fenêtre native (P18) : couvert (détection, écrans, états/erreurs, ré-entrée, idempotence) — vérifier qu'il n'est lié à aucune CLI ni au navigateur (hormis la page d'approbation de login, explicitement autorisée).
- Packaging macOS/Windows : décisions de P17 couvrent le passage PyInstaller → Tauri (dmg, notarisation, NSIS/MSI, signature) — identifier les pièces échangées avec P14/P15 (scripts `packaging/`, `Info.plist.in`, CI release) et confirmer qu'aucune n'est oubliée.

**4. Points manquants / incohérences à signaler**
- Makefile : nouvelles cibles `make dev`/`make bundle`/`make check` de P17 — vérifier si elles sont cohérentes avec ce qui existe (`build-ui`, `build-macos`, `e2e`…) ; les scripts `packaging/` cités dans P17 existent-ils ou sont-ils clairement « nouveaux » ?
- CI/release : P17 mentionne l'adaptation de la release sur étiquette `agent-v*` — identifier où (workflow `documentation/desktop/release.md`, `release-windows.md`) et ce qui reste à faire.
- `INSTALL.md` (doc d'installation) : toujours écrit pour l'ancien packaging — la supersession P14 ne suffit-elle pas ou faut-il une mise à jour ? Signaler.
- Windows : P17 prévoit NSIS/MSI — que reste-t-il de P15 (port Windows) ? P17 le couvre-t-il ou se recoupent-ils ?
- Tests : P17 et P18 prévoient Python inchangé, SPA Vitest, Rust `cargo test`, E2E tauri-driver — vérifier que les tests Python s'exécutent bien inchangés et que le Makefile `check` est cohérent.
- i18n : P18 prévoit des écrans fr/en ; vérifier qu'aucun mécanisme de langue existant n'est oublié (le i18n est côté SPA, confirmer).

**5. Qualité de la rédaction**
- Fichiers : longueur, structure (Objectif/Périmètre/Hors périmètre/Tâches/Tests/Critères), ton, fidélité aux specs précédentes.
- Aucune promesse de livrer sans preuves : repérer les critères vagues ou non testables.
- La version d'emballage : `CLIENT_VERSION` côté Python vs Tauri — vérifier la source de vérité (pyproject vs tauri.conf.json).

### Format du rapport (dans ce format, en français)
1. **Verdict global** (PASS / À CORRIGER) — justifié en une phrase.
2. **Blocs** : pour chaque section (Cohérence / Code réel / Périmètre / Points manquants / Qualité), une liste de points avec `fichier:ligne` et, pour chaque point : 🔴 bloquant / 🟠 important / 🟡 mineur + action recommandée.
3. **Points d'ordre ou risques réellement bloquants** (ex. IPC non documenté, endpoints inventés, taille/budget manquants, contrats de sécurité mal couverts).
4. **Checklist d'actions proposées** — ce qui reste à faire avant de développer (pas de code, uniquement de la doc/spec).

### Interdits
- Ne **pas** créer, modifier ou supprimer aucun fichier ni code, même si une erreur est évidente.
- Ne **pas** faire d'investigation web (la cohérence est vérifiable localement).
- Ne pas prétendre « vérifier » un point sans preuve (fichier:ligne) ; si tu ne peux pas vérifier, le déclarer « non vérifiable localement ».

### Résultat attendu
Un rapport structuré et honnête, sans zéros — chaque point est dit vérifié avec preuve ou déclaré non vérifiable. Si une incohérence réelle est trouvée, elle est listée en 🔴/🟠 avec une action concrète.
