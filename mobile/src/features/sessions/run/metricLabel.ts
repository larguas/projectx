import type { TFunction } from 'i18next';

import { formatKg } from '@/features/workouts/workoutDisplay';

import type { PlanSet } from './runApi';

/**
 * Libellés des métriques d'une série (cibles du plan et réel du résumé) :
 * « 10 reps · 60 kg », « 30 s de maintien », « Poids du corps »… Une seule
 * formulation pour le lecteur guidé, la feuille de validation et le
 * récapitulatif « déclaré vs fait » (portage de `metricLabel.ts` du frontend).
 */
export interface SetMetric {
  reps: number | null;
  /** Cellule pyramidale « max » : répétitions cibles illimitées. */
  repsMax: boolean;
  seconds: number | null;
  /** Masse en kg sous forme décimale (chaîne du schéma), `null` = non prescrit. */
  weight: string | null;
}

/** Métrique d'une série du plan résolu (cibles). */
export function planSetMetric(set: PlanSet): SetMetric {
  return {
    reps: set.target_reps,
    repsMax: set.target_reps_max,
    seconds: set.target_seconds,
    weight: set.target_weight,
  };
}

/**
 * Libellé lisible d'une métrique, segments joints par « · » ; « Sans cible »
 * quand rien n'est prescrit (aucune valeur inventée).
 */
export function metricLabel(metric: SetMetric, t: TFunction, locale: string): string {
  const segments: string[] = [];
  if (metric.reps !== null) {
    segments.push(t('sessionRun.targetReps', { n: metric.reps }));
  } else if (metric.repsMax) {
    segments.push(t('sessionRun.targetMax'));
  }
  if (metric.seconds !== null) {
    segments.push(t('sessionRun.targetSeconds', { n: metric.seconds }));
  }
  if (metric.weight !== null) {
    const kg = Number(metric.weight);
    segments.push(
      kg === 0
        ? t('sessionRun.bodyweight')
        : t('sessionRun.targetWeight', { w: formatKg(kg, locale) }),
    );
  }
  return segments.length > 0 ? segments.join(' · ') : t('sessionRun.noTarget');
}