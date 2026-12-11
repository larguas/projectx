import type { TFunction } from 'i18next'

import type { CircuitMode } from './workoutApi'

/**
 * Affichage des circuits openGym (F08) : résumé lisible du mode et de la
 * configuration, partagé entre le badge du constructeur (`WorkoutBuilder`)
 * et la page détail (`WorkoutDetailPage`) — une seule formulation pour les
 * deux écrans.
 */

/** Configuration d'un circuit pour l'affichage (clés camelCase, `null` = non prescrit). */
export interface CircuitConfigValues {
  mode: CircuitMode | null
  rounds: number | null
  gap: number | null
  rest: number | null
  every: number | null
  count: number | null
  cap: number | null
}

/** Libellé du mode : « Circuit », « EMOM », « AMRAP ». */
export function circuitModeLabel(mode: CircuitMode, t: TFunction): string {
  return t(`workouts.circuit.mode.${mode}`)
}

/**
 * Résumé lisible de la configuration, segments joints par « · » :
 * - circuit : « 3 tours · enchaînement · 90 s entre tours » (gap 0/vide =
 *   « enchaînement » — la définition même du circuit) ;
 * - emom : « 60 s · 12 min » (marque de temps · minutes) ;
 * - amrap : « 600 s » (temps imparti).
 *
 * `null` = hors circuit (ou mode inconnu).
 */
export function circuitSummary(config: CircuitConfigValues, t: TFunction): string | null {
  switch (config.mode) {
    case 'circuit': {
      const segments: string[] = []
      if (config.rounds !== null) {
        segments.push(t('workouts.circuit.rounds', { count: config.rounds }))
      }
      segments.push(
        config.gap !== null && config.gap > 0
          ? t('workouts.circuit.betweenStations', { seconds: config.gap })
          : t('workouts.circuit.chained'),
      )
      if (config.rest !== null && config.rest > 0) {
        segments.push(t('workouts.circuit.betweenRounds', { seconds: config.rest }))
      }
      return segments.join(' · ')
    }
    case 'emom': {
      const segments: string[] = []
      if (config.every !== null) {
        segments.push(t('workouts.circuit.secondsValue', { seconds: config.every }))
      }
      if (config.count !== null) {
        segments.push(t('workouts.circuit.minutes', { count: config.count }))
      }
      return segments.length > 0 ? segments.join(' · ') : null
    }
    case 'amrap':
      return config.cap !== null
        ? t('workouts.circuit.secondsValue', { seconds: config.cap })
        : null
    default:
      return null
  }
}
