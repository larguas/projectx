/**
 * Tests de la logique pure du builder : conversion depuis/sortie du plan,
 * validation (plages openGym + XOR), réordonnancement, réparation et
 * validité des groupes circuit, payload intégral.
 */

import type { WorkoutExercise } from './workoutApi';
import {
  buildExerciseInputs,
  builderLineFromExercise,
  circuitGroupsValid,
  isInCircuit,
  lineFromWorkoutExercise,
  moveLine,
  repairCircuits,
  validateBuilderLines,
  type BuilderLine,
} from './workoutBuilder';

/** Fabrique une ligne de plan backend (plat par défaut). */
function makeWorkoutLine(overrides: Partial<WorkoutExercise> = {}): WorkoutExercise {
  return {
    id: 'we-1',
    exercise: {
      id: 'ex-1',
      name: 'Squat',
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

/** Fabrique une ligne builder valide par défaut. */
function makeBuilderLine(key: string, overrides: Partial<BuilderLine> = {}): BuilderLine {
  return {
    ...builderLineFromExercise({ id: `ex-${key}`, name: `Ex ${key}` }, key),
    ...overrides,
  };
}

describe('lineFromWorkoutExercise', () => {
  it('reflète la ligne (mode reps par défaut)', () => {
    const line = lineFromWorkoutExercise(makeWorkoutLine({ target_reps: 8, rest_seconds: 60 }));
    expect(line.key).toBe('we-1');
    expect(line.targetMode).toBe('reps');
    expect(line.targetSets).toBe('3');
    expect(line.targetReps).toBe('8');
    expect(line.restSeconds).toBe('60');
    expect(line.targetSeconds).toBe('');
  });

  it('ligne à durée → mode temps', () => {
    const line = lineFromWorkoutExercise(makeWorkoutLine({ target_reps: null, target_seconds: 30 }));
    expect(line.targetMode).toBe('time');
    expect(line.targetSeconds).toBe('30');
  });
});

describe('builderLineFromExercise', () => {
  it('défauts openGym : 3 séries, 10 reps, repos 90 s, hors circuit', () => {
    const line = builderLineFromExercise({ id: 'ex-9', name: 'Fentes' }, 'k1');
    expect(line.targetSets).toBe('3');
    expect(line.targetReps).toBe('10');
    expect(line.restSeconds).toBe('90');
    expect(isInCircuit(line)).toBe(false);
  });
});

describe('moveLine', () => {
  const lines = [makeBuilderLine('a'), makeBuilderLine('b'), makeBuilderLine('c')];

  it('monte et descend une ligne', () => {
    expect(moveLine(lines, 'c', 'up').map((l) => l.key)).toEqual(['a', 'c', 'b']);
    expect(moveLine(lines, 'a', 'down').map((l) => l.key)).toEqual(['b', 'a', 'c']);
  });

  it('bornes : aucune movement hors limites', () => {
    expect(moveLine(lines, 'a', 'up')).toEqual(lines);
    expect(moveLine(lines, 'c', 'down')).toEqual(lines);
    expect(moveLine(lines, 'inconnu', 'up')).toEqual(lines);
  });
});

describe('validateBuilderLines', () => {
  it('ligne valide → null', () => {
    expect(validateBuilderLines([makeBuilderLine('a')])).toBeNull();
  });

  it('séries hors 1–10 → invalidSets', () => {
    expect(validateBuilderLines([makeBuilderLine('a', { targetSets: '0' })])).toBe(
      'settings.workouts.builder.invalidSets',
    );
    expect(validateBuilderLines([makeBuilderLine('a', { targetSets: '11' })])).toBe(
      'settings.workouts.builder.invalidSets',
    );
    expect(validateBuilderLines([makeBuilderLine('a', { targetSets: '' })])).toBe(
      'settings.workouts.builder.invalidSets',
    );
  });

  it('reps hors 1–100 → invalidReps ; non entier pareil', () => {
    expect(validateBuilderLines([makeBuilderLine('a', { targetReps: '101' })])).toBe(
      'settings.workouts.builder.invalidReps',
    );
    expect(validateBuilderLines([makeBuilderLine('a', { targetReps: 'abc' })])).toBe(
      'settings.workouts.builder.invalidReps',
    );
  });

  it('durée hors 5–3600 → invalidSeconds', () => {
    expect(
      validateBuilderLines([makeBuilderLine('a', { targetReps: '', targetSeconds: '4' })]),
    ).toBe('settings.workouts.builder.invalidSeconds');
    expect(
      validateBuilderLines([makeBuilderLine('a', { targetReps: '', targetSeconds: '3601' })]),
    ).toBe('settings.workouts.builder.invalidSeconds');
  });

  it('reps ET durée → invalidBoth', () => {
    expect(
      validateBuilderLines([makeBuilderLine('a', { targetReps: '10', targetSeconds: '30' })]),
    ).toBe('settings.workouts.builder.invalidBoth');
  });

  it('poids hors 0–9999.99 → invalidWeight ; négatif refusé', () => {
    expect(validateBuilderLines([makeBuilderLine('a', { targetWeight: '-1' })])).toBe(
      'settings.workouts.builder.invalidWeight',
    );
    expect(validateBuilderLines([makeBuilderLine('a', { targetWeight: '10000' })])).toBe(
      'settings.workouts.builder.invalidWeight',
    );
  });

  it('repos hors 0–3600 → invalidRest', () => {
    expect(validateBuilderLines([makeBuilderLine('a', { restSeconds: '3601' })])).toBe(
      'settings.workouts.builder.invalidRest',
    );
  });

  it('champs vides optionnels → valides (non prescrit)', () => {
    expect(
      validateBuilderLines([
        makeBuilderLine('a', { targetReps: '', targetWeight: '', restSeconds: '' }),
      ]),
    ).toBeNull();
  });
});

describe('circuitGroupsValid / repairCircuits', () => {
  /** Deux lignes du même circuit (jeton + mode identiques). */
  function circuitPair(gapA: number | null = 0): [BuilderLine, BuilderLine] {
    const pass = {
      circuit: 'tok-1',
      circuit_mode: 'circuit' as const,
      circuit_rounds: 3,
      circuit_gap: gapA,
      circuit_rest: null,
      circuit_every: null,
      circuit_count: null,
      circuit_cap: null,
    };
    const base = makeBuilderLine('x');
    return [
      { ...base, key: 'x', passThrough: { ...base.passThrough, ...pass } },
      {
        ...makeBuilderLine('y'),
        key: 'y',
        passThrough: { ...base.passThrough, ...pass },
      },
    ];
  }

  it('paire contiguë → valide', () => {
    const [a, b] = circuitPair();
    expect(circuitGroupsValid([a, b])).toBe(true);
  });

  it('groupe non contigu → invalide', () => {
    const [a, b] = circuitPair();
    const other = makeBuilderLine('z');
    expect(circuitGroupsValid([a, other, b])).toBe(false);
  });

  it('membre unique → jeton retiré par repair ; hors circuit = valide', () => {
    const [a, b] = circuitPair();
    const repaired = repairCircuits([a]);
    // Le jeton orphelin est retiré : plus de groupe à valider.
    expect(repaired[0]?.passThrough.circuit).toBeNull();
    expect(repaired[0]?.passThrough.circuit_mode).toBeNull();
    expect(circuitGroupsValid(repaired)).toBe(true);
    // Les lignes sans circuit sont intactes.
    expect(repairCircuits([makeBuilderLine('solo')])[0]?.passThrough.circuit).toBeNull();
    expect(b.passThrough.circuit).toBe('tok-1');
  });

  it('configurations différentes dans un même jeton → invalide', () => {
    const [a, b] = circuitPair();
    const broken = {
      ...b,
      passThrough: { ...b.passThrough, circuit_rounds: 4 },
    };
    expect(circuitGroupsValid([a, broken])).toBe(false);
  });
});

describe('buildExerciseInputs', () => {
  it('payload intégral : valeurs parsées, ordre conservé', () => {
    const inputs = buildExerciseInputs([
      makeBuilderLine('a', { targetSets: '4', targetReps: '12', targetWeight: '82.5', restSeconds: '45' }),
      makeBuilderLine('b', { targetMode: 'time', targetReps: '', targetSeconds: '30' }),
    ]);
    expect(inputs).toHaveLength(2);
    expect(inputs[0]).toMatchObject({
      exercise: 'ex-a',
      target_sets: 4,
      target_reps: 12,
      target_seconds: null,
      target_weight: 82.5,
      rest_seconds: 45,
    });
    expect(inputs[1]).toMatchObject({ target_reps: null, target_seconds: 30 });
  });

  it('ligne circuit : séries forcées à 1, repos 0, pyramide null', () => {
    const [a, b] = ((): [BuilderLine, BuilderLine] => {
      const pass = {
        circuit: 'tok',
        circuit_mode: 'emom' as const,
        circuit_rounds: null,
        circuit_gap: null,
        circuit_rest: null,
        circuit_every: 60,
        circuit_count: 12,
        circuit_cap: null,
      };
      const base = makeBuilderLine('x', { targetSets: '5', restSeconds: '90' });
      return [
        { ...base, passThrough: { ...base.passThrough, ...pass } },
        { ...makeBuilderLine('y'), passThrough: { ...base.passThrough, ...pass } },
      ];
    })();
    const inputs = buildExerciseInputs([a, b]);
    for (const input of inputs) {
      expect(input.target_sets).toBe(1);
      expect(input.rest_seconds).toBe(0);
      expect(input.pyramid).toBeNull();
      expect(input.circuit_mode).toBe('emom');
      expect(input.circuit_every).toBe(60);
    }
  });

  it('passerelle : pyramide et paramètres conservés tels quels', () => {
    const line = makeBuilderLine('a', {
      passThrough: {
        ...makeBuilderLine('a').passThrough,
        pyramid: [10, 'max'],
        parameters: { tempo: '3-1-2' },
      },
    });
    const [input] = buildExerciseInputs([line]);
    expect(input?.pyramid).toEqual([10, 'max']);
    expect(input?.parameters).toEqual({ tempo: '3-1-2' });
  });
});