//! Client WebSocket du relay vers le backend (P19).
//!
//! Le relay INITIE la connexion — jamais l'inverse — et initie tout le trafic :
//!
//! - `agent.register` au (re)connect — `relay_label` + `devices`
//!   (`device_id` + `identifier` pour chaque capteur connecté synchrone) ;
//! - `agent.status` périodique (battement, défaut 2 s — configurable) —
//!   `devices[]` (connected, battery_level, quality, acquisition_state,
//!   session_id) + `session` ;
//! - attente et gestion des commandes `session.start|pause|resume|stop`
//!   (via le channel-layer `/ws/agent/`), suivies d'`agent.ack` ;
//! - reconnexion bornée en cas de coupure (backoff 1 s → 30 s borné).
//!
//! Le relay n'est JAMAIS détenu par le backend : il ne fait que répondre
//! avec une action matérielle (acquisition) et ses battements. Le battement
//! et l'enregistrement continuent de s'émettre même pendant le traitement
//! d'une commande (la commande tourne dans sa propre tâche).
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Duration;

use tokio::sync::mpsc;
use tokio_tungstenite::tungstenite::Message;
use futures::{SinkExt, StreamExt};

use crate::core::AgentCore;

/// Signes envoyés à la boucle WS par le cœur (ex. enregistrement forcé).
pub enum AgentWsSignal {
    /// Renvoyer le message `agent.register` (capteur connecté).
    Register,
}

/// Extrait la base de URL `ws`/`wss` d'une `api_base_url` http(s).
pub fn ws_url_for(api_base_url: &str) -> String {
    let s = api_base_url.trim().trim_end_matches('/');
    if s.starts_with("https://") {
        format!("wss://{}/ws/agent/", &s["https://".len()..])
    } else if s.starts_with("http://") {
        format!("ws://{}/ws/agent/", &s["http://".len()..])
    } else {
        // Format inattendu : ne rien créer de douteux.
        format!("ws://{}/ws/agent/", s)
    }
}

/// Boucle principale. Retourne à la sortie du `stop` flag.
pub async fn run(
    core: Arc<AgentCore>,
    stop: Arc<AtomicBool>,
    mut signals: mpsc::Receiver<AgentWsSignal>,
) {
    let mut backoff = Duration::from_secs(1);
    loop {
        if stop.load(Ordering::SeqCst) {
            return;
        }
        let logged_in = core.auth_logged_in();
        if !logged_in {
            // Pas d'authentification : attendre la connexion/déconnexion.
            tokio::time::sleep(Duration::from_secs(10)).await;
            continue;
        }
        // Refresh proactif si le token expire bientôt.
        let _ = core.refresh_access_token().await;
        let Some(token) = core.ws_access_token() else {
            tokio::time::sleep(Duration::from_secs(10)).await;
            continue;
        };
        let url = core.ws_url();
        match connect_once(core.clone(), &url, &token, stop.clone(), &mut signals).await {
            Ok(()) => {
                // Connexion propre (ou fermeture propre) : repartir vite.
                backoff = Duration::from_secs(1);
            }
            Err(e) => {
                tracing::warn!(error = %e, "agent_ws.connexion_echec");
                // Rafraîchit le jeton avant de réessayer (rotation).
                let _ = core.refresh_access_token().await;
            }
        }
        if stop.load(Ordering::SeqCst) {
            return;
        }
        tokio::time::sleep(backoff).await;
        backoff = (backoff * 2).min(Duration::from_secs(30));
    }
}

/// Envoie un message texte via la file d'écriture du writer (non bloquant).
async fn send_text(writer: &mpsc::Sender<Message>, value: serde_json::Value) {
    if let Ok(text) = serde_json::to_string(&value) {
        let _ = writer.send(Message::Text(text.into())).await;
    }
}

/// Une connexion réelle (connexion → messages → fermeture).
async fn connect_once(
    core: Arc<AgentCore>,
    url: &str,
    token: &str,
    stop: Arc<AtomicBool>,
    signals: &mut mpsc::Receiver<AgentWsSignal>,
) -> Result<(), String> {
    let full_url = format!("{url}?token={token}");
    let (ws, _resp) = tokio_tungstenite::connect_async(full_url.as_str())
        .await
        .map_err(|e| format!("connect: {e}"))?;
    let (mut write, mut read) = ws.split();

    // Une seule tâche écrit le socket ; tous les émetteurs utilisent la file.
    let (write_tx, mut write_rx) = mpsc::channel::<Message>(128);
    let writer_task = tokio::spawn(async move {
        while let Some(msg) = write_rx.recv().await {
            if write.send(msg).await.is_err() {
                return;
            }
        }
    });

    // Tâches de commande en cours (pour avorter proprement à la fermeture).
    let pending: Arc<std::sync::Mutex<Vec<tokio::task::JoinHandle<()>>>> =
        Arc::new(std::sync::Mutex::new(Vec::new()));

    // Enregistrement immédiat (le backend enregistre les capteurs à chaque
    // battements aussi — le register FORCE le re-enregistrement).
    send_text(&write_tx, core.build_register_message()).await;

    let heartbeat = core.heartbeat_interval();
    let mut interval = tokio::time::interval(heartbeat);
    interval.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);

    let mut result = Ok(());
    loop {
        tokio::select! {
            msg = read.next() => {
                match msg {
                    Some(Ok(Message::Text(text))) => {
                        let core = core.clone();
                        let write_tx = write_tx.clone();
                        let pending = pending.clone();
                        let handle = tokio::spawn(async move {
                            handle_text(core, write_tx, text.as_str()).await;
                        });
                        pending.lock().unwrap().push(handle);
                    }
                    Some(Ok(Message::Close(_))) => {
                        result = Err("connexion fermée par le backend".to_string());
                        break;
                    }
                    Some(Ok(_)) => {} // pong/ping ignorés
                    Some(Err(e)) => {
                        result = Err(e.to_string());
                        break;
                    }
                    None => {
                        result = Err("connexion interrompue".to_string());
                        break;
                    }
                }
            }
            _ = interval.tick() => {
                // Prune les tâches de commande terminées (liste bornée).
                {
                    let mut ps = pending.lock().unwrap();
                    ps.retain(|h| !h.is_finished());
                }
                send_text(&write_tx, core.build_status_message()).await;
            }
            Some(signal) = signals.recv() => {
                match signal {
                    AgentWsSignal::Register => {
                        send_text(&write_tx, core.build_register_message()).await;
                    }
                }
            }
        }
        if stop.load(Ordering::SeqCst) {
            break;
        }
    }

    // Nettoyage : avorte les commandes en cours, puis ferme la file d'écriture.
    {
        let mut ps = pending.lock().unwrap();
        for handle in ps.drain(..) {
            handle.abort();
        }
    }
    drop(write_tx);
    let _ = writer_task.await;
    result
}

/// Traite un message texte entrant (commandes `session.*`) dans sa propre tâche.
async fn handle_text(core: Arc<AgentCore>, writer: mpsc::Sender<Message>, text: &str) {
    let Ok(msg) = serde_json::from_str::<serde_json::Value>(text) else { return };
    let event_type = msg.get("type").and_then(|t| t.as_str()).unwrap_or("").to_string();
    let session_id = msg.get("session_id").and_then(|s| s.as_str()).unwrap_or("").to_string();
    let device_id = msg.get("device_id").and_then(|d| d.as_str()).map(|s| s.to_string());
    let reason = msg.get("reason").and_then(|r| r.as_str()).map(|s| s.to_string());

    if event_type == "ping" {
        send_text(&writer, serde_json::json!({"type": "pong"})).await;
        return;
    }

    let (ok, payload) = match event_type.as_str() {
        "session.start" => match core.start_acquisition(&session_id, device_id.as_deref()).await {
            Ok(()) => (true, serde_json::json!({"ok": true})),
            Err(e) => (false, serde_json::json!({"ok": false, "error": e})),
        },
        "session.pause" => match core.pause_acquisition(&session_id).await {
            Ok(()) => (true, serde_json::json!({"ok": true, "state": "paused"})),
            Err(e) => (false, serde_json::json!({"ok": false, "error": e})),
        },
        "session.resume" => match core.resume_acquisition(&session_id).await {
            Ok(()) => (true, serde_json::json!({"ok": true, "state": "recording"})),
            Err(e) => (false, serde_json::json!({"ok": false, "error": e})),
        },
        "session.stop" => {
            match core.stop_acquisition(&session_id, reason.as_deref()).await {
                Ok(outcome) => (
                    true,
                    serde_json::json!({"ok": true, "pending_blocks": outcome.pending_blocks, "state": "idle"}),
                ),
                Err(e) => (false, serde_json::json!({"ok": false, "error": e})),
            }
        }
        _ => return, // type inconnu — ignoré silencieusement
    };

    // Le backend lit `event` + `session_id` au niveau racine et `pending_blocks`
    // au niveau racine pour `session.stop`.
    let mut ack = serde_json::json!({
        "type": "agent.ack",
        "event": event_type,
        "session_id": session_id,
        "ok": ok,
    });
    if let Some(obj) = payload.as_object() {
        if let Some(pb) = obj.get("pending_blocks") {
            ack["pending_blocks"] = pb.clone();
        }
        if let Some(state) = obj.get("state") {
            ack["state"] = state.clone();
        }
        if let Some(err) = obj.get("error") {
            ack["error"] = err.clone();
        }
    }
    send_text(&writer, ack).await;
}
