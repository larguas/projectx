import type { TFunction } from 'i18next';

import type { components } from '@/api/schema';

import { segmentLabel, segmentTitle } from './format';

/**
 * Données des graphes « analyse du temps » — façonnage PUR (testable sans RN)
 * depuis les `segments` du récapitulatif (`GET /sessions/{id}/workout-summary/`).
 *
 * Le backend déduplique les tours de circuit et calcule écarts / tolérance —
 * le mobile façonne et affiche, ne recalcule rien. Valeurs NULLABLES =
 * « non mesuré » : les filtres excluent les segments sans donnée (jamais de
 * rangée vide inventée, jamais de zéro à la place d'un NULL).
 */

type SummarySegment = components['schemas']['SummarySegment'];

/** Métrique d'un graphe « réel vs cible ». */
export type TargetMetric = 'reps' | 'seconds';

/** Ligne de graphe : libellés localisés (court / complet) + segment source. */
export interface SegmentRow {
  label: string;
  title: string;
  segment: SummarySegment;
}

/** Formate tous les segments en lignes de graphe (libellés localisés). */
export function buildSegmentRows(
  segments: readonly SummarySegment[],
  rowNames: ReadonlyMap<number, string> | undefined,
  t: TFunction,
): SegmentRow[] {
  return segments.map((segment) => ({
    label: segmentLabel(segment, t),
    title: segmentTitle(segment, t, rowNames),
    segment,
  }));
}

/** Segment avec au moins une mesure temps (chrono ou repos) — graphe travail/repos. */
export function hasTimeMeasurement(row: SegmentRow): boolean {
  return row.segment.work_seconds != null || row.segment.rest_taken_seconds != null;
}

/** Segment avec repos réellement pris — graphes travail/repos + prescrit vs pris. */
export function hasRestTaken(row: SegmentRow): boolean {
  return row.segment.rest_taken_seconds != null;
}

/** Segment portant la métrique demandée (réel OU cible) — graphe réel vs cible. */
export function hasTargetMetric(row: SegmentRow, metric: TargetMetric): boolean {
  return metric === 'reps'
    ? row.segment.reps_actual != null || row.segment.reps_target != null
    : row.segment.seconds_actual != null || row.segment.seconds_target != null;
}

/** Segment avec chrono de travail mesuré — graphe rythme. */
export function hasWork(row: SegmentRow): boolean {
  return row.segment.work_seconds != null;
}

/** Somme travail + repos d'une ligne (échelle du graphe empilé). */
export function timeTotal(row: SegmentRow): number {
  return (row.segment.work_seconds ?? 0) + (row.segment.rest_taken_seconds ?? 0);
}