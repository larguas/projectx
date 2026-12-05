//! Configuration du module : variables d'environnement `SENSOR_RELAY_*` (préfixe
//! historique `EMGAGENT_*`) + fichier TOML.
//!
//! Priorité (forte → faible) : variables d'environnement > fichier TOML >
//! valeurs par défaut. Aucun secret ici.
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Settings {
    /// URL racine de l'API backend.
    pub api_base_url: String,
    /// URL du frontend web (liens partagés) ; optionnel.
    pub web_base_url: Option<String>,
    /// Durée d'un bloc d'échantillons en millisecondes.
    pub block_duration_ms: u64,
    /// Taille maximale du spool local en Mo.
    pub spool_max_mb: u64,
    /// Niveau de log (TRACE/DEBUG/INFO/WARN/ERROR).
    pub log_level: String,
    /// Port de l'API de contrôle locale (127.0.0.1).
    pub control_port: u16,
    /// Démarrage automatique (réservé ; non implémenté).
    pub autostart_enabled: bool,
    /// Période du battement WebSocket `agent.status` (ms).
    /// Le backend décrédibilise les capteurs après 10 s sans battement.
    pub agent_heartbeat_ms: u64,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            api_base_url: "http://localhost:8000".to_string(),
            web_base_url: None,
            block_duration_ms: 200,
            spool_max_mb: 2048,
            log_level: "INFO".to_string(),
            control_port: 8420,
            autostart_enabled: false,
            agent_heartbeat_ms: 2000,
        }
    }
}

/// Version partielle utilisée pour la lecture du fichier TOML.
#[derive(Debug, Deserialize)]
struct FileSettings {
    api_base_url: Option<String>,
    web_base_url: Option<String>,
    block_duration_ms: Option<u64>,
    spool_max_mb: Option<u64>,
    log_level: Option<String>,
    control_port: Option<u16>,
    autostart_enabled: Option<bool>,
    agent_heartbeat_ms: Option<u64>,
}

fn read_config_file() -> Settings {
    let path = crate::paths::config_file_path();
    let content = match std::fs::read_to_string(&path) {
        Ok(c) => c,
        Err(_) => return Settings::default(),
    };
    // La table [sensor-relay] ou [emgagent] est prioritaire sur les clés racine.
    let doc: toml::Value = match content.parse() {
        Ok(v) => v,
        Err(_) => return Settings::default(),
    };
    let section = doc
        .get("sensor-relay")
        .or_else(|| doc.get("emgagent"))
        .or(Some(&doc))
        .unwrap();
    let file: FileSettings = match toml::Value::Table(section.as_table().cloned().unwrap_or_default()).try_into() {
        Ok(v) => v,
        Err(_) => return Settings::default(),
    };
    let mut s = Settings::default();
    if let Some(v) = file.api_base_url {
        s.api_base_url = v;
    }
    if let Some(v) = file.web_base_url {
        s.web_base_url = Some(v);
    }
    if let Some(v) = file.block_duration_ms {
        s.block_duration_ms = v;
    }
    if let Some(v) = file.spool_max_mb {
        s.spool_max_mb = v;
    }
    if let Some(v) = file.log_level {
        s.log_level = v.to_uppercase();
    }
    if let Some(v) = file.control_port {
        s.control_port = v;
    }
    if let Some(v) = file.autostart_enabled {
        s.autostart_enabled = v;
    }
    if let Some(v) = file.agent_heartbeat_ms {
        s.agent_heartbeat_ms = v;
    }
    s
}

fn env_var(names: &[&str]) -> Option<String> {
    for n in names {
        if let Some(v) = std::env::var(n).ok().filter(|v| !v.is_empty()) {
            return Some(v);
        }
    }
    None
}

impl Settings {
    /// Charge la configuration : env > TOML > défauts.
    pub fn load() -> Settings {
        let mut s = read_config_file();
        if let Some(v) = env_var(&["SENSOR_RELAY_API_BASE_URL", "EMGAGENT_API_BASE_URL"]) {
            s.api_base_url = v;
        }
        if let Some(v) = env_var(&["SENSOR_RELAY_WEB_BASE_URL", "EMGAGENT_WEB_BASE_URL"]) {
            s.web_base_url = Some(v);
        }
        if let Some(v) = env_var(&["SENSOR_RELAY_BLOCK_DURATION_MS", "EMGAGENT_BLOCK_DURATION_MS"]) {
            if let Ok(n) = v.parse::<u64>() {
                if n > 0 {
                    s.block_duration_ms = n;
                }
            }
        }
        if let Some(v) = env_var(&["SENSOR_RELAY_SPOOL_MAX_MB", "EMGAGENT_SPOOL_MAX_MB"]) {
            if let Ok(n) = v.parse::<u64>() {
                if n > 0 {
                    s.spool_max_mb = n;
                }
            }
        }
        if let Some(v) = env_var(&["SENSOR_RELAY_LOG_LEVEL", "EMGAGENT_LOG_LEVEL"]) {
            s.log_level = v.to_uppercase();
        }
        if let Some(v) = env_var(&["SENSOR_RELAY_CONTROL_PORT", "EMGAGENT_CONTROL_PORT"]) {
            if let Ok(n) = v.parse::<u16>() {
                if n > 0 {
                    s.control_port = n;
                }
            }
        }
        if let Some(v) = env_var(&["SENSOR_RELAY_AGENT_HEARTBEAT_MS", "EMGAGENT_AGENT_HEARTBEAT_MS"]) {
            if let Ok(n) = v.parse::<u64>() {
                if n >= 250 {
                    s.agent_heartbeat_ms = n;
                }
            }
        }
        s
    }

    /// Valide la configuration (bornes). Une config cassée doit être visible.
    pub fn validate(&self) -> Result<(), String> {
        let url = self.api_base_url.trim();
        if url.is_empty() {
            return Err("api_base_url vide".to_string());
        }
        if !url.starts_with("http://") && !url.starts_with("https://") {
            return Err(format!("api_base_url doit commencer par http:// ou https:// ({url:?})"));
        }
        if self.block_duration_ms == 0 {
            return Err("block_duration_ms doit être > 0".to_string());
        }
        if self.spool_max_mb == 0 {
            return Err("spool_max_mb doit être > 0".to_string());
        }
        if self.control_port == 0 {
            return Err("control_port doit être entre 1 et 65535".to_string());
        }
        if self.agent_heartbeat_ms < 250 {
            return Err("agent_heartbeat_ms doit être >= 250".to_string());
        }
        if !["TRACE", "DEBUG", "INFO", "WARN", "ERROR", "CRITICAL"].contains(&self.log_level.as_str()) {
            return Err(format!("log_level invalide ({:?})", self.log_level));
        }
        Ok(())
    }

    /// Enregistre la configuration (table `[emgagent]` prioritaire, racine en
    /// secours).
    pub fn save(&self) -> std::io::Result<()> {
        let mut body = String::from("[emgagent]\n");
        body.push_str(&format!("api_base_url = {:?}\n", self.api_base_url));
        if let Some(w) = &self.web_base_url {
            body.push_str(&format!("web_base_url = {:?}\n", w));
        }
        body.push_str(&format!("block_duration_ms = {}\n", self.block_duration_ms));
        body.push_str(&format!("spool_max_mb = {}\n", self.spool_max_mb));
        body.push_str(&format!("log_level = {:?}\n", self.log_level));
        body.push_str(&format!("control_port = {}\n", self.control_port));
        body.push_str(&format!("autostart_enabled = {}\n", self.autostart_enabled));
        body.push_str(&format!("agent_heartbeat_ms = {}\n", self.agent_heartbeat_ms));
        std::fs::create_dir_all(crate::paths::config_dir())?;
        std::fs::write(crate::paths::config_file_path(), body)
    }
}

/// Normalise l'URL backend : supprime le slash final.
pub fn normalize_base_url(url: &str) -> String {
    url.trim_end_matches('/').to_string()
}
