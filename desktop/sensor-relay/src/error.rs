//! Types d'erreurs partagés.
use thiserror::Error;

/// Erreur de contrôle local (→ HTTP 4xx avec message affichable).
#[derive(Debug, Error)]
pub enum ControlError {
    #[error("Session déjà active")]
    SessionAlreadyActive,
    #[error("Aucune séance active")]
    NoActiveSession,
    #[error("Capteur introuvable : {0}")]
    SensorNotFound(String),
    #[error("Préparation refusée : {0}")]
    Preparation(String),
    /// Erreur de domaine ; le message monte jusqu'à l'utilisateur.
    #[error("{0}")]
    BadRequest(String),
}

impl ControlError {
    pub fn status(&self) -> u16 {
        match self {
            ControlError::SessionAlreadyActive => 409,
            ControlError::NoActiveSession => 409,
            ControlError::SensorNotFound(_) => 404,
            ControlError::Preparation(_) => 422,
            ControlError::BadRequest(_) => 400,
        }
    }
}

/// Erreur de backend (→ HTTP 502 avec le message affichable).
#[derive(Debug, Error)]
pub enum BackendError {
    #[error("backend indisponible : {0}")]
    Unreachable(String),
    #[error("authentification requise (401) : {0}")]
    AuthRequired(String),
    #[error("interdit (403) : {0}")]
    Forbidden(String),
    #[error("introuvable (404) : {0}")]
    NotFound(String),
    #[error("conflit (409) : {0}")]
    Conflict(String),
    #[error("validation refusée (400) : {0}")]
    ValidationFailed(String),
    #[error("limite de débit (429) : {0}")]
    RateLimited(String),
    #[error("serveur backend ({status}) : {message}")]
    Server { status: u16, message: String },
    #[error("réponse backend incompatible : {0}")]
    Incompatible(String),
    #[error("protocole refusé (426) : {message}")]
    ProtocolTooOld { message: String, upgrade_url: Option<String> },
}

impl BackendError {
    pub fn status(&self) -> u16 {
        502 // le détail est logué ; le SPA n'affiche que le message
    }

    pub fn user_message(&self) -> String {
        // Préserve le message affichable (les erreurs backend sont des
        // messages lisibles, parfois traduits).
        self.to_string()
    }
}
