import type { TFunction } from 'i18next'

import type { components } from '@/api/schema'

type SummarySegment = components['schemas']['SummarySegment']

/**
 * Libellé COURT d'un segment (axe des graphes verticaux) : « Série 2 » /
 * « Tour 3 ». Le `kind` (série ou tour) vient du backend — déduplication
 * circuit faite côté service, le frontend ne recalcule rien.
 */
export function segmentLabel(segment: SummarySegment, t: TFunction): string {
  return segment.kind === 'round'
    ? t('sessionTime.charts.segmentRound', { n: segment.number })
    : t('sessionTime.charts.segmentSet', { n: segment.number })
}

/**
 * Libellé COMPLET d'un segment (info-bulles, axe vertical travail/repos) :
 * « Série 2 · Curl biceps ». Un plan à plusieurs exercices numérote ses séries
 * à partir de 1 sur chaque ligne — sans le nom de l'exercice, deux segments
 * sont homonymes sur les graphes. Les TOURS de circuit portent le nom de la
 * PREMIÈRE station : trompeur (un tour passe par toutes les stations) — le
 * libellé court suffit alors.
 */
export function segmentTitle(
  segment: SummarySegment,
  t: TFunction,
  rowNames?: ReadonlyMap<number, string>,
): string {
  const base = segmentLabel(segment, t)
  const rowName = segment.kind === 'set' ? rowNames?.get(segment.line_order) : undefined
  return rowName == null ? base : `${base} · ${rowName}`
}

/** Durée en `mm:ss` (ou `h:mm:ss`) — axes et info-bulles des graphes temps. */
export function formatClockSeconds(totalSeconds: number): string {
  const s = Math.max(0, Math.round(totalSeconds))
  const hours = Math.floor(s / 3600)
  const minutes = Math.floor((s % 3600) / 60)
  const seconds = s % 60
  const core = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
  return hours > 0 ? `${hours}:${core}` : core
}
