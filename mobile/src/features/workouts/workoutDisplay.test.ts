/**
 * Tests de `workoutDisplay` : formatage et rendu de prescription (repli
 * openGym : cellules pyramidales 0/vide, « max », repos défaut, poids du corps).
 */

import type { TFunction } from 'i18next';

import type { WorkoutExercise } from './workoutApi';
import {
  circuitConfigOf,
  circuitSummary,
  effectiveRest,
  effectiveWeight,
  formatDateTime,
  formatKg,
  parseNullableNumber,
  prescriptionLines,
} from './workoutDisplay';

/** Fabrique une ligne de plan (valeurs par défaut « plat, non prescrit »). */
function makeLine(overrides: Partial<WorkoutExercise> = {}): WorkoutExercise {
  return {
    id: 'we-1',
    exercise: {
      id: 'ex-1',
      name: 'Développé couché',
      movement_type: 'compound',
      image_url: null,
      animation_url: null,
    },
    order: 1,
    target_sets: 3,
    target_reps: 10,
    target_seconds: null,
    target_weight: null,
    rest_seconds: null,
    pyramid: null,
    pyramid_weight: null,
    pyramid_rest: null,
    circuit: null,
    circuit_mode: null,
    circuit_rounds: null,
    circuit_gap: null,
    circuit_rest: null,
    circuit_every: null,
    circuit_count: null,
    circuit_cap: null,
    parameters: null,
    ...overrides,
  };
}

/**
 * `t` factice : remplace les placeholders `{{var}}` de la clé ET joint les
 * valeurs en suffixe `[var=valeur]` (les assertions vérifient la valeur
 * interpolée, pas la traduction).
 */
function makeT(): TFunction {
  return ((key: string, options?: Record<string, unknown>) => {
    if (options === undefined) return key;
    const interpolated = Object.entries(options).reduce(
      (acc, [name, value]) => acc.replaceAll(`{{${name}}}`, String(value)),
      key,
    );
    const suffix = Object.entries(options)
      .map(([name, value]) => `[${name}=${String(value)}]`)
      .join('');
    return `${interpolated}${suffix}`;
  }) as unknown as TFunction;
}

describe('parseNullableNumber', () => {
  it('vide et non numérique → null ; numérique → nombre', () => {
    expect(parseNullableNumber('')).toBeNull();
    expect(parseNullableNumber('  ')).toBeNull();
    expect(parseNullableNumber('abc')).toBeNull();
    expect(parseNullableNumber('12,5')).toBeNull(); // séparateur décimal FR non porté par Number()
    expect(parseNullableNumber('12.5')).toBe(12.5);
  });
});

describe('formatKg', () => {
  it('supprime les décimales superflues', () => {
    expect(formatKg(80, 'en')).toBe('80');
    expect(formatKg(82.5, 'en')).toBe('82.5');
  });
});

describe('formatDateTime', () => {
  it('repli sur la valeur brute si invalide', () => {
    expect(formatDateTime('pas une date', 'fr')).toBe('pas une date');
  });
});

describe('circuitSummary', () => {
  const t = makeT();

  it('circuit : tours + enchaînement + repos entre tours', () => {
    const summary = circuitSummary(
      { mode: 'circuit', rounds: 3, gap: 0, rest: 90, every: null, count: null, cap: null },
      t,
    );
    expect(summary).toContain('3');
    expect(summary).toContain('settings.workouts.circuit.chained');
    expect(summary).toContain('90');
  });

  it('emom : marque + minutes', () => {
    const summary = circuitSummary(
      { mode: 'emom', rounds: null, gap: null, rest: null, every: 60, count: 12, cap: null },
      t,
    );
    expect(summary).toContain('settings.workouts.circuit.secondsValue');
    expect(summary).toContain('settings.workouts.circuit.minutes');
  });

  it('amrap : temps imparti', () => {
    const summary = circuitSummary(
      { mode: 'amrap', rounds: null, gap: null, rest: null, every: null, count: null, cap: 600 },
      t,
    );
    expect(summary).toContain('600');
  });

  it('hors circuit → null', () => {
    expect(
      circuitSummary({ mode: null, rounds: null, gap: null, rest: null, every: null, count: null, cap: null }, t),
    ).toBeNull();
  });
});

describe('circuitConfigOf', () => {
  it('null hors circuit ; config sinon', () => {
    expect(circuitConfigOf(makeLine())).toBeNull();
    const config = circuitConfigOf(makeLine({ circuit: 'tok', circuit_mode: 'amrap', circuit_cap: 600 }));
    expect(config).toEqual({
      mode: 'amrap',
      rounds: null,
      gap: null,
      rest: null,
      every: null,
      count: null,
      cap: 600,
    });
  });
});

describe('effectiveWeight / effectiveRest', () => {
  it('cellule 0/vide = repli sur la valeur uniforme de la ligne', () => {
    const line = makeLine({ target_weight: 40, rest_seconds: 60, pyramid_weight: [0, 50], pyramid_rest: [0, 30] });
    expect(effectiveWeight(line, 0)).toBe(40);
    expect(effectiveWeight(line, 1)).toBe(50);
    expect(effectiveRest(line, 0)).toBe(60);
    expect(effectiveRest(line, 1)).toBe(30);
    expect(effectiveWeight(line, 9)).toBe(40); // index hors liste → repli
  });
});

describe('prescriptionLines', () => {
  const t = makeT();

  it('plat avec reps : séries×reps + repos défaut', () => {
    const lines = prescriptionLines(makeLine(), t, 'fr');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('settings.workouts.detail.setsReps');
    expect(lines[0]).toContain('settings.workouts.detail.restDefault');
  });

  it('plat avec durée : séries×secondes', () => {
    const lines = prescriptionLines(makeLine({ target_reps: null, target_seconds: 30 }), t, 'fr');
    expect(lines[0]).toContain('settings.workouts.detail.setsSeconds');
  });

  it('plat sans cible : séries seules', () => {
    const lines = prescriptionLines(makeLine({ target_reps: null }), t, 'fr');
    expect(lines[0]).toContain('settings.workouts.detail.setsOnly');
  });

  it('poids 0 = poids du corps', () => {
    const lines = prescriptionLines(makeLine({ target_weight: 0 }), t, 'fr');
    expect(lines[0]).toContain('settings.workouts.detail.bodyweight');
  });

  it('pyramide : une ligne par série, « max » traduit', () => {
    const lines = prescriptionLines(
      makeLine({ pyramid: [10, 'max'], target_reps: null }),
      t,
      'fr',
    );
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain('10');
    expect(lines[1]).toContain('settings.workouts.detail.maxReps');
  });

  it('circuit : cible PAR tour, pas de séries/repos de la ligne', () => {
    const lines = prescriptionLines(
      makeLine({ circuit: 'tok', circuit_mode: 'circuit', target_reps: 12, target_sets: 1, rest_seconds: 60 }),
      t,
      'fr',
    );
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('12');
    expect(lines[0]).not.toContain('settings.workouts.detail.rest');
  });
});