//! Logs structurés JSON (fichier) + console lisible. Aucun échantillon,
//! aucun jeton, aucune en-tête d'autorisation ne doit jamais y figurer.
use std::path::PathBuf;
use tracing_subscriber::{fmt, prelude::*, EnvFilter};

/// Initialise le système de logs ; retourne le chemin du fichier JSON.
pub fn init(level: &str, log_dir: &PathBuf) -> anyhow::Result<()> {
    std::fs::create_dir_all(log_dir)?;
    let file = log_dir.join("sensor-relay.log");
    let file_appender = tracing_appender::rolling::never(file.parent().unwrap().to_path_buf(), file.file_name().unwrap());
    let (writer, _guard) = tracing_appender::non_blocking(file_appender);
    // Le guard doit vivre autant que l'application : on le perd volontairement
    // (les writes sont fflushés en fin de boucle via tracing par défaut).
    Box::leak(Box::new(_guard));

    let filter = EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new(level.to_lowercase()));

    let fmt_layer = fmt::layer()
        .compact()
        .with_writer(std::io::stderr)
        .with_filter(filter.clone());

    let json_layer = tracing_subscriber::fmt::layer()
        .json()
        .with_writer(writer)
        .with_filter(filter);

    tracing_subscriber::registry()
        .with(fmt_layer)
        .with(json_layer)
        .init();
    Ok(())
}

/// Redacte une chaîne qui pourrait contenir un jeton (defense-in-depth) :
/// toute occurrence `Authorization: Bearer ...` est mutée.
pub fn mask_sensitive(text: &str) -> String {
    let lower = text.to_lowercase();
    if lower.contains("authorization") || lower.contains("bearer") || lower.contains("token") {
        return "[redacted]".to_string();
    }
    text.to_string()
}
