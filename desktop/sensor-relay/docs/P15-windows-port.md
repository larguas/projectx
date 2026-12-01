# P15 — Port Windows (à faire plus tard)

> ⚠️ **Packaging remplacé par P17** : l'installeur Windows est produit par
> Tauri (NSIS/MSI) — PyInstaller + Inno Setup remplacés. Conservé comme
> historique (plateforme Windows, BLE/série).

## Objectif
Faire tourner le module sur Windows sans réécrire le cœur : seuls `platform/`, les adaptateurs et le packaging changent. Si le garde-fou de P01 a été respecté, le travail est limité.

## Pré-requis
P14 terminée, module stable sur macOS.

## Périmètre
Implémentation Windows de `platform/`, BLE et série sous Windows, packaging et signature, CI.

## Tâches

### Couche plateforme (`platform/windows.py`)
- [x] Empêcher la veille : `SetThreadExecutionState`.
- [x] Démarrage automatique : clé `HKCU\…\Run` ou Planificateur de tâches.
- [x] Notifications (ex. `winotify`), ouverture d'URL, statut Bluetooth.
- [x] Barre système : implémentation `TrayIcon` avec `pystray` (attention aux threads).
- [x] Chemins (`%APPDATA%`, `%LOCALAPPDATA%`) via `platformdirs` ; Gestionnaire d'identifiants Windows via `keyring`.

### Capteurs
- [ ] BLE : `bleak` (WinRT) — adresse MAC disponible, appairage et alimentation différents de macOS ; vérifier les contextes de threads (STA/MTA) en présence d'une UI ; relancer la checklist matériel de P10. *(aucun code à changer : `bleak` cross-plateforme ; vérification matérielle → checklist manuelle ci-dessous)*
- [x] Série : ports `COMx`, pilotes FTDI/CP210x/CH340 ; les tests par `openpty` ne s'appliquent pas → port virtuel (com0com) ou tests sautés avec marqueur. *(option « sautés avec marqueur » retenue : marqueur ``posix`` auto-skip)*

### Packaging
- [x] PyInstaller sous Windows, installateur (Inno Setup ou MSIX), **signature de code** (certificat ou service de signature) pour éviter SmartScreen ; vérifier les faux positifs antivirus. *(spec `emg-agent-win.spec` + `build/sign/installer_windows.ps1`, Inno Setup ; procédure et VirusTotal dans `documentation/desktop/release-windows.md`)*
- [x] Mises à jour/`upgrade_url` identiques à macOS. *(aucun code à changer : même daemon, même sonde `/protocol/` — documenté dans `release-windows.md`)*

### CI et tests
- [x] Ajouter `windows-latest` à la matrice CI ; adapter les tests dépendant de POSIX. *(marqueurs ``windows``/``posix`` auto-skip dans conftest)*
- [ ] Checklist manuelle sur un PC Windows propre (installation, Bluetooth, séance réelle, démarrage automatique, désinstallation). *(checklist prête dans `documentation/desktop/release-windows.md` — à exécuter sur un PC)*

## Critères d'acceptation
- Même suite de tests de contrat et même scénario de séance qu'en macOS.
- Installateur signé fonctionnel sur un PC Windows propre.
- `make check` passe sur macOS, Linux et Windows.
