/**
 * F07 — libellé d'affichage d'un athlète (miroir du frontend
 * `features/athletes/athleteDisplay.ts`).
 *
 * Vue structurelle suffisante : accepte un `AthleteProfile` complet comme une
 * référence compacte `{ id, sport?, display_name? }`.
 */

export interface AthleteDisplaySource {
  readonly id: string;
  /** Sport principal (absent ou vide selon la source). */
  readonly sport?: string | null;
  /** « Prénom Nom » fourni par le backend ; `null` si vide. */
  readonly display_name?: string | null;
}

/**
 * Libellé d'affichage d'un athlète (sélecteur, bannière « vous consultez… »).
 * Priorité : `display_name` (« Prénom Nom » fourni par le backend pour tous
 * les profils visibles), puis repli sur le sport, puis sur l'ID tronqué.
 */
export function athleteDisplayName(athlete: AthleteDisplaySource): string {
  const displayName = athlete.display_name?.trim();
  if (displayName) return displayName;
  const sport = athlete.sport?.trim();
  if (sport) return sport;
  return `#${athlete.id.slice(0, 8)}`;
}