; P15 — Installateur Windows (Inno Setup). Rendu par installer_windows.ps1
; (@VERSION@ / @PRODUCT_NAME@ remplacés) ; compilation via ISCC.
#define SourceDir "dist\emg-agent"

[Setup]
AppId={{8E7C9A42-5B3D-4F6A-9C1E-EMGAGENT0001}
AppName=@PRODUCT_NAME@
AppVersion=@VERSION@
AppPublisher=EMG Agent
DefaultDirName={autopf}\@PRODUCT_NAME@
DefaultGroupName=@PRODUCT_NAME@
OutputBaseFilename=emg-agent-setup-@VERSION@
Compression=lzma2
SolidCompression=yes
ArchitecturesAllowed=x64compatible
PrivilegesRequired=lowest
; Démarrage automatique : le daemon gère sa clé Run (P15) — pas d'entrée
; [Run] ici, pour rester cohérent avec les réglages de l'app.

[Files]
Source: "@SourceDir\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{group}\@PRODUCT_NAME@"; Filename: "{app}\emg-agent.exe"
Name: "{autodesktop}\@PRODUCT_NAME@"; Filename: "{app}\emg-agent.exe"; Tasks: desktopicon

[Tasks]
Name: desktopicon; Description: "Créer un raccourci sur le Bureau"; GroupDescription: "Raccourcis :"

; Pas de [Run] : l'app se lance depuis le menu Démarrer ; le démarrage
; automatique est géré par le daemon (clé Run, réglage de l'app).
