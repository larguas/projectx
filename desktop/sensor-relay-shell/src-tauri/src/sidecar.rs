// P17 — Cycle de vie du sidecar (binaire PyInstaller embarqué).
//
// Le daemon Python est spawné au démarrage de l'application et tué proprement
// à la sortie. S'il meurt, il est respawné avec backoff (1 s → 2 s → 4 s → 8 s
// → 16 s → 30 s plafonné) — la page reste utilisable (bannière « démarrage… »)
// sans bloquer la fenêtre ni l'interface. Le frontend découvre le port via
// `daemon.json` (même fichier, même schéma {port,pid,started_at}) que le
// contexte Rust lit — jamais l'URL loopback n'atteint la page.

use std::env;
use std::fs;
use std::path::PathBuf;
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_shell::process::CommandEvent;
use tauri_plugin_shell::{process::CommandChild, ShellExt};

/// Résultat de la lecture de la configuration du sidecar (pour l'IPC).
#[derive(Debug, Clone, Serialize)]
pub struct SidecarConfig {
    pub base_url: String,
    pub token: String,
}

/// État global du sidecar (le handle du processus est tenu ici pour être tué
/// proprement à la sortie).
pub struct SidecarState {
    pub child: Mutex<Option<CommandChild>>,
    pub started_at: OnceLock<Instant>,
    /// Vrai à la sortie — interrompt la boucle de respawn au prochain tick.
    pub kill_requested: Mutex<bool>,
}

impl Default for SidecarState {
    fn default() -> Self {
        Self {
            child: Mutex::new(None),
            started_at: OnceLock::new(),
            kill_requested: Mutex::new(false),
        }
    }
}

/// Délai avant le respawn — backoff exponentiel plafonné (1 s → 16 s → 30 s).
pub(crate) fn backoff_delay(attempt: u32) -> Duration {
    let secs = if attempt >= 6 {
        30
    } else {
        1u64 << (attempt.saturating_sub(1))
    };
    Duration::from_secs(secs)
}

/// Spawn unique : construit la commande (`sensor-relay daemon`) et lance le
/// processus. Retourne le récepteur des événements stdout/stderr/terminé.
fn spawn_once(
    app: &AppHandle,
) -> Result<(tauri::async_runtime::Receiver<CommandEvent>, CommandChild), String> {
    let sidecar = app
        .shell()
        .sidecar("sensor-relay")
        .map_err(|e| format!("sidecar « sensor-relay » introuvable : {e}"))?;

    let command = sidecar
        .args(["daemon"])
        .set_process_group(true) // POSIX : tout le groupe meurt avec le daemon
        .kill_on_drop(true) // sécurité : tuer le groupe même si l'état fuit
        ;

    command
        .spawn()
        .map_err(|e| format!("échec du spawn : {e}"))
}

/// Spawn le daemon (`sensor-relay daemon`) : logue les événements et re-spawn
/// avec backoff si le processus meurt. Never blocks the caller — erreurs
/// loggées puis retentées au même endroit. Arrêt propre via `kill()`.
pub fn spawn(app: &AppHandle) {
    let app_handle = app.clone();
    let state = app.state::<SidecarState>();
    *state.kill_requested.lock().unwrap() = false;

    tauri::async_runtime::spawn(async move {
        let mut attempt: u32 = 0;
        loop {
            let (mut rx, child) = match spawn_once(&app_handle) {
                Ok(v) => v,
                Err(e) => {
                    attempt += 1;
                    eprintln!("[sidecar] spawn échoué (tentative {attempt}) : {e}");
                    let _ = app_handle.emit("sidecar:down", serde_json::json!({ "attempt": attempt }));
                    tokio::time::sleep(backoff_delay(attempt)).await;
                    let state = app_handle.state::<SidecarState>();
                    if *state.kill_requested.lock().unwrap() {
                        return;
                    }
                    continue;
                }
            };

            {
                let state = app_handle.state::<SidecarState>();
                *state.child.lock().unwrap() = Some(child);
                let _ = state.started_at.set(Instant::now());
            }
            if attempt > 0 {
                let _ = app_handle.emit("sidecar:up", ());
            }

            while let Some(event) = rx.recv().await {
                match event {
                    CommandEvent::Stdout(line) => {
                        println!("[sidecar] {}", String::from_utf8_lossy(&line));
                    }
                    CommandEvent::Stderr(line) => {
                        eprintln!("[sidecar] {}", String::from_utf8_lossy(&line));
                    }
                    CommandEvent::Terminated(reason) => {
                        eprintln!("[sidecar] terminé : {reason:?}");
                    }
                    _ => {}
                }
            }

            attempt += 1;
            {
                let state = app_handle.state::<SidecarState>();
                *state.child.lock().unwrap() = None;
                if *state.kill_requested.lock().unwrap() {
                    return;
                }
            }
            let delay = backoff_delay(attempt);
            eprintln!("[sidecar] respawn dans {delay:?} (tentative {attempt})");
            let _ = app_handle.emit("sidecar:down", serde_json::json!({ "attempt": attempt }));
            tokio::time::sleep(delay).await;
            let state = app_handle.state::<SidecarState>();
            if *state.kill_requested.lock().unwrap() {
                return;
            }
        }
    });
}

/// Tuer proprement le sidecar (SIGTERM) ; idempotent.
pub fn kill(app: &AppHandle) {
    let state = app.state::<SidecarState>();
    *state.kill_requested.lock().unwrap() = true;
    let child = state.child.lock().unwrap().take();
    if let Some(child) = child {
        let _ = child.kill();
    }
}

/// Résout le dossier de données utilisateur — même calcul que `paths.py`.
fn data_dir() -> Result<PathBuf, String> {
    let home = env::var("HOME").map_err(|_| "dossier utilisateur illisible".to_string())?;
    #[cfg(target_os = "macos")]
    {
        Ok(PathBuf::from(home).join("Library/Application Support/emg-agent"))
    }
    #[cfg(target_os = "windows")]
    {
        let appdata = env::var("APPDATA").map_err(|_| "APPDATA illisible".to_string())?;
        Ok(PathBuf::from(appdata).join("emg-agent"))
    }
    #[cfg(all(not(target_os = "macos"), not(target_os = "windows")))]
    {
        let xdg = env::var("XDG_DATA_HOME").unwrap_or_else(|_| format!("{home}/.local/share"));
        Ok(PathBuf::from(xdg).join("emg-agent"))
    }
}

/// Le processus `pid` existe-t-il ? (signal 0 — droits POSIX requis).
#[cfg(unix)]
fn pid_alive(pid: u64) -> bool {
    if pid == 0 {
        return false;
    }
    let rc = unsafe { libc::kill(pid as i32, 0) };
    if rc == 0 {
        return true;
    }
    // EPERM : le processus existe mais nous n'en avons pas les droits.
    let err = std::io::Error::last_os_error();
    err.raw_os_error() == Some(1)
}

#[cfg(not(unix))]
fn pid_alive(_pid: u64) -> bool {
    true // non vérifié hors POSIX
}

/// Parse la charge de `daemon.json` — { port (1..=65535), pid (> 0) }.
pub(crate) fn parse_daemon_json(raw: &str) -> Option<(u64, u64)> {
    let parsed: serde_json::Value = serde_json::from_str(raw).ok()?;
    let port = parsed.get("port")?.as_u64()?;
    if port == 0 || port > 65535 {
        return None;
    }
    let pid = parsed.get("pid")?.as_u64()?;
    if pid == 0 {
        return None;
    }
    Some((port, pid))
}

/// Lit daemon.json + control-token (les deux écrits par le daemon, P09).
/// Retourne None si absent/invalide ou si le PID n'existe plus (daemon mort —
/// daemon.json peut rester orphelin) — l'appelant retente ensuite.
fn read_config_once() -> Option<SidecarConfig> {
    let dir = data_dir().ok()?;
    let raw = fs::read_to_string(dir.join("daemon.json")).ok()?;
    let (port, pid) = parse_daemon_json(&raw)?;
    if !pid_alive(pid) {
        return None;
    }
    let token = fs::read_to_string(dir.join("control-token")).ok()?.trim().to_string();
    if token.is_empty() {
        return None;
    }
    Some(SidecarConfig {
        base_url: format!("http://127.0.0.1:{port}"),
        token,
    })
}

/// Lit la configuration avec polling (le sidecar écrit daemon.json après avoir
/// trouvé un port libre — la fenêtre de course est courte, on attend jusqu'à `timeout`).
pub fn wait_config(timeout: Duration) -> Option<SidecarConfig> {
    let start = Instant::now();
    while start.elapsed() < timeout {
        if let Some(cfg) = read_config_once() {
            return Some(cfg);
        }
        std::thread::sleep(Duration::from_millis(250));
    }
    None
}

pub const CONFIG_TIMEOUT: Duration = Duration::from_secs(30);

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn backoff_grows_and_caps_at_30s() {
        assert_eq!(backoff_delay(1), Duration::from_secs(1));
        assert_eq!(backoff_delay(2), Duration::from_secs(2));
        assert_eq!(backoff_delay(3), Duration::from_secs(4));
        assert_eq!(backoff_delay(4), Duration::from_secs(8));
        assert_eq!(backoff_delay(5), Duration::from_secs(16));
        assert_eq!(backoff_delay(6), Duration::from_secs(30)); // 32 s → plafond 30 s
        assert_eq!(backoff_delay(20), Duration::from_secs(30));
    }

    #[test]
    fn parse_daemon_json_accepts_valid_files() {
        let raw = r#"{"port":8420,"pid":4377,"started_at":"2026-12-01T23:20:26+00:00"}"#;
        assert_eq!(parse_daemon_json(raw), Some((8420, 4377)));
    }

    #[test]
    fn parse_daemon_json_rejects_invalid_files() {
        assert_eq!(parse_daemon_json("not json"), None);
        assert_eq!(parse_daemon_json(r#"{"port":0,"pid":1}"#), None);
        assert_eq!(parse_daemon_json(r#"{"port":70000,"pid":1}"#), None);
        assert_eq!(parse_daemon_json(r#"{"port":8420,"pid":0}"#), None);
        assert_eq!(parse_daemon_json(r#"{"port":8420}"#), None); // pid manquant
        assert_eq!(parse_daemon_json(r#"{"pid":1234}"#), None); // port manquant
        assert_eq!(parse_daemon_json(r#"{"port":"8420","pid":1234}"#), None); // types invalides
    }

    #[test]
    fn pid_alive_checks_self_and_zero() {
        assert!(!pid_alive(0));
        assert!(pid_alive(std::process::id() as u64));
    }

    #[test]
    fn config_requires_all_fields() {
        // Note : read_config_once() dépend du système de fichiers et de HOME ;
        // ici on vérifie seulement que les bornes sont rejetées.
        assert_eq!(parse_daemon_json(r#"{"port":8420,"pid":-1}"#), None);
    }
}
