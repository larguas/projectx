//! Point d'entrée CLI du module sensor-relay (Rust).
//!
//! Subcommands :
//! - ``daemon`` : cœur asyncio (sans trames atelier) + API locale sur 127.0.0.1
//! - ``version`` : affiche la version
//! - ``doctor`` : diagnostic de l'installation
use std::path::PathBuf;
use std::sync::Arc;

use clap::{Parser, Subcommand};

use sensor_relay::{config, logging, paths};

/// Version de l'agent (package cargo).
fn agent_version() -> &'static str {
    env!("CARGO_PKG_VERSION")
}

#[derive(Parser)]
#[command(name = "sensor-relay", version = agent_version(), about = "Agent PC de capture EMG/IMU : collecte, contrôle local et relais vers la plateforme", arg_required_else_help = true)]
struct Cli {
    #[command(subcommand)]
    command: Command,
}

#[derive(Subcommand)]
enum Command {
    /// Démarre le daemon (cœur + API locale sur 127.0.0.1).
    Daemon(DaemonArgs),
    /// Affiche la version du module.
    Version,
    /// Diagnostique l'installation (code 0 si OK, 1 sinon).
    Doctor,
}

#[derive(clap::Args, Debug)]
struct DaemonArgs {
    /// Adaptateur du capteur (défaut : myoware — BLE, CoreBluetooth).
    /// `myox` = capteur maison sEMG 2 canaux + IMU (SENSOR-WIRE.md).
    /// Le synthétique n'est PAS disponible ici : seul le vrai capteur BLE
    /// est pris en charge en production.
    #[arg(long, default_value = "myoware")]
    adapter: String,
    /// Backend local simulé (port 8100) : force l'URL du backend.
    #[arg(long)]
    fake: bool,
    /// Port de l'API locale (défaut : configuration).
    #[arg(long)]
    port: Option<u16>,
    /// Jetons en fichier 0600 au lieu du trousseau (dev, sans keyring).
    #[arg(long = "insecure-file-store")]
    insecure_file_store: bool,
    /// Mode développement : sert la UI statique embarquée sur /ui/*.
    #[arg(long)]
    dev_mode: bool,
}

fn main() {
    let cli = Cli::parse();
    match cli.command {
        Command::Daemon(args) => run_daemon(args),
        Command::Version => print_version(),
        Command::Doctor => run_doctor(),
    }
}

// -- versions ─────────────────────────────────────────────────────────────────

fn print_version() {
    println!("sensor-relay {}", agent_version());
}

fn run_doctor() {
    let mut issues: Vec<String> = Vec::new();
    let mut warnings: Vec<String> = Vec::new();

    let settings = config::Settings::load();
    if let Err(e) = settings.validate() {
        issues.push(format!("configuration invalide : {e}"));
    }

    println!("sensor-relay {} — diagnostic", agent_version());
    println!("OS : {} ({})", std::env::consts::OS, std::env::consts::ARCH);

    let data = paths::data_dir();
    let config_dir = paths::config_dir();
    println!(
        "Chemins : données={} · configuration={}",
        data.display(),
        config_dir.display()
    );
    for (name, dir) in [("données", &data), ("configuration", &config_dir)] {
        if let Err(e) = std::fs::create_dir_all(dir) {
            issues.push(format!("dossier {name} non créable : {e}"));
        } else {
            use std::io::Write;
            let probe = dir.join(".probe");
            if let Err(e) = std::fs::File::create(&probe).and_then(|mut f| f.write_all(b"ok")) {
                issues.push(format!("dossier {name} non accessible en écriture : {e}"));
            } else {
                let _ = std::fs::remove_file(&probe);
            }
        }
    }

    println!("api_base_url : {}", settings.api_base_url);
    println!("block_duration_ms : {}", settings.block_duration_ms);
    println!("spool_max_mb : {}", settings.spool_max_mb);
    println!("control_port : {}", settings.control_port);
    println!("log_level : {}", settings.log_level);

    if config::Settings::load().autostart_enabled {
        warnings.push("autostart_enabled = true (non implémenté : no-op)".to_string());
    }

    for w in &warnings {
        eprintln!("⚠ {w}");
    }
    if !issues.is_empty() {
        for issue in &issues {
            eprintln!("✗ {issue}");
        }
        std::process::exit(1);
    }
    eprintln!("✓ installation opérationnelle");
}

// -- daemon ───────────────────────────────────────────────────────────────────

fn run_daemon(args: DaemonArgs) {
    let mut settings = config::Settings::load();
    if args.fake {
        settings.api_base_url = "http://127.0.0.1:8100".to_string();
    }
    if let Err(e) = settings.validate() {
        eprintln!("✗ Configuration invalide : {e}");
        std::process::exit(1);
    }

    let dev_mode = args.dev_mode || env_truthy("SENSOR_RELAY_DEV_MODE") || env_truthy("EMGAGENT_DEV_MODE");

    let log_dir = paths::log_dir();
    if let Err(e) = logging::init(&settings.log_level, &log_dir) {
        eprintln!("✗ Initialisation des logs impossible : {e}");
        std::process::exit(1);
    }
    if let Err(e) = paths::ensure_dirs() {
        eprintln!("✗ Dossiers de données impossibles à créer : {e}");
        std::process::exit(1);
    }

    let token = match load_or_create_token() {
        Ok(t) => t,
        Err(e) => {
            eprintln!("✗ Jeton de contrôle impossible à créer : {e}");
            std::process::exit(1);
        }
    };

    let adapter: std::sync::Arc<dyn sensor_relay::adapters::SensorAdapter> = match args.adapter.as_str() {
        "myoware" => std::sync::Arc::new(sensor_relay::ble::MyowareBleAdapter::new()),
        "myox" => std::sync::Arc::new(sensor_relay::adapters::EmgImuBleAdapter::new()),
        other => {
            eprintln!("✗ Adaptateur inconnu « {other} » (valides : myoware, myox).");
            std::process::exit(1);
        }
    };
    let adapters: Vec<std::sync::Arc<dyn sensor_relay::adapters::SensorAdapter>> = vec![adapter];

    let core = sensor_relay::core::AgentCore::new(settings.clone(), adapters, args.insecure_file_store);

    let rt = tokio::runtime::Builder::new_multi_thread()
        .enable_all()
        .worker_threads(4)
        .build()
        .expect("runtime tokio");

    let exit_code = rt.block_on(async {
        run_daemon_loop(args, settings, token, core, dev_mode).await
    });

    std::process::exit(exit_code);
}

async fn run_daemon_loop(
    args: DaemonArgs,
    settings: config::Settings,
    token: String,
    core: std::sync::Arc<sensor_relay::core::AgentCore>,
    dev_mode: bool,
) -> i32 {
    let state_dir = paths::data_dir();
    let rt_file = paths::daemon_json_path();
    let lock_path = state_dir.join("daemon.lock");

    // Instance unique.
    let _guard = match InstanceLock::acquire(&lock_path) {
        Ok(g) => g,
        Err(msg) => {
            eprintln!("✗ {msg}");
            return 1;
        }
    };

    // Écoute + fallback port libre.
    let preferred = args.port.unwrap_or(settings.control_port);
    let (listener, port) = match bind_listener(preferred).await {
        Ok(v) => v,
        Err(e) => {
            eprintln!("✗ Écoute impossible : {e}");
            return 1;
        }
    };

    // Fichier d'exécution (port réel, PID, démarrage).
    if let Err(e) = write_runtime(port, rt_file.clone()) {
        eprintln!("✗ Fichier d'exécution impossible : {e}");
        return 1;
    }
    tracing::info!(port = port, pid = std::process::id(), "daemon.started");

    let state = Arc::new(sensor_relay::api::AppState {
        core: core.clone(),
        token: token.clone(),
        dev_mode,
    });
    let app = sensor_relay::api::router(state);

    // Cœur : démarre le login/uploader/probe en arrière-plan.
    core.start().await;

    // Serve jusqu'au signal.
    let server = axum::serve(listener, app).with_graceful_shutdown(shutdown_signal());
    if let Err(e) = server.await {
        tracing::error!(error = %e, "daemon.serve_failed");
    }

    // Arrêt propre : le cœur ne termine jamais une séance, juste la suspend.
    core.shutdown().await;

    // Nettoyage.
    let _ = std::fs::remove_file(&rt_file);
    let _guard = _guard; // libéré ici
    tracing::info!("daemon.stopped");
    0
}

async fn shutdown_signal() {
    let ctrl_c = async {
        let _ = tokio::signal::ctrl_c().await;
    };
    #[cfg(unix)]
    let terminate = async {
        use tokio::signal::unix::{signal, SignalKind};
        if let Ok(mut sig) = signal(SignalKind::terminate()) {
            sig.recv().await;
        }
    };
    #[cfg(not(unix))]
    let terminate = std::future::pending::<()>();
    tokio::select! {
        _ = ctrl_c => {}
        _ = terminate => {}
    }
}

// -- helpers d'instance / runtime / token ─────────────────────────────────────

fn env_truthy(name: &str) -> bool {
    std::env::var(name)
        .map(|v| matches!(v.trim().to_lowercase().as_str(), "1" | "true" | "yes" | "on"))
        .unwrap_or(false)
}

fn pid_alive(pid: u32) -> bool {
    if pid == 0 {
        return false;
    }
    #[cfg(target_os = "linux")]
    {
        std::path::Path::new(&format!("/proc/{pid}")).exists()
    }
    #[cfg(target_os = "macos")]
    {
        // macOS : kill(pid, 0) → 0 = vivant, ESRCH = mort.
        unsafe { libc::kill(pid as libc::pid_t, 0) == 0 }
    }
    #[cfg(not(any(target_os = "linux", target_os = "macos")))]
    {
        // Windows (et autres) : fallback documenté.
        true
    }
}

struct InstanceLock {
    path: PathBuf,
}

impl InstanceLock {
    fn acquire(path: &std::path::Path) -> Result<Self, String> {
        loop {
            match std::fs::OpenOptions::new()
                .create_new(true)
                .write(true)
                .open(path)
            {
                Ok(mut file) => {
                    use std::io::Write;
                    let pid = std::process::id();
                    let _ = writeln!(file, "{pid}");
                    return Ok(Self { path: path.to_path_buf() });
                }
                Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {
                    let stale = match std::fs::read_to_string(path) {
                        Ok(content) => match content.trim().parse::<u32>() {
                            Ok(pid) => !pid_alive(pid),
                            Err(_) => true, // verrou illisible → stale
                        },
                        Err(_) => true,
                    };
                    if stale {
                        let _ = std::fs::remove_file(path);
                        continue;
                    }
                    return Err(format!(
                        "Un daemon est déjà en cours (verrou {}).",
                        path.display()
                    ));
                }
                Err(e) => return Err(format!("Verrou du daemon impossible : {e}")),
            }
        }
    }
}

impl Drop for InstanceLock {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.path);
    }
}

async fn bind_listener(preferred: u16) -> std::io::Result<(tokio::net::TcpListener, u16)> {
    match tokio::net::TcpListener::bind(("127.0.0.1", preferred)).await {
        Ok(listener) => Ok((listener, preferred)),
        Err(_) => {
            // Fallback : port libre (port préféré occupé).
            let listener = tokio::net::TcpListener::bind(("127.0.0.1", 0)).await?;
            let port = listener.local_addr()?.port();
            Ok((listener, port))
        }
    }
}

fn write_runtime(port: u16, path: PathBuf) -> std::io::Result<()> {
    let payload = serde_json::json!({
        "port": port,
        "pid": std::process::id(),
        "started_at": chrono::Utc::now().to_rfc3339(),
    });
    paths::write_private_file(&path, &format!("{payload}\n"))?;
    Ok(())
}

fn load_or_create_token() -> std::io::Result<String> {
    let path = paths::control_token_path();
    if let Ok(existing) = std::fs::read_to_string(&path) {
        let existing = existing.trim();
        if !existing.is_empty() {
            return Ok(existing.to_string());
        }
    }
    // 32 octets → 64 hexadécimaux.
    use rand::Rng;
    let mut bytes = [0u8; 32];
    rand::rngs::OsRng.fill(&mut bytes);
    let token = bytes.iter().map(|b| format!("{b:02x}")).collect::<String>();
    paths::write_private_file(&path, &token)?;
    Ok(token)
}

