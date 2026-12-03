//! Bus d'événements de séance (pub/sub en mémoire, historique borné).
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use tokio::sync::broadcast;

/// Familles d'événements émis par l'orchestration de séance.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SessionEventKind {
    StateChanged,
    Quality,
    SensorConnected,
    SensorDisconnected,
    UploadProgress,
    Alert,
    MarkerAdded,
    DecisionRequired,
}

impl std::fmt::Display for SessionEventKind {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        let s = serde_json::to_value(self).unwrap().as_str().unwrap_or("alert").to_string();
        write!(f, "{s}")
    }
}

/// Un événement de séance horodaté (UTC).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SessionEvent {
    pub kind: SessionEventKind,
    pub session_id: Option<String>,
    pub at: DateTime<Utc>,
    pub payload: serde_json::Value,
}

impl SessionEvent {
    pub fn to_json(&self) -> serde_json::Value {
        serde_json::json!({
            "kind": self.kind.to_string(),
            "session_id": self.session_id,
            "at": self.at.to_rfc3339_opts(chrono::SecondsFormat::Millis, true),
            "payload": self.payload,
        })
    }
}

/// Bus de diffusion : chaque abonné reçoit une copie de chaque événement.
pub struct EventBus {
    tx: broadcast::Sender<SessionEvent>,
    history: std::sync::Mutex<std::collections::VecDeque<SessionEvent>>,
    history_maxlen: usize,
}

impl EventBus {
    pub fn new(history_maxlen: usize) -> Self {
        let (tx, _) = broadcast::channel(1024);
        Self {
            tx,
            history: std::sync::Mutex::new(std::collections::VecDeque::new()),
            history_maxlen,
        }
    }

    pub fn subscribe(&self) -> broadcast::Receiver<SessionEvent> {
        self.tx.subscribe()
    }

    pub fn publish(&self, kind: SessionEventKind, session_id: Option<&str>, payload: serde_json::Value) -> SessionEvent {
        let event = SessionEvent {
            kind,
            session_id: session_id.map(|s| s.to_string()),
            at: Utc::now(),
            payload,
        };
        {
            let mut history = self.history.lock().unwrap();
            history.push_back(event.clone());
            while history.len() > self.history_maxlen {
                history.pop_front();
            }
        }
        // Non bloquant : les abonnés lents perdent les événements.
        let _ = self.tx.send(event.clone());
        event
    }

    /// Historique récent (automutex).
    pub fn history(&self, max: usize) -> Vec<SessionEvent> {
        let history = self.history.lock().unwrap();
        let len = history.len();
        let start = len.saturating_sub(max);
        history.iter().skip(start).cloned().collect()
    }

    pub fn history_json(&self, max: usize) -> Vec<serde_json::Value> {
        self.history(max).iter().map(|e| e.to_json()).collect()
    }
}

impl Default for EventBus {
    fn default() -> Self {
        Self::new(1024)
    }
}
