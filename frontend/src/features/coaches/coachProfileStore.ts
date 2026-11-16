/**
 * Identifiant du propre profil coach (F07) : l'annuaire backend ne permet pas
 * de repérer « soi » (aucun champ propriétaire, pas d'endpoint `/coaches/me/`),
 * donc on persiste l'ID localement à l'activation et on le valide au chargement
 * (`GET /coaches/{id}/`). Voir docs/F07 — « à corriger côté backend ».
 */
const KEY = 'coach_profile_id'

export function loadCoachProfileId(): string | null {
  try {
    return window.localStorage.getItem(KEY)
  } catch {
    return null // localStorage indisponible (navigation privée) : pas de profil.
  }
}

export function saveCoachProfileId(id: string): void {
  try {
    window.localStorage.setItem(KEY, id)
  } catch {
    // Mode privé : le profil sera revalidé à la prochaine activation.
  }
}

export function clearCoachProfileId(): void {
  try {
    window.localStorage.removeItem(KEY)
  } catch {
    // Idem.
  }
}
