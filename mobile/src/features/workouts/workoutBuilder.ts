/**
 * Constructeur de plans (mobile, F08) — logique PURE du builder d'exercices.
 *
 * Portage mobile de l'état `BuilderLine` de `WorkoutBuilder.tsx` du frontend :
 * lignes locales (non sauvegardées tant que « Enregistrer »), validation
 * locale avant envoi (plages du contrat openGym + XOR reps/temps), payload
 * `PUT /workouts/{id}/exercises/` (remplacement INTÉGRAL). Le backend reste
 * l'autorité (400 `validation` géré proprement par l'écran).
 *
 * Prescription openGym :
 * - séries 1–10 (requis) ; répétitions 1–100 OU durée 5–3600 s (XOR) ;
 *   poids 0–9999.99 kg (0 = poids du corps) ; repos 0–3600 s (vide = défaut
 *   plateforme 90 s) ;
 * - ligne CIRCUIT : séries/repos/pyramide sont portés par le circuit — le
 *   payload force 1 série par tour, repos 0 et pyramide `null` (l'état local
 *   est préservé : au retrait du circuit, les valeurs repartent telles
 *   quelles) ;
 * - circuits : groupes ≥ 2 lignes CONSÉCUTIVES à configuration identique ;
 *   la suppression répare les orphelins (le réordonnancement peut casser la
 *   contiguïté → validation au saving plutôt qu'un 400).
 *
 * Champs pyramide et circuit éditables (phase 7d) : presets openGym, cellules
 * par série, dialogue de configuration circuit (modes circuit/EMOM/AMRAP) ;
 * `parameters` reste en passerelle (non édité — champ openGym avancé).
 */

import type { CircuitMode, WorkoutExercise, WorkoutExerciseInput } from './workoutApi';

/** Mode de cible d'une ligne : répétitions OU durée (jamais les deux). */
export type BuilderTargetMode = 'reps' | 'time';

/** Cellule de pyramide : entier 1–100, « max », ou vide (`null`). */
export type PyramidCell = number | 'max' | null;

/** Presets openGym (`PYRAMID_PRESETS`) : remplissent les reps par série — et
 * ajustent le nombre de séries à la longueur du preset (le tableau EST la
 * liste des séries, comme `flatFromPyramid` du frontend). */
export const PYRAMID_PRESETS: Array<Array<number | 'max'>> = [
  [12, 10, 8, 6],
  [6, 8, 10, 12],
  [12, 10, 8, 10, 12],
  [12, 8, 6, 'max', 12],
];

/** Champs non édités en 7c — conservés tels quels jusqu'au payload. */
export interface BuilderPassThrough {
  // Types élargis par rapport au contrat backend : le builder accepte des
  // cellules vides (`null`) tant que la validation refuse le saving.
  pyramid: PyramidCell[] | null;
  pyramid_weight: Array<number | null> | null;
  pyramid_rest: Array<number | null> | null;
  circuit: string | null;
  circuit_mode: CircuitMode | null;
  circuit_rounds: number | null;
  circuit_gap: number | null;
  circuit_rest: number | null;
  circuit_every: number | null;
  circuit_count: number | null;
  circuit_cap: number | null;
  parameters: unknown;
}

/** Ligne locale du constructeur (saisies = texte, converties à la validation). */
export interface BuilderLine {
  /** Clé stable : `id` d'une ligne existante, sinon généré localement. */
  key: string;
  exerciseId: string;
  exerciseName: string;
  movementType: string | null;
  /** Séries cibles (1–10, requis) — texte pour la fidélité de saisie. */
  targetSets: string;
  /** Mode actif : détermine quel champ (reps ou durée) est saisi. */
  targetMode: BuilderTargetMode;
  targetReps: string;
  targetSeconds: string;
  targetWeight: string;
  /** Repos entre séries (s) — vide = défaut plateforme 90 s. */
  restSeconds: string;
  passThrough: BuilderPassThrough;
}

/** La ligne appartient-elle à un circuit ? */
export function isInCircuit(line: BuilderLine): boolean {
  return line.passThrough.circuit !== null && line.passThrough.circuit_mode !== null;
}

/** Ligne existante → ligne locale (mode « temps » si durée présente). */
export function lineFromWorkoutExercise(line: WorkoutExercise): BuilderLine {
  return {
    key: line.id,
    exerciseId: line.exercise.id,
    exerciseName: line.exercise.name,
    movementType: line.exercise.movement_type,
    targetSets: String(line.target_sets),
    targetMode: line.target_seconds !== null ? 'time' : 'reps',
    targetReps: line.target_reps !== null ? String(line.target_reps) : '',
    targetSeconds: line.target_seconds !== null ? String(line.target_seconds) : '',
    targetWeight: line.target_weight !== null ? String(line.target_weight) : '',
    restSeconds: line.rest_seconds !== null ? String(line.rest_seconds) : '',
    passThrough: {
      pyramid: line.pyramid,
      pyramid_weight: line.pyramid_weight,
      pyramid_rest: line.pyramid_rest,
      circuit: line.circuit,
      circuit_mode: line.circuit_mode,
      circuit_rounds: line.circuit_rounds,
      circuit_gap: line.circuit_gap,
      circuit_rest: line.circuit_rest,
      circuit_every: line.circuit_every,
      circuit_count: line.circuit_count,
      circuit_cap: line.circuit_cap,
      parameters: line.parameters,
    },
  };
}

/** Référence compacte d'exercice (picker) → nouvelle ligne avec défauts openGym. */
export function builderLineFromExercise(
  exercise: { id: string; name: string; movement_type?: string | null },
  key: string,
): BuilderLine {
  return {
    key,
    exerciseId: exercise.id,
    exerciseName: exercise.name,
    movementType: exercise.movement_type ?? null,
    // Défauts openGym (miroir frontend) : 3 séries, 10 reps, repos 90 s.
    targetSets: '3',
    targetMode: 'reps',
    targetReps: '10',
    targetSeconds: '',
    targetWeight: '',
    restSeconds: '90',
    passThrough: {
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
    },
  };
}

/** Entier strict (saisie texte) — `null` si vide ou non entier. */
function parseStrictInt(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === '') return null;
  const value = Number(trimmed);
  return Number.isInteger(value) ? value : null;
}

/** Nombre décimal (poids) — `null` si vide ou non numérique. */
function parseDecimal(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === '') return null;
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : null;
}

/** Signature de la configuration circuit d'une ligne (cohérence du groupe). */
function circuitSignature(line: BuilderLine): string {
  const c = line.passThrough;
  return [
    c.circuit_mode,
    c.circuit_rounds,
    c.circuit_gap,
    c.circuit_rest,
    c.circuit_every,
    c.circuit_count,
    c.circuit_cap,
  ].join('|');
}

/**
 * Groupes de circuits valides : ≥ 2 lignes CONSÉCUTIVES à configuration
 * identique (règle backend `_validate_circuit_groups`). Le réordonnancement
 * peut casser la contiguïté : la validation au saving le signale plutôt qu'un
 * 400.
 */
export function circuitGroupsValid(lines: readonly BuilderLine[]): boolean {
  const groups = new Map<string, number[]>();
  lines.forEach((line, index) => {
    if (line.passThrough.circuit === null) return;
    const indices = groups.get(line.passThrough.circuit);
    if (indices) indices.push(index);
    else groups.set(line.passThrough.circuit, [index]);
  });
  for (const indices of groups.values()) {
    if (indices.length < 2) return false;
    // Contiguïté : chaque indice suit le précédent de +1 (indexage gardé).
    for (let i = 1; i < indices.length; i += 1) {
      const previous = indices[i - 1];
      const current = indices[i];
      if (previous === undefined || current === undefined || current !== previous + 1) {
        return false;
      }
    }
    const first = lines[indices[0] ?? -1];
    if (first === undefined) return false;
    const signature = circuitSignature(first);
    for (const index of indices) {
      const line = lines[index];
      if (line === undefined || circuitSignature(line) !== signature) return false;
    }
  }
  return true;
}

/**
 * Retire la configuration circuit d'une ligne (jeton + mode + champs remis à
 * `null`) — utilisé par « Retirer du circuit » et par la réparation des
 * orphelins.
 */
export function clearCircuit(line: BuilderLine): BuilderLine {
  return {
    ...line,
    passThrough: {
      ...line.passThrough,
      circuit: null,
      circuit_mode: null,
      circuit_rounds: null,
      circuit_gap: null,
      circuit_rest: null,
      circuit_every: null,
      circuit_count: null,
      circuit_cap: null,
    },
  };
}

/**
 * Répare les circuits après une suppression : un groupe réduit à un seul
 * membre perd son jeton (règle backend ≥ 2 — sinon 400 au saving). La
 * suppression préserve la contiguïté, donc seul le comptage compte ici.
 */
export function repairCircuits(lines: readonly BuilderLine[]): BuilderLine[] {
  const counts = new Map<string, number>();
  for (const line of lines) {
    if (line.passThrough.circuit === null) continue;
    counts.set(line.passThrough.circuit, (counts.get(line.passThrough.circuit) ?? 0) + 1);
  }
  const orphans = new Set(
    [...counts.entries()].filter(([, count]) => count < 2).map(([token]) => token),
  );
  if (orphans.size === 0) return [...lines];
  return lines.map((line) => {
    if (line.passThrough.circuit === null || !orphans.has(line.passThrough.circuit)) return line;
    return clearCircuit(line);
  });
}

/** Déplace une ligne (monter/descendre — adaptation mobile du glisser-déposer). */
export function moveLine(
  lines: readonly BuilderLine[],
  key: string,
  direction: 'up' | 'down',
): BuilderLine[] {
  const index = lines.findIndex((line) => line.key === key);
  const target = direction === 'up' ? index - 1 : index + 1;
  if (index === -1 || target < 0 || target >= lines.length) return [...lines];
  const next = [...lines];
  const moving = next[index];
  const swap = next[target];
  if (moving === undefined || swap === undefined) return [...lines];
  next[index] = swap;
  next[target] = moving;
  return next;
}

// --- Pyramide openGym « pyramid sets » ---------------------------------------

/** Une cellule de pyramide saisie : entier 1–100 OU la chaîne « max ». */
function isPyramidCell(value: PyramidCell): value is number | 'max' {
  return (
    value === 'max' ||
    (typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 100)
  );
}

/** Cellules de pyramide de la ligne, dimensionnées sur le nombre de séries
 * (cellules vides en complément — la validation refuse une cellule vide). */
export function pyramidCellsOf(line: BuilderLine): PyramidCell[] {
  const cells = line.passThrough.pyramid;
  if (cells === null) return [];
  const sets = parseStrictInt(line.targetSets) ?? 0;
  return Array.from({ length: sets }, (_, index) => cells[index] ?? null);
}

/** Redimensionne les cellules de pyramide sur `sets` (tronque / complète). */
function resizePyramid(cells: readonly PyramidCell[] | null, sets: number): PyramidCell[] | null {
  if (cells === null) return null;
  return Array.from({ length: sets }, (_, index) => cells[index] ?? null);
}

/** Redimensionne un tableau par série (poids/repos) sur `sets` (vide = repli). */
function resizePerSet(values: readonly (number | null)[] | null, sets: number): Array<number | null> {
  return Array.from({ length: sets }, (_, index) => values?.[index] ?? null);
}

/**
 * Payload d'un tableau par série : longueur = ``sets``, cellule vide → 0
 * (« pas de plan », repli sur la valeur uniforme — convention openGym) ;
 * tableau tout à zéro (ou vide) → `null` (« all zeros is no field at all »).
 */
export function perSetPayload(
  values: readonly (number | null)[] | null,
  sets: number,
): number[] | null {
  const padded = Array.from({ length: sets }, (_, index) => values?.[index] ?? 0);
  return padded.every((value) => value === 0) ? null : padded;
}

/**
 * Bascule « Pyramide » (mode reps uniquement) : activation = une cellule par
 * série pré-remplie avec les reps uniformes courants ; désactivation = retour
 * au plat (les poids/repos par série sont CONSERVÉS — le contrat API les
 * accepte indépendamment de la pyramide).
 */
export function togglePyramid(line: BuilderLine, enabled: boolean): BuilderLine {
  if (!enabled) {
    return { ...line, passThrough: { ...line.passThrough, pyramid: null } };
  }
  const sets = parseStrictInt(line.targetSets) ?? 3;
  const reps = parseStrictInt(line.targetReps);
  return {
    ...line,
    passThrough: { ...line.passThrough, pyramid: Array.from({ length: sets }, () => reps) },
  };
}

/** Édition d'une cellule de pyramide (reps / « max » / vide). */
export function setPyramidCell(line: BuilderLine, index: number, value: PyramidCell): BuilderLine {
  const cells = pyramidCellsOf(line);
  if (index < 0 || index >= cells.length) return line;
  cells[index] = value;
  return { ...line, passThrough: { ...line.passThrough, pyramid: cells } };
}

/** Édition du poids (kg) d'une série de la pyramide. */
export function setPyramidWeightCell(
  line: BuilderLine,
  index: number,
  value: number | null,
): BuilderLine {
  const sets = parseStrictInt(line.targetSets) ?? 0;
  const values = resizePerSet(line.passThrough.pyramid_weight, sets);
  if (index < 0 || index >= values.length) return line;
  values[index] = value;
  return { ...line, passThrough: { ...line.passThrough, pyramid_weight: values } };
}

/** Édition du repos (s) d'une série de la pyramide. */
export function setPyramidRestCell(
  line: BuilderLine,
  index: number,
  value: number | null,
): BuilderLine {
  const sets = parseStrictInt(line.targetSets) ?? 0;
  const values = resizePerSet(line.passThrough.pyramid_rest, sets);
  if (index < 0 || index >= values.length) return line;
  values[index] = value;
  return { ...line, passThrough: { ...line.passThrough, pyramid_rest: values } };
}

/** Preset openGym : remplit les reps par série et ajuste le nombre de séries. */
export function applyPyramidPreset(line: BuilderLine, preset: Array<number | 'max'>): BuilderLine {
  return {
    ...line,
    targetSets: String(preset.length),
    passThrough: {
      ...line.passThrough,
      pyramid: [...preset],
      pyramid_weight: resizePerSet(line.passThrough.pyramid_weight, preset.length),
      pyramid_rest: resizePerSet(line.passThrough.pyramid_rest, preset.length),
    },
  };
}

/**
 * Changement du nombre de séries : les tableaux par série (pyramide, poids,
 * repos) sont redimensionnés — troncature si diminution, cellules vides
 * (= repli sur la valeur uniforme) si augmentation.
 */
export function withSets(line: BuilderLine, sets: string): BuilderLine {
  const count = parseStrictInt(sets) ?? 0;
  return {
    ...line,
    targetSets: sets,
    passThrough: {
      ...line.passThrough,
      pyramid: resizePyramid(line.passThrough.pyramid, count),
      pyramid_weight: resizePerSet(line.passThrough.pyramid_weight, count),
      pyramid_rest: resizePerSet(line.passThrough.pyramid_rest, count),
    },
  };
}

/**
 * Bascule reps ↔ temps : passer en mode temps DÉSACTIVE la pyramide (réservée
 * au mode reps — contrat API). Le champ XOR de l'autre mode est vidé par
 * l'appelant (miroir du `switchTargetMode` du frontend).
 */
export function withTargetMode(line: BuilderLine, mode: BuilderTargetMode): BuilderLine {
  if (mode === 'time') {
    return { ...line, targetMode: mode, passThrough: { ...line.passThrough, pyramid: null } };
  }
  return { ...line, targetMode: mode };
}

/** Texte d'une cellule de pyramide (saisie texte du builder). */
export function pyramidCellToText(value: PyramidCell): string {
  if (value === null) return '';
  return value === 'max' ? 'max' : String(value);
}

/** Saisie texte d'une cellule → cellule (vide → `null`, « max » → chaîne,
 * entier sinon ; un texte invalide est refusé — valeur précédente conservée
 * par l'appelant). */
export function parsePyramidCellText(raw: string): PyramidCell | undefined {
  const trimmed = raw.trim();
  if (trimmed === '') return null;
  if (/^max$/i.test(trimmed)) return 'max';
  const value = Number(trimmed);
  if (Number.isInteger(value)) return value;
  return undefined;
}

// --- Circuits openGym ---------------------------------------------------------

/** Brouillon du dialogue circuit : tous les champs, quel que soit le mode actif. */
export interface CircuitConfigDraft {
  mode: CircuitMode;
  rounds: number | null;
  /**
   * Repos ENTRE stations : NON édité dans le dialogue (un circuit s'enchaîne)
   * — forcé à 0 au saving en mode circuit, remis à `null` dans les autres
   * modes (le contrat backend n'accepte pas le champ hors mode).
   */
  gap: number | null;
  rest: number | null;
  every: number | null;
  count: number | null;
  cap: number | null;
}

/** Défauts d'un nouveau circuit : 3 tours, enchaînement (gap 0), repos 90 s. */
export const DEFAULT_CIRCUIT_CONFIG: CircuitConfigDraft = {
  mode: 'circuit',
  rounds: 3,
  gap: 0,
  rest: 90,
  every: null,
  count: null,
  cap: null,
};

/** Entier dans la plage [min, max] (champs requis des modes horlogés). */
function isIntInRange(value: number | null, min: number, max: number): boolean {
  return value !== null && Number.isInteger(value) && value >= min && value <= max;
}

/**
 * Configuration NETTE : seuls les champs du mode actif sont conservés (le
 * backend refuse les champs d'un autre mode). Mode circuit : gap FORCÉ à 0 —
 * l'enchaînement entre stations est la définition même du circuit.
 */
export function cleanCircuitDraft(draft: CircuitConfigDraft): CircuitConfigDraft {
  if (draft.mode === 'circuit') {
    return { ...draft, every: null, count: null, cap: null, gap: 0 };
  }
  if (draft.mode === 'emom') return { ...draft, rounds: null, gap: null, rest: null, cap: null };
  return { ...draft, rounds: null, gap: null, rest: null, every: null, count: null };
}

/** Validation locale des plages du contrat (même ordre que le backend). */
export function validateCircuitDraft(draft: CircuitConfigDraft): string | null {
  if (draft.mode === 'circuit') {
    if (!isIntInRange(draft.rounds, 1, 50)) return 'settings.workouts.builder.circuit.invalidRounds';
    if (draft.rest !== null && !isIntInRange(draft.rest, 0, 600)) {
      return 'settings.workouts.builder.circuit.invalidRest';
    }
    return null;
  }
  if (draft.mode === 'emom') {
    if (!isIntInRange(draft.every, 10, 600)) return 'settings.workouts.builder.circuit.invalidEvery';
    if (!isIntInRange(draft.count, 1, 99)) return 'settings.workouts.builder.circuit.invalidCount';
    return null;
  }
  if (!isIntInRange(draft.cap, 60, 3600)) return 'settings.workouts.builder.circuit.invalidCap';
  return null;
}

/** Configuration du dialogue → champs circuit d'une ligne (jeton posé à part). */
export function circuitPassThroughFields(
  config: CircuitConfigDraft,
): Pick<
  BuilderPassThrough,
  | 'circuit_mode'
  | 'circuit_rounds'
  | 'circuit_gap'
  | 'circuit_rest'
  | 'circuit_every'
  | 'circuit_count'
  | 'circuit_cap'
> {
  return {
    circuit_mode: config.mode,
    circuit_rounds: config.rounds,
    circuit_gap: config.gap,
    circuit_rest: config.rest,
    circuit_every: config.every,
    circuit_count: config.count,
    circuit_cap: config.cap,
  };
}

/** Brouillon de configuration d'un groupe existant (édition), ou `null`. */
export function circuitDraftOf(line: BuilderLine): CircuitConfigDraft | null {
  if (!isInCircuit(line)) return null;
  const c = line.passThrough;
  return {
    mode: c.circuit_mode as CircuitMode,
    rounds: c.circuit_rounds,
    gap: c.circuit_gap,
    rest: c.circuit_rest,
    every: c.circuit_every,
    count: c.circuit_count,
    cap: c.circuit_cap,
  };
}

/** Sélection contiguë ≥ 2 (règle backend) — indices croissants du plan. */
export function contiguousSelection(indices: readonly number[]): boolean {
  if (indices.length < 2) return false;
  return indices.every((value, i) => {
    const previous = indices[i - 1];
    return i === 0 || (previous !== undefined && value === previous + 1);
  });
}

/**
 * Validation locale avant envoi (plages du contrat openGym + XOR reps/temps) ;
 * renvoie la clé i18n du premier écart, ou `null` si tout est valide.
 */
export function validateBuilderLines(lines: readonly BuilderLine[]): string | null {
  for (const line of lines) {
    const sets = parseStrictInt(line.targetSets);
    if (sets === null || sets < 1 || sets > 10) return 'settings.workouts.builder.invalidSets';
    const reps = parseStrictInt(line.targetReps);
    const seconds = parseStrictInt(line.targetSeconds);
    if (reps !== null && seconds !== null) return 'settings.workouts.builder.invalidBoth';
    if (line.targetReps.trim() !== '' && reps === null) {
      return 'settings.workouts.builder.invalidReps';
    }
    if (reps !== null && (reps < 1 || reps > 100)) {
      return 'settings.workouts.builder.invalidReps';
    }
    if (line.targetSeconds.trim() !== '' && seconds === null) {
      return 'settings.workouts.builder.invalidSeconds';
    }
    if (seconds !== null && (seconds < 5 || seconds > 3600)) {
      return 'settings.workouts.builder.invalidSeconds';
    }
    const weight = parseDecimal(line.targetWeight);
    if (line.targetWeight.trim() !== '' && weight === null) {
      return 'settings.workouts.builder.invalidWeight';
    }
    if (weight !== null && (weight < 0 || weight > 9999.99)) {
      return 'settings.workouts.builder.invalidWeight';
    }
    const rest = parseStrictInt(line.restSeconds);
    if (line.restSeconds.trim() !== '' && rest === null) {
      return 'settings.workouts.builder.invalidRest';
    }
    if (rest !== null && (rest < 0 || rest > 3600)) {
      return 'settings.workouts.builder.invalidRest';
    }
    // « pyramid sets » : chaque cellule de reps doit être saisie (entier
    // 1–100 ou « max ») ; poids/repos par série dans les plages du contrat.
    if (line.passThrough.pyramid !== null) {
      for (const cell of line.passThrough.pyramid) {
        if (!isPyramidCell(cell)) return 'settings.workouts.builder.invalidPyramid';
      }
    }
    for (const weight of line.passThrough.pyramid_weight ?? []) {
      if (weight !== null && (weight < 0 || weight > 9999.99)) {
        return 'settings.workouts.builder.invalidPyramidWeight';
      }
    }
    for (const restCell of line.passThrough.pyramid_rest ?? []) {
      if (restCell !== null && (!Number.isInteger(restCell) || restCell < 0 || restCell > 3600)) {
        return 'settings.workouts.builder.invalidPyramidRest';
      }
    }
  }
  if (!circuitGroupsValid(lines)) return 'settings.workouts.builder.circuit.invalidGroup';
  return null;
}

/**
 * Payload `PUT /workouts/{id}/exercises/` : liste COMPLÈTE dans l'ordre
 * affiché. Ligne circuit : séries forcées à 1, repos à 0, pyramide `null`
 * (portés par le circuit) ; champs passés en passerelle conservés tels quels.
 */
export function buildExerciseInputs(lines: readonly BuilderLine[]): WorkoutExerciseInput[] {
  return lines.map((line) => {
    const inCircuit = isInCircuit(line);
    const sets = parseStrictInt(line.targetSets) ?? 1;
    const reps = parseStrictInt(line.targetReps);
    const seconds = parseStrictInt(line.targetSeconds);
    const weight = parseDecimal(line.targetWeight);
    const rest = parseStrictInt(line.restSeconds);
    const c = line.passThrough;
    return {
      exercise: line.exerciseId,
      target_sets: inCircuit ? 1 : sets,
      // XOR garanti par la validation : une seule cible au plus.
      target_reps: line.targetMode === 'reps' ? reps : null,
      target_seconds: line.targetMode === 'time' ? seconds : null,
      target_weight: weight,
      rest_seconds: inCircuit ? 0 : rest,
      // « pyramid sets » openGym : la pyramide n'est envoyée que si elle est
      // active (la validation garantit des cellules saisies) ; poids/repos par
      // série normalisés (« tout à zéro → null », cellule vide → 0 = repli),
      // indépendants du toggle.
      pyramid: inCircuit || c.pyramid === null ? null : c.pyramid.filter(isPyramidCell),
      pyramid_weight: inCircuit ? null : perSetPayload(c.pyramid_weight, sets),
      pyramid_rest: inCircuit ? null : perSetPayload(c.pyramid_rest, sets),
      circuit: c.circuit,
      circuit_mode: c.circuit_mode,
      circuit_rounds: c.circuit_rounds,
      circuit_gap: c.circuit_gap,
      circuit_rest: c.circuit_rest,
      circuit_every: c.circuit_every,
      circuit_count: c.circuit_count,
      circuit_cap: c.circuit_cap,
      parameters: c.parameters,
    };
  });
}