import type { PlanRow, WorkoutPlan } from './runApi';

/** Nature d'une étape du lecteur : un exercice isolé ou un circuit complet. */
export type RunStepKind = 'exercise' | 'circuit';

/** Configuration du circuit (telle que résolue par le backend). */
type CircuitInfo = NonNullable<PlanRow['circuit']>;

/**
 * Une étape du lecteur guidé : l'unité de progression.
 *
 * Deux rythmes selon la nature de l'étape (demande produit) :
 * - EXERCICE isolé (repos entre chaque série) : validation SÉRIE PAR SÉRIE —
 *   on valide le réel d'une série, le repos prescrit démarre, puis la série
 *   suivante ; l'étape se termine quand toutes ses séries sont journalisées.
 * - CIRCUIT (enchaînement sans repos entre les séries) : validation TOUR PAR
 *   TOUR — chaque tour journalise toutes les stations d'un coup (une série
 *   par station, `set_number` = numéro de tour), puis le repos entre tours
 *   (`circuit.rest`) démarre. Convention de données : une ligne circuit porte
 *   `target_sets` = `circuit_rounds` (une série par tour).
 * Les lignes d'un même circuit (même `token`) forment une seule étape ; une
 * ligne hors circuit forme une étape autonome.
 */
export interface RunStep {
  /** Identifiant client stable (ligne ou jeton de circuit). */
  key: string;
  kind: RunStepKind;
  /** Lignes du plan comprises dans l'étape (ordre du plan). */
  rows: PlanRow[];
  totalSets: number;
  loggedSets: number;
  /**
   * Repos (secondes) à déclencher après la validation de l'étape : le repos
   * entre tours du circuit s'il est prescrit, sinon le repos résolu de la
   * dernière série (défaut plateforme 90 s résolu côté backend).
   */
  restSeconds: number;
  circuit: CircuitInfo | null;
}

/** État d'affichage d'une étape, dérivé des journaux + des démarrages clients. */
export type StepState = 'todo' | 'started' | 'done';

/** Aplatit les séries d'une étape avec leur ligne (ordre du plan). */
export function stepSets(step: RunStep): { row: PlanRow; set: PlanRow['sets'][number] }[] {
  return step.rows.flatMap((row) => row.sets.map((set) => ({ row, set })));
}

/**
 * Construit les étapes du lecteur depuis le plan résolu.
 *
 * Regroupement par jeton de circuit : toutes les lignes partagent le même
 * `circuit.token` ; l'étape prend la position de sa première ligne. Le repos
 * après validation suit la règle documentée sur {@link RunStep.restSeconds}.
 */
export function buildSteps(plan: WorkoutPlan): RunStep[] {
  interface Group {
    key: string;
    kind: RunStepKind;
    rows: PlanRow[];
  }
  const groups: Group[] = [];
  const byToken = new Map<string, Group>();
  for (const row of plan.rows) {
    const token = row.circuit?.token;
    if (token == null) {
      groups.push({ key: `row-${row.order}`, kind: 'exercise', rows: [row] });
      continue;
    }
    const existing = byToken.get(token);
    if (existing) {
      existing.rows.push(row);
    } else {
      const group: Group = { key: `circuit-${token}`, kind: 'circuit', rows: [row] };
      byToken.set(token, group);
      groups.push(group);
    }
  }
  return groups.map(({ key, kind, rows }) => {
    const sets = rows.flatMap((row) => row.sets);
    const last = sets[sets.length - 1];
    const circuit = rows[0]?.circuit ?? null;
    const restSeconds =
      kind === 'circuit' && circuit != null && circuit.rest != null && circuit.rest > 0
        ? circuit.rest
        : (last?.rest_seconds ?? 0);
    return {
      key,
      kind,
      rows,
      totalSets: sets.length,
      loggedSets: sets.filter((set) => set.log !== null).length,
      restSeconds,
      circuit,
    };
  });
}

/**
 * État d'une étape : terminée si toutes ses séries sont journalisées ; en cours
 * si l'utilisateur l'a démarrée OU si elle porte déjà des journaux (rechargement
 * de page : l'état client « démarrée » est perdu, les séries validées non).
 */
export function stepState(step: RunStep, started: ReadonlySet<string>): StepState {
  if (step.totalSets > 0 && step.loggedSets === step.totalSets) return 'done';
  if (step.loggedSets > 0 || started.has(step.key)) return 'started';
  return 'todo';
}

/** Première étape non terminée (celle que le lecteur met en avant). */
export function focusStep(steps: RunStep[]): RunStep | null {
  return steps.find((step) => stepState(step, new Set()) !== 'done') ?? null;
}

/** Série courante d'une étape en cours : la première NON journalisée. */
export interface CurrentSetRef {
  row: PlanRow;
  set: PlanRow['sets'][number];
  /** Index de la série dans le plateau aplati de l'étape. */
  flatIndex: number;
}

/**
 * Première série non journalisée d'une étape (ordre du plan), avec sa ligne et
 * son index aplati — la série que le lecteur guidé propose de valider ensuite
 * (exercice isolé : un tour = une série). `null` quand toutes les séries sont
 * journalisées.
 */
export function currentSet(step: RunStep): CurrentSetRef | null {
  let flatIndex = 0;
  for (const row of step.rows) {
    for (const set of row.sets) {
      if (set.log === null) return { row, set, flatIndex };
      flatIndex += 1;
    }
  }
  return null;
}

/**
 * Nombre de tours matérialisés d'une étape circuit (0 hors circuit).
 *
 * Convention : une ligne circuit porte `target_sets` = `circuit_rounds` — le
 * tour N est la série N de chaque station. Les anciens plans (1 série par
 * ligne) ne portent donc qu'un seul tour : le recréer pour bénéficier de la
 * validation tour par tour. Le MAX est pris sur les lignes (un groupe peut
 * théoriquement mêler des tailles — la règle de groupe n'exige pas des
 * `target_sets` identiques).
 */
export function circuitRoundCount(step: RunStep): number {
  if (step.kind !== 'circuit') return 0;
  return step.rows.reduce((max, row) => Math.max(max, row.sets.length), 0);
}

/** Le tour `round` (1-based) d'un circuit est-il complet (toutes ses stations journalisées) ? */
export function isRoundComplete(step: RunStep, round: number): boolean {
  let seen = false;
  for (const row of step.rows) {
    const set = row.sets.find((candidate) => candidate.set_number === round);
    if (set === undefined) continue;
    seen = true;
    if (set.log === null) return false;
  }
  return seen;
}

/**
 * Séries NON journalisées d'une étape (ordre du plateau aplati) — le lot que
 * journalise la fin anticipée (« Fin de l'exercice » / « Fin du circuit » :
 * l'athlète abandonne ou arrête l'étape pour une raison X ou Y ; les séries
 * restantes sont proposées à 0, modifiables, puis validées).
 */
export function remainingSets(
  step: RunStep,
): { row: PlanRow; set: PlanRow['sets'][number] }[] {
  return stepSets(step).filter(({ set }) => set.log === null);
}

/**
 * Clé d'un SEGMENT démarré (« Début série N » / « Début du tour N ») : l'état
 * client qui sait si le chrono de la série courante (exercice isolé) ou du tour
 * courant (circuit) tourne. Chaque segment a son « Début » / « Fin » — le
 * « Début » de l'étape démarre le premier segment (série 1 / tour 1).
 */
export function setSegmentKey(step: RunStep, rowOrder: number, setNumber: number): string {
  return `${step.key}:set:${rowOrder}:${setNumber}`;
}

export function roundSegmentKey(step: RunStep, round: number): string {
  return `${step.key}:round:${round}`;
}

/**
 * Tour courant d'un circuit : le premier non entièrement journalisé (1-based),
 * `null` quand tous les tours sont validés.
 */
export function currentRound(step: RunStep): number | null {
  const count = circuitRoundCount(step);
  for (let round = 1; round <= count; round += 1) {
    if (!isRoundComplete(step, round)) return round;
  }
  return null;
}

/** Séries d'un tour de circuit (une par station, ordre du plan) — le lot à journaliser. */
export function roundSets(
  step: RunStep,
  round: number,
): { row: PlanRow; set: PlanRow['sets'][number] }[] {
  return step.rows.flatMap((row) => {
    const set = row.sets.find((candidate) => candidate.set_number === round);
    return set === undefined ? [] : [{ row, set }];
  });
}