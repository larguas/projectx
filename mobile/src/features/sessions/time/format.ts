import type { TFunction } from 'i18next';

import type { components } from '@/api/schema';

/**
 * Formatage de l'analyse du temps (portage de `time/format.ts` du frontend +
 * `formatTotalSeconds` de `sessions/format.ts`). Les libellés de segment
 * distinguent le format COURT (axe : « Série 2 ») du COMPLET (détail :
 * « Série 2 · Curl » — un plan à plusieurs exercices numérote ses séries à
 * partir de 1 sur chaque ligne).
 */

type SummarySegment = components['schemas']['SummarySegment'];

/**
 * Libellé COURT d'un segment (axe des graphes) : « Série 2 » / « Tour 3 ». Le
 * `kind` (série ou tour) vient du backend — déduplication circuit faite côté
 * service, le mobile ne recalcule rien.
 */
export function segmentLabel(segment: SummarySegment, t: TFunction): string {
  return segment.kind === 'round'
    ? t('sessionTime.charts.segmentRound', { n: segment.number })
    : t('sessionTime.charts.segmentSet', { n: segment.number });
}

/**
 * Libellé COMPLET d'un segment (panneau de détail) : « Série 2 · Curl biceps ».
 * Les TOURS de circuit portent le nom de la PREMIÈRE station : trompeur (un
 * tour passe par toutes les stations) — le libellé court suffit alors.
 */
export function segmentTitle(
  segment: SummarySegment,
  t: TFunction,
  rowNames?: ReadonlyMap<number, string>,
): string {
  const base = segmentLabel(segment, t);
  const rowName = segment.kind === 'set' ? rowNames?.get(segment.line_order) : undefined;
  return rowName == null ? base : `${base} · ${rowName}`;
}

/** Durée en `mm:ss` (ou `h:mm:ss`) — axes et panneaux de détail. */
export function formatClockSeconds(totalSeconds: number): string {
  const s = Math.max(0, Math.round(totalSeconds));
  const hours = Math.floor(s / 3600);
  const minutes = Math.floor((s % 3600) / 60);
  const seconds = s % 60;
  const core = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  return hours > 0 ? `${hours}:${core}` : core;
}

/** Écart signé en secondes : « +30 s » / « −15 s » / « 0 s ». */
export function formatGapSeconds(gap: number): string {
  const sign = gap > 0 ? '+' : gap < 0 ? '−' : '';
  return `${sign}${Math.abs(Math.round(gap))} s`;
}

/** Durée cumulée en secondes → libellé localisé (« 3 h 15 » / « 45 min »). */
export function formatTotalSeconds(totalS: number | null, t: TFunction): string {
  if (totalS === null) return '—';
  const totalMinutes = Math.round(totalS / 60);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours > 0) return t('sessions.duration.hours', { h: hours, m: minutes });
  return t('sessions.duration.minutes', { m: minutes });
}