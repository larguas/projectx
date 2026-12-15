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
 * Champs passés en passerelle (pyramide, configuration circuit, paramètres) :
 * conservés tels quels — leur édition UI arrive en phase 7d.
 */

import type { CircuitMode, WorkoutExercise, WorkoutExerciseInput } from './workoutApi';

/** Mode de cible d'une ligne : répétitions OU durée (jamais les deux). */
export type BuilderTargetMode = 'reps' | 'time';

/** Champs non édités en 7c — conservés tels quels jusqu'au payload. */
export interface BuilderPassThrough {
  pyramid: (number | 'max')[] | null;
  pyramid_weight: number[] | null;
  pyramid_rest: number[] | null;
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
      pyramid: inCircuit ? null : c.pyramid,
      pyramid_weight: inCircuit ? null : c.pyramid_weight,
      pyramid_rest: inCircuit ? null : c.pyramid_rest,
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