/**
 * Catalogue des indicateurs (F11) — métadonnées d'affichage.
 * Portage mobile de `frontend/src/features/analytics/metrics.ts` : même ordre,
 * mêmes unités ; les libellés viennent de l'i18n (`analytics.metrics.<id>`).
 */

import type { AllMetricId } from './types';

/** Métadonnées d'affichage d'un indicateur. */
export interface MetricMeta {
  id: AllMetricId;
  /** Unité affichée à côté de la valeur (`''` = sans unité). */
  unit: string;
  /** Décimales maximales à l'affichage. */
  precision: number;
}

/** Indicateurs par canal, dans l'ordre d'affichage (F11). */
export const CHANNEL_METRICS: readonly MetricMeta[] = [
  { id: 'rms', unit: 'µV', precision: 1 },
  { id: 'mav', unit: 'µV', precision: 1 },
  { id: 'iemg', unit: 'µV·s', precision: 1 },
  { id: 'peak', unit: 'µV', precision: 0 },
  { id: 'mean_frequency', unit: 'Hz', precision: 1 },
  { id: 'median_frequency', unit: 'Hz', precision: 1 },
  { id: 'zero_crossing', unit: '/s', precision: 0 },
  { id: 'waveform_length', unit: 'µV', precision: 0 },
];

/** Indicateurs de niveau canal/séance (durée, activation, répétitions). */
export const SESSION_METRICS: readonly MetricMeta[] = [
  { id: 'active_duration', unit: '', precision: 0 },
  { id: 'activation_ratio', unit: '%', precision: 0 },
  { id: 'repetition_count', unit: '', precision: 0 },
];

/** Tous les indicateurs, dans l'ordre du catalogue. */
export const ALL_METRICS: readonly MetricMeta[] = [...CHANNEL_METRICS, ...SESSION_METRICS];