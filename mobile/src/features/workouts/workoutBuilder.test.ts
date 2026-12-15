/**
 * Tests de la logique pure du builder : conversion depuis/sortie du plan,
 * validation (plages openGym + XOR), réordonnancement, réparation et
 * validité des groupes circuit, payload intégral.
 */

import type { WorkoutExercise } from './workoutApi';
import {
  applyPyramidPreset,
  buildExerciseInputs,
  builderLineFromExercise,
  circuitDraftOf,
  circuitGroupsValid,
  circuitPassThroughFields,
  cleanCircuitDraft,
  contiguousSelection,
  DEFAULT_CIRCUIT_CONFIG,
  isInCircuit,
  lineFromWorkoutExercise,
  moveLine,
  parsePyramidCellText,
  perSetPayload,
  pyramidCellsOf,
  repairCircuits,
  setPyramidCell,
  setPyramidRestCell,
  setPyramidWeightCell,
  togglePyramid,
  validateBuilderLines,
  validateCircuitDraft,
  withSets,
  withTargetMode,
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
describe('pyramide openGym', () => {
  it('togglePyramid pré-remplit avec les reps uniformes ; off → null (poids conservés)', () => {
    const base = makeBuilderLine('a', { targetSets: '4', targetReps: '8' });
    const on = togglePyramid(base, true);
    expect(on.passThrough.pyramid).toEqual([8, 8, 8, 8]);
    const withWeight = setPyramidWeightCell(on, 1, 40);
    const off = togglePyramid(withWeight, false);
    expect(off.passThrough.pyramid).toBeNull();
    expect(off.passThrough.pyramid_weight).toEqual([null, 40, null, null]);
  });

  it('pyramidCellsOf dimensionne sur les séries', () => {
    const line = setPyramidCell(togglePyramid(makeBuilderLine('a', { targetSets: '3' }), true), 2, 'max');
    expect(pyramidCellsOf(line)).toEqual([10, 10, 'max']);
  });

  it('setPyramidCell hors bornes → ligne inchangée', () => {
    const line = togglePyramid(makeBuilderLine('a'), true);
    expect(setPyramidCell(line, 9, 5)).toBe(line);
  });

  it('withSets redimensionne pyramide/poids/repos', () => {
    const on = togglePyramid(makeBuilderLine('a', { targetSets: '3', targetReps: '8' }), true);
    const grown = withSets(on, '5');
    expect(pyramidCellsOf(grown)).toEqual([8, 8, 8, null, null]);
    const shrunk = withSets(on, '2');
    expect(shrunk.passThrough.pyramid).toEqual([8, 8]);
  });

  it('applyPyramidPreset ajuste les séries à la longueur', () => {
    const line = applyPyramidPreset(makeBuilderLine('a'), [12, 8, 6, 'max', 12]);
    expect(line.targetSets).toBe('5');
    expect(line.passThrough.pyramid).toEqual([12, 8, 6, 'max', 12]);
  });

  it('withTargetMode time désactive la pyramide ; reps la laisse', () => {
    const on = togglePyramid(makeBuilderLine('a'), true);
    expect(withTargetMode(on, 'time').passThrough.pyramid).toBeNull();
    expect(withTargetMode(on, 'reps').passThrough.pyramid).not.toBeNull();
  });

  it('parsePyramidCellText : vide → null, « max » (insensible), entier, sinon undefined', () => {
    expect(parsePyramidCellText('')).toBeNull();
    expect(parsePyramidCellText(' MAX ')).toBe('max');
    expect(parsePyramidCellText('12')).toBe(12);
    expect(parsePyramidCellText('abc')).toBeUndefined();
    expect(parsePyramidCellText('1.5')).toBeUndefined();
  });

  it('validation : cellule vide / hors plage / poids / repos pyramide', () => {
    const on = togglePyramid(makeBuilderLine('a', { targetSets: '2' }), true);
    const emptyCell = setPyramidCell(on, 0, null);
    expect(validateBuilderLines([emptyCell])).toBe('settings.workouts.builder.invalidPyramid');
    expect(validateBuilderLines([setPyramidCell(on, 1, 101)])).toBe(
      'settings.workouts.builder.invalidPyramid',
    );
    expect(validateBuilderLines([setPyramidWeightCell(on, 0, -1)])).toBe(
      'settings.workouts.builder.invalidPyramidWeight',
    );
    expect(validateBuilderLines([setPyramidRestCell(on, 0, 3601)])).toBe(
      'settings.workouts.builder.invalidPyramidRest',
    );
    expect(validateBuilderLines([on])).toBeNull();
  });

  it('perSetPayload : vide → 0 par cellule, tout à zéro → null', () => {
    expect(perSetPayload(null, 3)).toBeNull();
    expect(perSetPayload([10, null], 3)).toEqual([10, 0, 0]);
    expect(perSetPayload([0, 0, 0], 3)).toBeNull();
  });

  it('payload : pyramide filtrée + poids/repos normalisés, circuit → null', () => {
    const line = setPyramidWeightCell(togglePyramid(makeBuilderLine('a'), true), 0, 50);
    const [input] = buildExerciseInputs([line]);
    expect(input?.pyramid).toEqual([10, 10, 10]);
    expect(input?.pyramid_weight).toEqual([50, 0, 0]);
    const [circuitInput] = buildExerciseInputs([
      ...circuitPair(),
    ]);
    expect(circuitInput?.pyramid).toBeNull();
    expect(circuitInput?.pyramid_weight).toBeNull();
  });
});

describe('circuits openGym — configuration', () => {
  it('cleanCircuitDraft : champs du mode actif uniquement, gap forcé à 0', () => {
    expect(cleanCircuitDraft({ ...DEFAULT_CIRCUIT_CONFIG, count: 12 })).toMatchObject({
      mode: 'circuit',
      rounds: 3,
      gap: 0,
      rest: 90,
      every: null,
      count: null,
      cap: null,
    });
    const emom = cleanCircuitDraft({ ...DEFAULT_CIRCUIT_CONFIG, mode: 'emom', every: 60, count: 12 });
    expect(emom).toMatchObject({ rounds: null, gap: null, rest: null, cap: null, every: 60 });
    const amrap = cleanCircuitDraft({ ...DEFAULT_CIRCUIT_CONFIG, mode: 'amrap', cap: 900 });
    expect(amrap).toMatchObject({ rounds: null, gap: null, rest: null, every: null, count: null });
  });

  it('validateCircuitDraft : plages du contrat par mode', () => {
    expect(validateCircuitDraft({ ...DEFAULT_CIRCUIT_CONFIG, rounds: 0 })).toBe(
      'settings.workouts.builder.circuit.invalidRounds',
    );
    expect(validateCircuitDraft({ ...DEFAULT_CIRCUIT_CONFIG, rest: 601 })).toBe(
      'settings.workouts.builder.circuit.invalidRest',
    );
    expect(validateCircuitDraft({ ...DEFAULT_CIRCUIT_CONFIG, mode: 'emom', every: 9 })).toBe(
      'settings.workouts.builder.circuit.invalidEvery',
    );
    expect(
      validateCircuitDraft({ ...DEFAULT_CIRCUIT_CONFIG, mode: 'emom', every: 60, count: 100 }),
    ).toBe('settings.workouts.builder.circuit.invalidCount');
    expect(validateCircuitDraft({ ...DEFAULT_CIRCUIT_CONFIG, mode: 'amrap', cap: 59 })).toBe(
      'settings.workouts.builder.circuit.invalidCap',
    );
    expect(validateCircuitDraft(DEFAULT_CIRCUIT_CONFIG)).toBeNull();
  });

  it('circuitPassThroughFields / circuitDraftOf : aller-retour', () => {
    const config = { ...DEFAULT_CIRCUIT_CONFIG, mode: 'emom' as const, every: 60, count: 12 };
    const [a] = circuitPair();
    const line: BuilderLine = {
      ...a,
      passThrough: { ...a.passThrough, ...circuitPassThroughFields(config), circuit: 'tok-1' },
    };
    expect(circuitDraftOf(line)).toMatchObject({ mode: 'emom', every: 60, count: 12 });
    expect(circuitDraftOf(makeBuilderLine('hors'))).toBeNull();
  });

  it('contiguousSelection : ≥ 2 consécutifs', () => {
    expect(contiguousSelection([0, 1, 2])).toBe(true);
    expect(contiguousSelection([0, 2])).toBe(false);
    expect(contiguousSelection([5])).toBe(false);
  });
});
