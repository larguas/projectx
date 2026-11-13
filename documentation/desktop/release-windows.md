# Release Windows — EMG Agent (P15)

Procédure de release du module PC sous Windows : build, signature, installateur.
Le chemin principal d'installation est l'**installateur signé** (Inno Setup) ;
le chemin `uv` (développeur) reste documenté dans `INSTALL.md`.

## Pré-requis

- Certificat de signature de code (OV/EV) au format `.pfx` — sans lui,
  l'installateur fonctionne mais **SmartScreen** affiche un avertissement et
  certains antivirus peuvent signaler des faux positifs (à tester à chaque
  release : VirusTotal).
- Machine Windows 10/11 x64 ou CI ; Inno Setup 6 pour l'installateur.

## Versions et étiquettes

Identiques à macOS (`release.md`) : version unique dans `pyproject.toml`,
tag **`agent-v<version>`**. Les mises à jour / `upgrade_url` sont identiques
aux deux plateformes (sonde `/protocol/`, 426 `ProtocolTooOld`).

## Procédure de release

1. Sur un PC Windows (x64) :
   ```powershell
   make build-windows     # dist\emg-agent\ (PyInstaller onedir)
   $env:EMG_SIGN_PFX = "cert.pfx"; $env:EMG_SIGN_PFX_PASSWORD = "..."
   make sign-windows      # signtool /pa + horodatage, puis vérification
   make installer-windows # Inno Setup → Output\emg-agent-setup-<version>.exe
   ```
2. Vérifications automatiques : `signtool verify /pa` sur chaque exe/dll
   (fait par `sign_windows.ps1`).
3. Faux positifs antivirus : soumettre l'installateur à VirusTotal avant
   publication ; un certificat **EV** supprime le avertissement SmartScreen,
   un **OV** le réduit après réputation acquise.

## Checklist manuelle (PC Windows propre)

- [ ] Installation via `emg-agent-setup-<version>.exe` (PrivilegesRequired=lowest :
      pas d'UAC), raccourcis menu Démarrer / Bureau.
- [ ] Bluetooth : appairage du capteur (contextes de threads STA/MTA à vérifier
      en présence de la UI — `bleak` WinRT) ; relancer la checklist matériel P10.
- [ ] Séance réelle complète (acquisition, envoi, vérification de fin).
- [ ] Démarrage automatique : réglage de l'app → clé `HKCU\…\Run`, redémarrage.
- [ ] Série : ports `COMx` avec pilotes FTDI/CP210x/CH340 (tests `openpty`
      inapplicables — com0com si test virtuel requis).
- [ ] Désinstallation propre (dossier `%LOCALAPPDATA%\emg-agent` conservé,
      comme sur macOS).

## Secrets GitHub (si CI de release Windows)

| Secret | Contenu |
|---|---|
| `EMG_SIGN_PFX` | certificat `.pfx` en base64 |
| `EMG_SIGN_PFX_PASSWORD` | mot de passe du `.pfx` |
