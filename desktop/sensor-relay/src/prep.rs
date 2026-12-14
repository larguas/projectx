//! P08 — Préparation d'une séance : scope, placement, rattachement capteurs.

use crate::backend::{BackendClient, DeviceModel};
use crate::error::BackendError;

/// Rattachement d'un capteur à un `Device` du backend.
#[derive(Debug, Clone)]
pub struct DeviceLink {
    pub device_id: String,
    pub created: bool,
}

/// Erreur de préparation avec un message destiné à l'affichage.
#[derive(Debug, thiserror::Error)]
#[error("{0}")]
pub struct PreparationError(pub String);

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
pub(crate) fn model_matches(code: &str, model: &DeviceModel) -> bool {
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
        let catalogue = model("uuid-myo-ware-1", Some("MyoWare 2.0"));
        assert!(model_matches("myoware_2_0", &catalogue));
        assert!(model_matches("MyoWare 2.0", &catalogue));
        assert!(model_matches("uuid-myo-ware-1", &catalogue));
    }

    #[test]
    fn exact_match_wins_but_normalization_still_catches_case() {
        let catalogue = model("uuid-1", Some("MyoWare 2.0"));
        assert!(model_matches("MyoWare 2.0", &catalogue));
        assert!(model_matches("myoWare 2.0", &catalogue));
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
    fn name_absent_model_matches_by_id_only() {
        let catalogue = model("uuid-sensor-42", None);
        assert!(model_matches("uuid-sensor-42", &catalogue));
        assert!(!model_matches("uuid-sensor-43", &catalogue));
        assert!(!model_matches("myoware_2_0", &catalogue));
    }
}
