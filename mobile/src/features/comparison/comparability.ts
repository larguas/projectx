/**
 * Comparaisons — mapping des réponses backend vers le modèle d'affichage.
 *
 * Règles (contrat F14, portées telles quelles du frontend) :
 * - la comparabilité, les caveats et l'état de calibration viennent UNIQUEMENT
 *   du backend : ce module affine (`setup_comparison` est un dictionnaire libre
 *   dans le schéma généré) et localise, il ne recalcule rien ;
 * - `canShowDifference` est LA règle d'affichage centralisée : une différence
 *   chiffrée n'est présentée que si le niveau du backend le permet
 *   (`identical` / `equivalent` / `approximate`) ; `different` / `unknown` →
 *   aucune valeur d'écart, seulement l'explication et les réserves.
 */

import type { components } from '@/api/schema';

type Comparability = components['schemas']['Comparability'];

/** Niveaux connus du backend — toute autre valeur est traitée comme `unknown`. */
export type ComparabilityLevel =
  | 'identical'
  | 'equivalent'
  | 'approximate'
  | 'different'
  | 'unknown';

/** Niveaux connus du backend — toute autre valeur est traitée comme `unknown`. */
export const KNOWN_LEVELS: ReadonlySet<string> = new Set<ComparabilityLevel>([
  'identical',
  'equivalent',
  'approximate',
  'different',
  'unknown',
]);

/** Comparabilité affinée, prête à afficher (niveau sûr + raisons + caveats). */
export interface ComparabilityView {
  /** Niveau du backend (`setup_comparison.level`) ; inconnu → `unknown`. */
  level: ComparabilityLevel;
  /** Raisons lues du backend (`setup_comparison.reasons`), texte final. */
  reasons: string[];
  /** Codes stables de caveats du backend, tels que renvoyés. */
  caveats: string[];
  /** Les deux séances ont été enregistrées avec le même modèle d'appareil. */
  deviceModelMatch: boolean;
  /** Nombre de calibrations applicables par séance (0 = aucune). */
  calibrationCountA: number;
  calibrationCountB: number;
}

function asStringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === 'string')
    : [];
}

/**
 * Affine la réponse `Comparability` (schéma libre) en vue d'affichage. Lecture
 * défensive : un champ manquant ou hors contrat ne doit jamais faire planter
 * l'écran — le niveau retombe sur `unknown`, qui interdit toute différence.
 */
export function toComparabilityView(raw: Comparability): ComparabilityView {
  const setupComparison =
    raw.setup_comparison !== null && typeof raw.setup_comparison === 'object'
      ? (raw.setup_comparison as Record<string, unknown>)
      : {};
  const levelRaw = setupComparison.level;
  const level: ComparabilityLevel =
    typeof levelRaw === 'string' && KNOWN_LEVELS.has(levelRaw)
      ? (levelRaw as ComparabilityLevel)
      : 'unknown';

  return {
    level,
    reasons: asStringArray(setupComparison.reasons),
    caveats: asStringArray(raw.caveats),
    deviceModelMatch: raw.device_model_match === true,
    calibrationCountA: Array.isArray(raw.calibrations?.a) ? raw.calibrations.a.length : 0,
    calibrationCountB: Array.isArray(raw.calibrations?.b) ? raw.calibrations.b.length : 0,
  };
}

/**
 * Règle d'affichage centralisée : une différence CHIFFRÉE n'est présentée que
 * si le niveau de comparabilité du backend le permet.
 */
export function canShowDifference(level: ComparabilityLevel): boolean {
  return level === 'identical' || level === 'equivalent' || level === 'approximate';
}

/**
 * Indicateurs suivis (mêmes identifiants backend que le tableau de bord et la
 * progression). Table partagée — jamais dupliquée entre les vues.
 */
export const METRIC_IDS = [
  'rms',
  'mav',
  'iemg',
  'peak',
  'mean_freq',
  'median_freq',
  'zero_crossing_rate',
  'waveform_length',
] as const;

export type MetricId = (typeof METRIC_IDS)[number];