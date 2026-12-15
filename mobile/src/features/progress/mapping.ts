/**
 * Mapping de la progression backend → vue d'affichage (règles F14 portées
 * telles quelles du frontend `features/comparison/mapping.ts`) :
 *
 * - les séances marquées `artifact` par le backend sont EXCLUES de la courbe
 *   (règle d'affichage — le backend marque, n'exclut pas) ;
 * - tout niveau de comparabilité inconnu est traité comme `unknown` ;
 * - rien n'est recalculé : valeurs, niveaux, baseline et caveats viennent du
 *   backend.
 */

import type { AthleteProgressPoint } from './progressApi';
import type { ComparabilityLevel } from '@/features/comparison/comparability';
import { KNOWN_LEVELS } from '@/features/comparison/comparability';
import type { BadgeTone } from '@/components/ui';

/** Préréglages de période présentés dans la barre segmentée. */
export type PeriodPreset = '30d' | '90d' | 'all';

/** Bornes de période à transmettre au backend (dates ISO `YYYY-MM-DD` UTC). */
export interface PeriodBounds {
  from?: string;
  to?: string;
}

/** Date (UTC) → `YYYY-MM-DD`. */
function isoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/**
 * Bornes `from` d'un préréglage : `30d`/`90d` → il y a N jours (UTC) ;
 * `all` → aucune borne (le backend applique sa période par défaut).
 */
export function periodBounds(preset: PeriodPreset, now: Date = new Date()): PeriodBounds {
  if (preset === 'all') return {};
  const days = preset === '30d' ? 30 : 90;
  const from = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
  return { from: isoDate(from) };
}

/** Point de progression affinée pour l'affichage (contexte du détail). */
export interface ProgressPointView {
  date: string;
  value: number;
  /** Niveau de comparabilité PAR RAPPORT À LA BASELINE ; inconnu → `unknown`. */
  level: ComparabilityLevel;
  exerciseName: string | null;
  setupDeclared: boolean;
  setupName: string | null;
  calibrationApplicable: boolean;
}

/** Affine un point de progression (niveau sûr + contexte). */
export function toProgressPointView(point: AthleteProgressPoint): ProgressPointView {
  const levelRaw = point.comparability_level;
  return {
    date: point.date,
    value: point.value,
    level: KNOWN_LEVELS.has(levelRaw) ? (levelRaw as ComparabilityLevel) : 'unknown',
    exerciseName: point.exercise_name ?? null,
    setupDeclared: point.setup_declared === true,
    setupName: point.setup_name ?? null,
    calibrationApplicable: point.calibration_applicable === true,
  };
}

/** Ligne de courbe : point non exclu + sa vue affinée. */
export interface ProgressChartRow {
  point: ProgressPointView;
}

/**
 * Points de la courbe : les séances marquées `artifact` sont exclues
 * (règle d'affichage F14). L'ordre du backend (chronologique croissant) est
 * conservé.
 */
export function progressChartPoints(
  points: readonly AthleteProgressPoint[],
): ProgressChartRow[] {
  const rows: ProgressChartRow[] = [];
  for (const point of points) {
    if (point.artifact === true) continue; // Exclue de la courbe (règle d'affichage).
    rows.push({ point: toProgressPointView(point) });
  }
  return rows;
}

/** Ton de badge par niveau de comparabilité (confort visuel — le niveau vient
 * toujours du backend). */
export function levelTone(level: ComparabilityLevel): BadgeTone {
  switch (level) {
    case 'identical':
      return 'success';
    case 'equivalent':
      return 'info';
    case 'approximate':
      return 'warning';
    case 'different':
      return 'destructive';
    case 'unknown':
      return 'neutral';
  }
}