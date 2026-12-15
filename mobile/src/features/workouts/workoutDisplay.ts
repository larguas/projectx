/**
 * Affichage des plans d'entraînement (mobile) — portage de
 * `workoutFormat.ts` + `circuitDisplay.ts` + rendu de prescription du frontend.
 *
 * Logique d'AFFICHAGE pure (aucun appel réseau) : les valeurs viennent du
 * backend ; ce module ne fait que les formater (repli openGym : cellule
 * 0/vide = valeur uniforme de la ligne, repos non prescrit = défaut 90 s,
 * poids 0 = poids du corps, cellule « max » = « Max »).
 */

import type { TFunction } from 'i18next';

import type { CircuitMode, WorkoutExercise } from './workoutApi';

/** Date-heure lisible (ex. « 16 nov. 2026, 09:00 ») — repli sur la valeur brute si invalide. */
export function formatDateTime(value: string, locale: string): string {
  try {
    return new Intl.DateTimeFormat(locale, {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(value));
  } catch {
    return value;
  }
}

/** Masse en kg sans décimale superflue (ex. « 80 », « 82,5 » selon la locale). */
export function formatKg(value: number, locale: string): string {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(value);
}

/**
 * Champ numérique effaçable : vide (ou non numérique) → `null`
 * (champs optionnels du contrat — même convention dans le constructeur).
 */
export function parseNullableNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === '') return null;
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : null;
}

/** Configuration d'un circuit pour l'affichage (clés camelCase, `null` = non prescrit). */
export interface CircuitConfigValues {
  mode: CircuitMode | null;
  rounds: number | null;
  gap: number | null;
  rest: number | null;
  every: number | null;
  count: number | null;
  cap: number | null;
}

/** Libellé du mode : « Circuit », « EMOM », « AMRAP ». */
export function circuitModeLabel(mode: CircuitMode, t: TFunction): string {
  return t(`settings.workouts.circuit.mode.${mode}`);
}

/** Résumé lisible de la configuration d'un circuit, segments joints par « · » (miroir frontend). */
export function circuitSummary(config: CircuitConfigValues, t: TFunction): string | null {
  switch (config.mode) {
    case 'circuit': {
      const segments: string[] = [];
      if (config.rounds !== null) {
        segments.push(t('settings.workouts.circuit.rounds', { n: config.rounds }));
      }
      segments.push(
        config.gap !== null && config.gap > 0
          ? t('settings.workouts.circuit.betweenStations', { seconds: config.gap })
          : t('settings.workouts.circuit.chained'),
      );
      if (config.rest !== null && config.rest > 0) {
        segments.push(t('settings.workouts.circuit.betweenRounds', { seconds: config.rest }));
      }
      return segments.join(' · ');
    }
    case 'emom': {
      const segments: string[] = [];
      if (config.every !== null) {
        segments.push(t('settings.workouts.circuit.secondsValue', { seconds: config.every }));
      }
      if (config.count !== null) {
        segments.push(t('settings.workouts.circuit.minutes', { n: config.count }));
      }
      return segments.length > 0 ? segments.join(' · ') : null;
    }
    case 'amrap':
      return config.cap !== null
        ? t('settings.workouts.circuit.secondsValue', { seconds: config.cap })
        : null;
    default:
      return null;
  }
}

/** Configuration circuit d'une ligne (null si hors circuit). */
export function circuitConfigOf(line: WorkoutExercise): CircuitConfigValues | null {
  if (line.circuit === null || line.circuit_mode === null) return null;
  return {
    mode: line.circuit_mode,
    rounds: line.circuit_rounds,
    gap: line.circuit_gap,
    rest: line.circuit_rest,
    every: line.circuit_every,
    count: line.circuit_count,
    cap: line.circuit_cap,
  };
}

/**
 * Poids effectif d'une série : cellule 0/vide = repli sur le poids uniforme de
 * la ligne (convention openGym). `null` = non prescrit.
 */
export function effectiveWeight(line: WorkoutExercise, index: number): number | null {
  const cell = line.pyramid_weight?.[index];
  return cell !== undefined && cell !== 0 ? cell : line.target_weight;
}

/** Repos effectif d'une série : cellule 0/vide = repli sur le repos uniforme de la ligne. */
export function effectiveRest(line: WorkoutExercise, index: number): number | null {
  const cell = line.pyramid_rest?.[index];
  return cell !== undefined && cell !== 0 ? cell : line.rest_seconds;
}

/**
 * Prescription d'une ligne sous forme de lignes lisibles (miroir du rendu du
 * frontend) :
 * - pyramide : une ligne par série (cellule « max » = « Max », replis poids/repos) ;
 * - circuit : la cible PAR TOUR + poids (séries/repos vivent au niveau du
 *   circuit — valeurs legacy masquées) ;
 * - plat : « N× reps » OU « N× durée » OU « N séries », + poids + repos
 *   (repos non prescrit = défaut plateforme affiché comme tel).
 */
export function prescriptionLines(
  line: WorkoutExercise,
  t: TFunction,
  locale: string,
): string[] {
  const weightSegment = (weight: number | null): string | null => {
    if (weight === null) return null;
    if (weight === 0) return t('settings.workouts.detail.bodyweight');
    return t('settings.workouts.detail.weightKg', { weight: formatKg(weight, locale) });
  };
  const restSegment = (rest: number | null): string =>
    rest === null
      ? t('settings.workouts.detail.restDefault')
      : t('settings.workouts.detail.rest', { seconds: rest });
  const join = (segments: Array<string | null>): string =>
    segments.filter((segment): segment is string => segment !== null).join(' · ');

  if (line.pyramid !== null) {
    return line.pyramid.map((cell, index) =>
      join([
        `${t('settings.workouts.detail.setLabel', { n: index + 1 })} : ${
          cell === 'max'
            ? t('settings.workouts.detail.maxReps')
            : t('settings.workouts.detail.reps', { reps: cell })
        }`,
        weightSegment(effectiveWeight(line, index)),
        restSegment(effectiveRest(line, index)),
      ]),
    );
  }

  if (line.circuit !== null && line.circuit_mode !== null) {
    const target =
      line.target_reps !== null
        ? t('settings.workouts.detail.reps', { reps: line.target_reps })
        : line.target_seconds !== null
          ? t('settings.workouts.detail.secondsValue', { seconds: line.target_seconds })
          : null;
    const text = join([target, weightSegment(line.target_weight)]);
    return text ? [text] : [];
  }

  const target =
    line.target_reps !== null
      ? t('settings.workouts.detail.setsReps', { sets: line.target_sets, reps: line.target_reps })
      : line.target_seconds !== null
        ? t('settings.workouts.detail.setsSeconds', {
            sets: line.target_sets,
            seconds: line.target_seconds,
          })
        : t('settings.workouts.detail.setsOnly', { sets: line.target_sets });
  return [join([target, weightSegment(line.target_weight), restSegment(line.rest_seconds)])];
}