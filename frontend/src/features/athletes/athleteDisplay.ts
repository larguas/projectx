/**
 * Vue structurelle d'un athlète suffisante pour le libellé d'affichage : accepte
 * aussi bien un `AthleteProfile` complet (le backend renseigne désormais
 * `display_name`) qu'une référence compacte `{ id, sport, display_name }`
 * (ex. `SessionsAthleteReference` dans les listes de séances).
 */
export interface AthleteDisplaySource {
  readonly id: string
  /** Sport principal (absent ou vide selon la source). */
  readonly sport?: string | null
  /** « Prénom Nom » du propriétaire, fourni par le backend ; `null` si vide. */
  readonly display_name?: string | null
}

/**
 * Libellé d'affichage d'un athlète (sélecteur de la barre supérieure, bannière
 * « vous consultez… »). Priorité : `display_name` (« Prénom Nom » fourni par le
 * backend pour tous les profils visibles), puis repli sur le sport, puis sur
 * l'ID tronqué.
 */
export function athleteDisplayName(athlete: AthleteDisplaySource): string {
  const displayName = athlete.display_name?.trim()
  if (displayName) return displayName
  const sport = athlete.sport?.trim()
  if (sport) return sport
  return `#${athlete.id.slice(0, 8)}`
}
