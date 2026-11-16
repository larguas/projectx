import type { AthleteProfile } from './athleteApi'

/**
 * Libellé d'affichage d'un athlète (sélecteur de la barre supérieure, bannière
 * « vous consultez… »). Le backend ne renvoie pas de nom pour les profils
 * partagés (point ouvert F07) : repli sur le sport, puis sur l'ID tronqué.
 */
export function athleteDisplayName(athlete: Pick<AthleteProfile, 'id' | 'sport'>): string {
  const sport = athlete.sport?.trim()
  if (sport) return sport
  return `#${athlete.id.slice(0, 8)}`
}
