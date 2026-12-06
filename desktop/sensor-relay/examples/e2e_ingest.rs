//! Harnais E2E « de bout en bout » : outbox SQLite → `Uploader` réel → backend réel.
//!
//! Outil de diagnostic manuel (pas un test unitaire) : il rejoue la chaîne
//! complète d'envoi d'un bloc — write-before-send dans l'outbox, bornes de lot
//! issues de `/protocol/`, `POST /sessions/{id}/data/` (gzip), classement des
//! rejets — contre un backend Django lancé en local. Il survit au TTL de 5 min
//! du jeton d'accès (refresh 401) et peut drainer un backlog de séance terminée.
//!
//! ```sh
//! cargo run --example e2e_ingest -- \
//!   --backend http://127.0.0.1:8000 \
//!   --session <pk séance recording> --device <pk appareil> \
//!   --minutes 8 [--dead-session <pk séance terminée>]
//! ```
//!
//! Lecture du résultat : `acked` doit croître CONTINUËMENT (y compris après
//! ~300 s, moment où le jeton d'accès expire : le premier 401 déclenche le
//! refresh puis la reprise). Un `acked` qui plafonne = signe du gel diagnostiqué
//! sur l'ancien binaire (lots de 50 → `400 too_many_blocks`).
use std::sync::Arc;
use std::sync::Mutex;
use std::time::Instant;

use clap::Parser;
use sensor_relay::auth::{AuthSession, TokenPair, TokenStore};
use sensor_relay::backend::BackendClient;
use sensor_relay::outbox::OutboxStore;
use sensor_relay::uploader::Uploader;

#[derive(Parser)]
#[command(about = "E2E outbox → uploader → backend réel")]
struct Args {
    /// Origine du backend (le client ajoute `/api/v1`, ex. `http://127.0.0.1:8000`).
    #[arg(long, default_value = "http://127.0.0.1:8000")]
    backend: String,
    /// Séance au statut `recording` qui reçoit le flux.
    #[arg(long)]
    session: String,
    /// Appareil rattaché à la séance (les blocs portent ce `device_id`).
    #[arg(long, default_value = "b4c256b0-3319-4f8c-88f8-e2f2c5db1ada")]
    device: String,
    #[arg(long, default_value = "athlete@demo.local")]
    email: String,
    #[arg(long, default_value = "Demo-Sportif-2026")]
    password: String,
    /// Durée du flux simulé (minutes) — passer ≥ 6 pour croiser le TTL 5 min.
    #[arg(long, default_value_t = 8)]
    minutes: u64,
    /// Blocs ingérés dans l'outbox par seconde.
    #[arg(long, default_value_t = 2)]
    feed_per_sec: u64,
    /// Séance TERMINÉE optionnelle : y verser un backlog pour prouver le
    /// drainage (rejet permanent, plus de réessai infini).
    #[arg(long)]
    dead_session: Option<String>,
    /// Échantillons par bloc (canal unique `ch_01`).
    #[arg(long, default_value_t = 250)]
    samples: i64,
    /// Fréquence annoncée par les blocs.
    #[arg(long, default_value_t = 250.0)]
    sample_rate: f64,
}

/// Connexion simple pour semer la paire de jetons (l'auth « device code » du
/// daemon n'est pas le sujet de ce harnais).
async fn login(base: &str, email: &str, password: &str) -> anyhow::Result<TokenPair> {
    let client = reqwest::Client::new();
    let value: serde_json::Value = client
        .post(format!("{base}/api/v1/auth/login/"))
        .json(&serde_json::json!({ "email": email, "password": password }))
        .send()
        .await?
        .error_for_status()?
        .json()
        .await?;
    Ok(TokenPair {
        access: value["access"].as_str().unwrap_or_default().to_string(),
        refresh: value["refresh"].as_str().unwrap_or_default().to_string(),
    })
}

/// Un bloc wire gzippté (le format que l'outbox stocke et l'uploader transmet).
fn wire_block(session: &str, device: &str, seq: i64, acquired: &str, samples: i64, rate: f64) -> Vec<u8> {
    let pts: Vec<f64> = (0..samples)
        .map(|i| (seq as f64 * 3.0 + i as f64 * 0.05).sin() * 10.0)
        .collect();
    let block = serde_json::json!({
        "protocol_version": "1.0",
        "session_id": session,
        "device_id": device,
        "sequence_number": seq,
        "acquisition_timestamp": acquired,
        "client_sent_at": acquired,
        "sample_rate": rate,
        "data_type": "emg_raw",
        "channels": [{ "channel_id": "ch_01", "units": "mV", "samples": pts }],
    });
    use flate2::write::GzEncoder;
    use flate2::Compression;
    use std::io::Write;
    let mut enc = GzEncoder::new(Vec::new(), Compression::fast());
    enc.write_all(serde_json::to_string(&block).unwrap().as_bytes()).unwrap();
    enc.finish().unwrap()
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "info,sensor_relay=info".into()),
        )
        .init();
    let args = Args::parse();

    // --- Auth : jetons du compte de démo, stockés comme le ferait le daemon.
    let pair = login(&args.backend, &args.email, &args.password).await?;
    let store = TokenStore::new(&args.backend, true);
    store.store(&pair).map_err(|e| anyhow::anyhow!("store jetons: {e}"))?;
    let auth = Arc::new(Mutex::new(AuthSession::new(store)));
    let client = Arc::new(BackendClient::new(&args.backend, auth.clone()));

    // --- Bornes de lot issues du backend (comme le démarrage du daemon).
    let protocol = client.protocol().await?;
    let uploader = Arc::new(Uploader::new(client.clone(), Arc::new(OutboxStore::new(
        std::env::temp_dir().join(format!("e2e_ingest_{}.sqlite", std::process::id())),
        512,
    ))));
    uploader.set_max_blocks(protocol.max_blocks_per_request as usize);
    println!(
        "→ protocol: max_blocks_per_request={} max_samples_per_block={}",
        protocol.max_blocks_per_request, protocol.max_samples_per_block
    );

    // --- Flux simulé dans l'outbox + pompage de l'uploader réel.
    let outbox = uploader.outbox.clone();
    let started = Instant::now();
    let deadline = std::time::Duration::from_secs(args.minutes * 60);
    let mut seq: i64 = 5000;
    let mut fed: u64 = 0;
    let mut acked: u64 = 0;
    let base = chrono::Utc::now() - chrono::Duration::seconds(60);
    let step = chrono::Duration::milliseconds((1000 / args.feed_per_sec.max(1)) as i64);
    let mut ttl_marked = false;

    while started.elapsed() < deadline {
        // N blocs/s dans l'outbox (write-before-send).
        for _ in 0..args.feed_per_sec {
            let acquired = (base + step * fed as i32).to_rfc3339_opts(chrono::SecondsFormat::Millis, true);
            let gz = wire_block(&args.session, &args.device, seq, &acquired, args.samples, args.sample_rate);
            outbox
                .enqueue(&args.session, &args.device, "emg_raw", seq, &gz, args.samples)
                .map_err(|e| anyhow::anyhow!("enqueue: {e:?}"))?;
            seq += 1;
            fed += 1;
        }
        // Un passage d'envoi (réclame ≤ max_blocks, groupe, POSTe).
        let result = uploader.pump_session(&args.session).await;
        acked += result.acked as u64;

        let elapsed = started.elapsed().as_secs();
        if !ttl_marked && elapsed >= 300 {
            ttl_marked = true;
            println!("---- t+300 s : le jeton d'accès (TTL 5 min) est expiré — le prochain envoi doit refresh ----");
        }
        if elapsed % 15 == 0 && elapsed > 0 {
            let stats = outbox.pending_stats(Some(&args.session)).map_err(|e| anyhow::anyhow!("{e}"))?;
            println!(
                "t+{:>4}s fed={fed} acked={acked} outbox={stats:?} dernier_passage={result:?}",
                elapsed
            );
        }
        tokio::time::sleep(std::time::Duration::from_millis(1000 / args.feed_per_sec.max(1))).await;
    }

    // --- Drainage d'un backlog de séance terminée (rejet permanent attendu).
    if let Some(dead) = &args.dead_session {
        for i in 0..25_i64 {
            let acquired = (base + step * i as i32).to_rfc3339_opts(chrono::SecondsFormat::Millis, true);
            let gz = wire_block(dead, &args.device, 9000 + i, &acquired, args.samples, args.sample_rate);
            outbox.enqueue(dead, &args.device, "emg_raw", 9000 + i, &gz, args.samples)?;
        }
        // Un passage = un lot (≤ borne backend) : on repompe jusqu'à drainage.
        let mut result = uploader.pump_session(dead).await;
        for _ in 0..5 {
            let pending = outbox
                .pending_stats(Some(dead))
                .map(|s| s.pending_blocks as i64)
                .unwrap_or(0);
            if pending == 0 {
                break;
            }
            let more = uploader.pump_session(dead).await;
            result.acked += more.acked;
            result.rejected_permanent += more.rejected_permanent;
            result.transient_retries += more.transient_retries;
        }
        let stats = outbox.pending_stats(Some(dead)).map_err(|e| anyhow::anyhow!("{e}"))?;
        println!("backlog séance terminée : cumul={result:?} après={stats:?}");
        println!(
            "→ attendu : rejected_permanent=25 et pending=0 (plus de réessai infini)"
        );
    }

    let stats = outbox.pending_stats(Some(&args.session)).map_err(|e| anyhow::anyhow!("{e}"))?;
    println!("FIN fed={fed} acked={acked} outbox={stats:?}");
    Ok(())
}