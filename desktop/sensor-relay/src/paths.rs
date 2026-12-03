//! Chemins de fichiers — OS-aware, jamais de chemins absolus en dur.
//!
//! - macOS : `~/Library/Application Support/emg-agent`
//! - Windows : `%APPDATA%\emg-agent`
//! - Linux : `$XDG_DATA_HOME/emg-agent` (défaut `~/.local/share/emg-agent`)
use std::path::PathBuf;

fn home() -> PathBuf {
    if let Some(h) = std::env::var_os("HOME") {
        return PathBuf::from(h);
    }
    std::env::var_os("USERPROFILE").map(PathBuf::from).unwrap_or_else(|| PathBuf::from("."))
}

pub fn data_dir() -> PathBuf {
    #[cfg(target_os = "macos")]
    {
        home().join("Library/Application Support/emg-agent")
    }
    #[cfg(target_os = "windows")]
    {
        if let Some(appdata) = std::env::var_os("APPDATA") {
            PathBuf::from(appdata).join("emg-agent")
        } else {
            home().join("AppData/Roaming/emg-agent")
        }
    }
    #[cfg(all(not(target_os = "macos"), not(target_os = "windows")))]
    {
        if let Some(xdg) = std::env::var_os("XDG_DATA_HOME") {
            PathBuf::from(xdg).join("emg-agent")
        } else {
            home().join(".local/share/emg-agent")
        }
    }
}

pub fn config_dir() -> PathBuf {
    #[cfg(target_os = "macos")]
    {
        home().join("Library/Application Support/emg-agent")
    }
    #[cfg(target_os = "windows")]
    {
        if let Some(appdata) = std::env::var_os("APPDATA") {
            PathBuf::from(appdata).join("emg-agent")
        } else {
            home().join("AppData/Roaming/emg-agent")
        }
    }
    #[cfg(all(not(target_os = "macos"), not(target_os = "windows")))]
    {
        if let Some(xdg) = std::env::var_os("XDG_CONFIG_HOME") {
            PathBuf::from(xdg).join("emg-agent")
        } else {
            home().join(".config/emg-agent")
        }
    }
}

pub fn config_file_path() -> PathBuf {
    config_dir().join("config.toml")
}

pub fn log_dir() -> PathBuf {
    data_dir().join("logs")
}

pub fn outbox_db_path() -> PathBuf {
    data_dir().join("outbox.db")
}

pub fn daemon_json_path() -> PathBuf {
    data_dir().join("daemon.json")
}

pub fn control_token_path() -> PathBuf {
    data_dir().join("control-token")
}

pub fn insecure_token_path() -> PathBuf {
    data_dir().join("insecure-tokens.json")
}

pub fn ensure_dirs() -> std::io::Result<()> {
    std::fs::create_dir_all(data_dir())?;
    std::fs::create_dir_all(config_dir())?;
    std::fs::create_dir_all(log_dir())?;
    Ok(())
}

/// Écrit un fichier avec permissions 0600 (0600 est le standard du projet :
/// jetons, daemon.json).
/// Écrit un fichier avec permissions 0600 (les jetons et daemon.json ne
/// doivent jamais être lisibles par d'autres utilisateurs).
#[cfg(unix)]
use std::os::unix::fs::OpenOptionsExt as _;

pub fn write_private_file(path: &std::path::Path, content: &str) -> std::io::Result<()> {
    use std::io::Write;
    #[cfg(unix)]
    let mut file = std::fs::OpenOptions::new()
        .create(true)
        .write(true)
        .truncate(true)
        .mode(0o600)
        .open(path)?;
    #[cfg(not(unix))]
    let mut file = std::fs::OpenOptions::new()
        .create(true)
        .write(true)
        .truncate(true)
        .open(path)?;
    file.write_all(content.as_bytes())?;
    // En cas de fichier préexistant avec d'autres permissions : forcer 0600.
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mut perms = std::fs::metadata(path)?.permissions();
        perms.set_mode(0o600);
        std::fs::set_permissions(path, perms)?;
    }
    Ok(())
}

/// Dossier des assets statiques embarqués (build React/Vite — P12).
/// `None` si absent (`make build-ui` non exécuté).
pub fn static_dir() -> Option<PathBuf> {
    let base = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("static");
    if base.join("index.html").is_file() {
        Some(base)
    } else {
        None
    }
}
