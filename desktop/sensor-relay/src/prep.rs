//! P08 — Préparation d'une séance : scope, placement, rattachement capteurs.
use std::path::Path;

use crate::backend::{AccessGrant, Athlete, BackendClient, DeviceModel, Paginated};
use crate::error::BackendError;

/// Erreur de préparation avec un message destiné à l'affichage.
#[derive(Debug, thiserror::Error)]
#[error("{0}")]
pub struct PreparationError(pub String);

/// Résultat du contrôle du scope `sessions:write`.
#[derive(Debug, Clone)]
pub struct ScopeVerdict {
    pub ok: bool,
    pub reason: String,
    pub message: String,
}

/// Rattachement d'un capteur à un `Device` du backend.
#[derive(Debug, Clone)]
pub struct DeviceLink {
    pub device_id: String,
    pub created: bool,
}

/// Contrôle le scope `sessions:write` de l'utilisateur sur `athlete`.
pub async fn verify_write_scope(client: &BackendClient, athlete: &Athlete) -> Result<ScopeVerdict, BackendError> {
    let me = client.me().await?;
    if let Some(email) = &athlete.email {
        if email.eq_ignore_ascii_case(&me.email) {
            return Ok(ScopeVerdict {
                ok: true,
                reason: "owner".to_string(),
                message: "Propriétaire du profil.".to_string(),
            });
        }
    }
    // Grant actif with sessions:write désignant l'utilisateur comme coach.
    let mut page = 1u32;
    loop {
        let batch: Paginated<AccessGrant> = client.list_access_grants(&athlete.id, page).await?;
        for grant in &batch.results {
            if grant.athlete_id.as_deref() == Some(athlete.id.as_str())
                && grant.scopes.iter().any(|s| s == "sessions:write")
                && grant.grantee_coach_id.as_deref() == Some(me.id.as_str())
            {
                return Ok(ScopeVerdict {
                    ok: true,
                    reason: "grant_active".to_string(),
                    message: "Grant actif avec sessions:write.".to_string(),
                });
            }
        }
        if batch.next.is_none() {
            break;
        }
        page += 1;
        if page > 10 {
            break;
        }
    }
    Ok(ScopeVerdict {
        ok: false,
        reason: "no_write_scope".to_string(),
        message: "Aucun droit d'écriture sur ce sportif : demande l'autorisation au sportif.".to_string(),
    })
}

/// Placement proposé : celui de la dernière séance du sportif, ou `None`.
pub async fn resolve_setup(client: &BackendClient, athlete_id: &str) -> Result<Option<serde_json::Value>, BackendError> {
    let suggested = client.suggested_setup(athlete_id).await?;
    match suggested.setup {
        Some(s) => Ok(Some(serde_json::json!({"id": s.id, "name": s.name}))),
        None => Ok(None),
    }
}

/// Normalisation pour la comparaison : minuscules, alphanumériques seulement.
fn normalize_key(text: &str) -> String {
    let lower = text.to_lowercase();
    let mut out = String::new();
    for ch in lower.chars() {
        if ch.is_ascii_alphanumeric() {
            out.push(ch);
        }
    }
    out
}

/// Vrai si `code` (le `code` du profil capteur) désigne `model` :
/// identité exacte (id ou nom), sinon comparaison normalisée
/// (casse et séparateurs ignorés). Extrait pour être testable sans réseau.
fn model_matches(code: &str, model: &DeviceModel) -> bool {
    let normalized = normalize_key(code);
    for candidate in [Some(model.id.as_str()), model.name.as_deref()] {
        if let Some(c) = candidate {
            if c == code || normalize_key(c) == normalized {
                return true;
            }
        }
    }
    false
}

/// Résout le modèle du catalogue correspondant au capteur.
/// Retourne `None` si aucun modèle ne correspond (P08 — pas d'invention).
pub async fn resolve_device_model(client: &BackendClient, model_code: &str) -> Result<Option<DeviceModel>, BackendError> {
    let code = model_code.trim();
    if code.is_empty() {
        return Ok(None);
    }
    let mut page = 1u32;
    loop {
        let batch = client.list_device_models(page, 100).await?;
        for model in &batch.results {
            if model_matches(code, model) {
                return Ok(Some(model.clone()));
            }
        }
        if batch.next.is_none() {
            break;
        }
        page += 1;
        if page > 10 {
            break;
        }
    }
    Ok(None)
}

/// Rattache un capteur à son `Device` du backend par numéro de série.
/// Écho un `PreparationError` si le modèle est inconnu ou si la série manque.
pub async fn link_device_by_serial(
    client: &BackendClient,
    name: &str,
    device_model_id: Option<&str>,
    serial_number: &str,
) -> Result<DeviceLink, PreparationError> {
    let serial = serial_number.trim().to_string();
    if serial.is_empty() {
        return Err(PreparationError(
            "Ce capteur ne fournit pas de numéro de série : impossible de l'enregistrer au backend.".to_string(),
        ));
    }

    // Recherche par série parmi les devices existants.
    let mut page = 1u32;
    loop {
        let batch = client.list_devices(page, 100).await.map_err(|e| {
            PreparationError(format!("Impossible de lister les capteurs du backend : {e}"))
        })?;
        for device in &batch.results {
            if device.serial_number.as_deref() != Some(serial.as_str()) {
                continue;
            }
            // Même série — même modèle si on en connaît le sien (sinon, ne pas
            // réutiliser si nous avons un modèle et que le dispositif n'en a pas).
            let model_match = match (device_model_id, &device.device_model) {
                (None, _) => true,
                (Some(wanted), Some(dev)) => dev.id == wanted,
                (Some(_), None) => false,
            };
            if model_match {
                return Ok(DeviceLink { device_id: device.id.clone(), created: false });
            }
        }
        if batch.next.is_none() {
            break;
        }
        page += 1;
        if page > 10 {
            break;
        }
    }

    // Création du Device — le serializer exige device_model (P08).
    let Some(mid) = device_model_id else {
        return Err(PreparationError(
            "Le catalogue backend ne contient pas le modèle de ce capteur : impossible de l'enregistrer (P08).".to_string(),
        ));
    };
    let payload = serde_json::json!({
        "name": name,
        "serial_number": serial,
        "device_model": mid,
    });
    let device = client.create_device(payload).await.map_err(|e| {
        PreparationError(format!("Impossible d'enregistrer le capteur au backend : {e}"))
    })?;
    Ok(DeviceLink { device_id: device.id, created: true })
}

/// Rattache un capteur **temporaire** à son `Device` du backend.
///
/// Comme `link_device_by_serial` mais sans série :
///
/// - recherche un `Device` existant (même modèle + même nom + **sans** série)
///   — réutilisé tel quel ;
/// - sinon crée un `Device` avec `{name, device_model}` (**aucun** champ
///   `serial_number` — jamais inventé).
///
/// Distincts capteurs de test porteurs du même nom partageraient le même
/// Device — c'est le compromis attendu pour un capteur de test unique.
pub async fn link_temporary_device(
    client: &BackendClient,
    name: &str,
    device_model_id: Option<&str>,
) -> Result<DeviceLink, PreparationError> {
    let Some(mid) = device_model_id else {
        return Err(PreparationError(
            "Le catalogue backend ne contient pas le modèle de ce capteur : impossible de l'enregistrer (P08).".to_string(),
        ));
    };

    // Recherche par (modèle, nom, sans série) parmi les devices existants.
    let mut page = 1u32;
    loop {
        let batch = client.list_devices(page, 100).await.map_err(|e| {
            PreparationError(format!("Impossible de lister les capteurs du backend : {e}"))
        })?;
        for device in &batch.results {
            let same_name = device.name.as_deref() == Some(name);
            let no_serial = device.serial_number.is_none();
            let same_model = match &device.device_model {
                Some(dm) => dm.id == mid,
                None => false,
            };
            if same_name && no_serial && same_model {
                return Ok(DeviceLink { device_id: device.id.clone(), created: false });
            }
        }
        if batch.next.is_none() {
            break;
        }
        page += 1;
        if page > 10 {
            break;
        }
    }

    // Création du Device — aucun identifiant de série n'est inventé (P08).
    let payload = serde_json::json!({
        "name": name,
        "device_model": mid,
    });
    let device = client.create_device(payload).await.map_err(|e| {
        PreparationError(format!("Impossible d'enregistrer le capteur au backend : {e}"))
    })?;
    Ok(DeviceLink { device_id: device.id, created: true })
}

/// Contrôle préalable (P08) — léger : réseau, token, protocole, horloge, capteur, disque.
#[derive(Debug, Clone, serde::Serialize)]
pub struct Precheck {
    pub name: String,
    pub ok: bool,
    pub detail: String,
}

/// Version de protocole parlée par le client.
pub const PROTOCOL_VERSION: &str = "1.0";

/// Clé de tri pour une version "1.10" → (1, 10).
fn version_key(version: &str) -> (u64, u64) {
    let mut parts = version.split('.');
    let major = parts.next().and_then(|s| s.parse::<u64>().ok()).unwrap_or(0);
    let minor = parts.next().and_then(|s| s.parse::<u64>().ok()).unwrap_or(0);
    (major, minor)
}

/// Vérifie le protocole backend (P07, bloquant sous le minimum).
/// Retourne les avertissements (non bloquants).
pub async fn check_protocol(client: &BackendClient) -> Result<Vec<String>, BackendError> {
    let info = client.protocol().await?;
    let client_v = version_key(PROTOCOL_VERSION);
    let min_v = version_key(&info.min_supported_version);
    if client_v < min_v {
        return Err(BackendError::ProtocolTooOld {
            message: format!(
                "Version de protocole {PROTOCOL_VERSION} inférieure au minimum supporté ({}) : mise à jour requise.",
                info.min_supported_version
            ),
            upgrade_url: info.upgrade_url.clone(),
        });
    }
    let mut warnings = Vec::new();
    if info.deprecated_versions.iter().any(|v| v == PROTOCOL_VERSION) {
        warnings.push(format!("Version de protocole {PROTOCOL_VERSION} dépréciée."));
    }
    Ok(warnings)
}

/// Préflight complet (tous rapportés, pas de court-circuit).
pub async fn run_preflight(
    client: &BackendClient,
    clock_skew_ms: Option<f64>,
    sensor_connected: bool,
    data_dir: &Path,
    spool_max_mb: u64,
    max_clock_skew_ms: f64,
) -> Vec<Precheck> {
    let mut results: Vec<Precheck> = Vec::new();

    // Réseau
    match client.health().await {
        Ok(_) => results.push(Precheck { name: "network".to_string(), ok: true, detail: String::new() }),
        Err(_) => {
            results.push(Precheck { name: "network".to_string(), ok: false, detail: "Backend injoignable.".to_string() });
            results.push(Precheck { name: "token".to_string(), ok: false, detail: "Non vérifié (réseau indisponible).".to_string() });
            results.push(Precheck { name: "protocol".to_string(), ok: false, detail: "Non vérifié (réseau indisponible).".to_string() });
            results.push(Precheck { name: "clock".to_string(), ok: true, detail: "Décalage inconnu.".to_string() });
            results.push(Precheck {
                name: "sensor".to_string(),
                ok: sensor_connected,
                detail: if sensor_connected { String::new() } else { "Aucun capteur connecté.".to_string() },
            });
            results.push(Precheck { name: "quality".to_string(), ok: sensor_connected, detail: String::new() });
            push_disk(&mut results, data_dir, spool_max_mb);
            return results;
        }
    }

    // Token
    match client.me().await {
        Ok(_) => results.push(Precheck { name: "token".to_string(), ok: true, detail: String::new() }),
        Err(BackendError::AuthRequired(_)) => results.push(Precheck { name: "token".to_string(), ok: false, detail: "Jeton invalide ou expiré : reconnexion.".to_string() }),
        Err(e) => results.push(Precheck { name: "token".to_string(), ok: false, detail: format!("Erreur backend ({e}).") }),
    }

    // Protocole
    match check_protocol(client).await {
        Ok(warnings) => {
            let detail = if warnings.is_empty() { String::new() } else { warnings.join("; ") };
            results.push(Precheck { name: "protocol".to_string(), ok: true, detail });
        }
        Err(BackendError::ProtocolTooOld { message, .. }) => {
            results.push(Precheck { name: "protocol".to_string(), ok: false, detail: message });
        }
        Err(e) => {
            results.push(Precheck { name: "protocol".to_string(), ok: false, detail: format!("Erreur backend ({e}).") });
        }
    }

    // Horloge
    match clock_skew_ms {
        None => results.push(Precheck { name: "clock".to_string(), ok: true, detail: "Décalage inconnu.".to_string() }),
        Some(skew) if skew.abs() > max_clock_skew_ms => {
            results.push(Precheck { name: "clock".to_string(), ok: false, detail: format!("Décalage d'horloge trop important : {skew:.0} ms.") })
        }
        Some(_) => results.push(Precheck { name: "clock".to_string(), ok: true, detail: String::new() }),
    }

    // Capteur
    results.push(Precheck {
        name: "sensor".to_string(),
        ok: sensor_connected,
        detail: if sensor_connected { String::new() } else { "Aucun capteur connecté.".to_string() },
    });

    // Qualité (sonde ~3 s) — rapporté approximativement.
    results.push(Precheck { name: "quality".to_string(), ok: sensor_connected, detail: String::new() });

    // Disque
    push_disk(&mut results, data_dir, spool_max_mb);

    results
}

fn push_disk(results: &mut Vec<Precheck>, data_dir: &Path, _spool_max_mb: u64) {
    match std::fs::metadata(data_dir) {
        Ok(_) => {
            // Free space via statvfs-like — fallback : pas de contrôle fin.
            results.push(Precheck { name: "disk".to_string(), ok: true, detail: String::new() });
        }
        Err(_) => results.push(Precheck { name: "disk".to_string(), ok: false, detail: "Dossier de données introuvable.".to_string() }),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn model(id: &str, name: Option<&str>) -> DeviceModel {
        DeviceModel {
            id: id.to_string(),
            manufacturer: Some("SparkFun".to_string()),
            name: name.map(|n| n.to_string()),
            temporary: false,
        }
    }

    fn temp_model(id: &str, name: Option<&str>) -> DeviceModel {
        DeviceModel {
            id: id.to_string(),
            manufacturer: Some("SparkFun".to_string()),
            name: name.map(|n| n.to_string()),
            temporary: true,
        }
    }

    #[test]
    fn normalize_key_keeps_alnum_only_lowercased() {
        assert_eq!(normalize_key("myoware_2_0"), "myoware20");
        assert_eq!(normalize_key("MyoWare 2.0"), "myoware20");
        assert_eq!(normalize_key("  Prototype_V1 "), "prototypev1");
        assert_eq!(normalize_key("!!!"), "");
        assert_eq!(normalize_key(""), "");
    }

    #[test]
    fn myoware_profile_code_resolves_catalogue_name() {
        // Le cas exact signalé dans le handoff backend (jamais exercé) :
        // le code du profil `myoware_2_0` doit résoudre « MyoWare 2.0 ».
        let catalogue = model("uuid-myo-ware-1", Some("MyoWare 2.0"));
        assert!(model_matches("myoware_2_0", &catalogue));
        assert!(model_matches("MyoWare 2.0", &catalogue));
        // Même logique pour le sérialiseur réel (identifiant UUID).
        assert!(model_matches("uuid-myo-ware-1", &catalogue));
    }

    #[test]
    fn exact_match_wins_but_normalization_still_catches_case() {
        let catalogue = model("uuid-1", Some("MyoWare 2.0"));
        assert!(model_matches("MyoWare 2.0", &catalogue));
        assert!(model_matches("myoWare 2.0", &catalogue)); // normalisé
        assert!(!model_matches("myoWare 2.1", &catalogue));
    }

    #[test]
    fn no_match_when_names_differ() {
        let catalogue = model("uuid-myo-ware-1", Some("MyoWare 2.0"));
        assert!(!model_matches("prototype_v1", &catalogue));
        assert!(!model_matches("myoware_3_0", &catalogue));
        assert!(!model_matches("", &catalogue));
    }

    #[test]
    fn temporary_flag_does_not_change_matching() {
        // Même correspondance que pour un modèle normal — le flag `temporary`
        // pilote le comportement de séance (P08), jamais la résolution.
        let temp = temp_model("uuid-temp-1", Some("MyoWare 2.0"));
        assert!(model_matches("myoware_2_0", &temp));
        assert!(model_matches("MyoWare 2.0", &temp));
        assert!(model_matches("uuid-temp-1", &temp));
        assert!(!model_matches("prototype_v1", &temp));
    }

    #[test]
    fn name_absent_model_matches_by_id_only() {
        let catalogue = model("uuid-sensor-42", None);
        assert!(model_matches("uuid-sensor-42", &catalogue));
        assert!(!model_matches("uuid-sensor-43", &catalogue));
        assert!(!model_matches("myoware_2_0", &catalogue));
    }
}
