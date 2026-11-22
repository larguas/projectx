/**
 * F12 — Helpers purs de positionnement temporel du visualiseur de signaux.
 *
 * Toutes les fonctions opèrent en secondes (t = 0 au début de la séance) et ne
 * modifient jamais leurs entrées. Les buckets sont régulièrement espacés mais
 * l'espacement exact n'est JAMAIS supposé : le positionnement passe par
 * recherche binaire sur `times` (trié croissant, contractuel).
 */

import type { ActivationPhase, AnnotationMarker, SignalChannelSeries, SignalWindow } from './types'

/** Premier index `i` tel que `times[i] > value` (`times.length` si aucun). */
function upperBound(times: readonly number[], value: number): number {
  let lo = 0
  let hi = times.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (times[mid] <= value) lo = mid + 1
    else hi = mid
  }
  return lo
}

/** Premier index `i` tel que `times[i] >= value` (`times.length` si aucun). */
function lowerBound(times: readonly number[], value: number): number {
  let lo = 0
  let hi = times.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (times[mid] < value) lo = mid + 1
    else hi = mid
  }
  return lo
}

/**
 * Phases recoupées à la fenêtre visible. Les phases sont triées ; une phase
 * entièrement hors fenêtre est supprimée (un simple contact de borne compte
 * comme « hors ») ; les bornes d'une phase contenue dans la fenêtre sont
 * conservées à l'identique, seules les phases qui débordent sont recoupées.
 */
export function clipPhasesToWindow(
  phases: readonly ActivationPhase[],
  window: SignalWindow,
): Array<{ startS: number; endS: number }> {
  const clipped: Array<{ startS: number; endS: number }> = []
  for (const phase of phases) {
    if (phase.endS <= window.startS || phase.startS >= window.endS) continue
    clipped.push({
      startS: Math.max(phase.startS, window.startS),
      endS: Math.min(phase.endS, window.endS),
    })
  }
  return clipped
}

/** Marqueurs (portant `timeS`) tombant dans la fenêtre, bornes incluses. */
export function markersInWindow<T extends { timeS: number }>(
  markers: readonly T[],
  window: SignalWindow,
): T[] {
  return markers.filter((marker) => marker.timeS >= window.startS && marker.timeS <= window.endS)
}

/**
 * Variante pour les annotations : `AnnotationMarker` porte `offsetS` plutôt
 * que `timeS`. On filtre directement sur `offsetS` et on renvoie les
 * annotations d'origine (même identité), bornes incluses.
 */
export function annotationMarkersInWindow(
  annotations: readonly AnnotationMarker[],
  window: SignalWindow,
): AnnotationMarker[] {
  return annotations.filter((a) => a.offsetS >= window.startS && a.offsetS <= window.endS)
}

/**
 * Sous-tronçon d'une série dans la fenêtre : indices bornés par recherche
 * binaire sur `times`. On inclut le dernier bucket ≤ `startS` et le premier
 * bucket ≥ `endS` pour éviter les trous aux bords de la fenêtre (le segment
 * recouvre alors toute la plage visible). Fenêtre sans aucun chevauchement →
 * tableaux vides (rien n'est inventé).
 */
export function clipSeriesToWindow(
  series: SignalChannelSeries,
  window: SignalWindow,
): { times: number[]; min: number[]; max: number[] } {
  const empty: { times: number[]; min: number[]; max: number[] } = { times: [], min: [], max: [] }
  const n = series.times.length
  if (n === 0) return empty
  // Fenêtre strictement avant ou après les données : aucun bucket à renvoyer.
  if (window.endS < series.times[0] || window.startS > series.times[n - 1]) return empty

  const lo = Math.max(0, upperBound(series.times, window.startS) - 1)
  const hi = Math.min(n - 1, lowerBound(series.times, window.endS))
  if (lo > hi) return empty

  return {
    times: series.times.slice(lo, hi + 1),
    min: series.min.slice(lo, hi + 1),
    max: series.max.slice(lo, hi + 1),
  }
}

/**
 * Index du bucket le plus proche de `timeS` (recherche binaire puis
 * comparaison des deux voisins). `times` doit être trié croissant.
 */
export function closestTimeIndex(times: readonly number[], timeS: number): number {
  const n = times.length
  if (n === 0) return -1
  if (timeS <= times[0]) return 0
  if (timeS >= times[n - 1]) return n - 1

  let lo = 0
  let hi = n - 1
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (times[mid] <= timeS) lo = mid
    else hi = mid
  }
  // `lo` est le dernier bucket ≤ timeS, `hi` le premier ≥ timeS.
  return timeS - times[lo] <= times[hi] - timeS ? lo : hi
}
