import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useDndContext,
  useSensor,
  useSensors,
} from '@dnd-kit/core'
import type { DragEndEvent } from '@dnd-kit/core'
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { useQueryClient } from '@tanstack/react-query'
import { ChevronDown, GripVertical, Pencil, Plus, Repeat, Trash2, Unlink } from 'lucide-react'
import { toast } from 'sonner'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { ApiError } from '@/api/client'
import { queryKeys } from '@/api/queryKeys'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { SegmentedControl } from '@/components/ui/segmented-control'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { athleteDisplayName } from '@/features/athletes/athleteDisplay'
import { useAuthorizedAthletes } from '@/features/athletes/useAuthorizedAthletes'
import { authErrorMessage } from '@/features/authentication/authErrors'
import { ExerciseThumbnail } from '@/features/exercises/ExerciseThumbnail'
import type { Exercise, MovementType } from '@/features/exercises/exerciseApi'

import { CircuitDialog, DEFAULT_CIRCUIT_CONFIG, type CircuitConfigDraft } from './CircuitDialog'
import { circuitModeLabel, circuitSummary, type CircuitConfigValues } from './circuitDisplay'
import { ExercisePickerDialog } from './ExercisePickerDialog'
import { parseNullableNumber } from './workoutFormat'
import {
  replaceWorkoutExercises,
  updateWorkout,
  type CircuitMode,
  type Workout,
  type WorkoutExercise,
} from './workoutApi'

/** Valeur du sélecteur « sans sportif ». */
const NO_ATHLETE = 'none'

/**
 * Mode de la cible d'une ligne (modèle openGym) : répétitions (1–100) OU temps
 * (5–3600 s, isométriques). Le XOR est garanti côté UI : basculer de mode vide
 * l'autre champ.
 */
type TargetMode = 'reps' | 'time'

/**
 * Cible de reps d'une série : entier 1–100 OU « max » (« autant que possible »,
 * `PYRAMID_MAX` d'openGym). `null` = cellule non renseignée (blocage validation).
 */
type PyramidCell = number | 'max' | null

/** Ligne locale du constructeur (non sauvegardée tant que « Enregistrer »). */
interface BuilderLine {
  /** Clé stable de la ligne : `id` d'une ligne existante, sinon UUID local. */
  key: string
  exerciseId: string
  exerciseName: string
  movementType?: MovementType
  /** Séries cibles (1–10, requis) — forcé à 1 au payload d'une ligne circuit
   * (les TOURS portent le nombre de passages). */
  targetSets: number
  /** Mode actif : détermine quel champ (reps ou durée) est saisi. */
  targetMode: TargetMode
  /** Répétitions cibles (1–100) — `null` si effacé ou en mode temps. */
  targetReps: number | null
  /** Durée cible en secondes (5–3600) — `null` si effacé ou en mode reps. */
  targetSeconds: number | null
  /** Poids cible en kg (0–9999.99) — `null` si non prescrit (0 = poids du corps). */
  targetWeight: number | null
  /** Repos entre séries en secondes (0–3600) — `null` = défaut plateforme 90 s.
   * Forcé à 0 au payload d'une ligne circuit (la pause vit entre les tours). */
  restSeconds: number | null
  /**
   * « Pyramid sets » openGym : cibles de reps PAR série (une cellule par
   * série, longueur synchronisée sur ``targetSets``) — `null` = toggle
   * désactivé (reps uniformes). Mode reps uniquement.
   */
  pyramid: PyramidCell[] | null
  /** Poids prévus par série (kg) — longueur = ``targetSets`` ; vide/0 = repli
   * sur le poids uniforme (convention openGym : 0 = « pas de plan »). */
  pyramidWeight: Array<number | null>
  /** Repos prévus par série (s) — longueur = ``targetSets`` ; vide/0 = repli
   * sur le repos uniforme. Indépendants du toggle pyramide (contrat API). */
  pyramidRest: Array<number | null>
  /**
   * Circuits openGym : jeton de groupe partagé par les lignes CONSÉCUTIVES
   * d'un même circuit (≥ 2) — `null` = hors circuit. La configuration
   * (mode + champs propres au mode) est recopiée sur TOUS les membres du
   * groupe (modèle `sgCircuit` d'openGym).
   */
  circuit: string | null
  /** Mode du circuit — `null` = hors circuit. */
  circuitMode: CircuitMode | null
  /** Tours du mode « circuit » (1–50) — `null` = hors mode. */
  circuitRounds: number | null
  /** Repos ENTRE stations du mode « circuit » (0–300 s) — 0/`null` = enchaînement sans pause. */
  circuitGap: number | null
  /** Repos ENTRE tours du mode « circuit » (0–600 s). */
  circuitRest: number | null
  /** Marque de temps du mode « emom » (10–600 s). */
  circuitEvery: number | null
  /** Minutes totales du mode « emom » (1–99). */
  circuitCount: number | null
  /** Temps imparti du mode « amrap » (60–3600 s). */
  circuitCap: number | null
  /** Médias de l'exercice (miniature de la ligne) — référence compacte enrichie. */
  imageUrl: string | null
  animationUrl: string | null
}

/** Patch éditable d'une ligne (le mode de cible passe par un handler dédié, XOR). */
type LinePatch = Partial<
  Pick<BuilderLine, 'targetSets' | 'targetReps' | 'targetSeconds' | 'targetWeight' | 'restSeconds'>
>

/** État du dialogue de configuration d'un circuit : création (depuis la
 * sélection de lignes) ou édition d'un groupe existant (jeton). */
type CircuitDialogState =
  | { variant: 'create'; initial: CircuitConfigDraft }
  | { variant: 'edit'; token: string; initial: CircuitConfigDraft }

/** Signature de la configuration d'une ligne (cohérence du groupe de circuit). */
function circuitSignature(line: BuilderLine): string {
  return JSON.stringify([
    line.circuitMode,
    line.circuitRounds,
    line.circuitGap,
    line.circuitRest,
    line.circuitEvery,
    line.circuitCount,
    line.circuitCap,
  ])
}

/** Configuration d'affichage d'une ligne (résumé du badge circuit). */
function circuitValues(line: BuilderLine): CircuitConfigValues {
  return {
    mode: line.circuitMode,
    rounds: line.circuitRounds,
    gap: line.circuitGap,
    rest: line.circuitRest,
    every: line.circuitEvery,
    count: line.circuitCount,
    cap: line.circuitCap,
  }
}

/** Champs circuit d'une ligne hors circuit (jeton + mode + configuration à `null`). */
const NO_CIRCUIT: Pick<
  BuilderLine,
  | 'circuit'
  | 'circuitMode'
  | 'circuitRounds'
  | 'circuitGap'
  | 'circuitRest'
  | 'circuitEvery'
  | 'circuitCount'
  | 'circuitCap'
> = {
  circuit: null,
  circuitMode: null,
  circuitRounds: null,
  circuitGap: null,
  circuitRest: null,
  circuitEvery: null,
  circuitCount: null,
  circuitCap: null,
}

/** Configuration du dialogue → champs circuit d'une ligne (le jeton est posé à part). */
function circuitLineFields(
  config: CircuitConfigDraft,
): Pick<
  BuilderLine,
  | 'circuitMode'
  | 'circuitRounds'
  | 'circuitGap'
  | 'circuitRest'
  | 'circuitEvery'
  | 'circuitCount'
  | 'circuitCap'
> {
  return {
    circuitMode: config.mode,
    circuitRounds: config.rounds,
    circuitGap: config.gap,
    circuitRest: config.rest,
    circuitEvery: config.every,
    circuitCount: config.count,
    circuitCap: config.cap,
  }
}

/** Champs circuit d'une ligne pour le payload de sauvegarde (contrat d'entrée). */
function circuitPayload(line: BuilderLine): {
  circuit: string | null
  circuit_mode: CircuitMode | null
  circuit_rounds: number | null
  circuit_gap: number | null
  circuit_rest: number | null
  circuit_every: number | null
  circuit_count: number | null
  circuit_cap: number | null
} {
  return {
    circuit: line.circuit,
    circuit_mode: line.circuitMode,
    circuit_rounds: line.circuitRounds,
    circuit_gap: line.circuitGap,
    circuit_rest: line.circuitRest,
    circuit_every: line.circuitEvery,
    circuit_count: line.circuitCount,
    circuit_cap: line.circuitCap,
  }
}

/**
 * Tous les groupes de circuit sont-ils valides — ≥ 2 lignes CONSÉCUTIVES à
 * configuration identique (règle backend `_validate_circuit_groups`) ? La
 * suppression répare les groupes orphelins ; seul le glisser-déposer peut
 * briser la contiguïté : la validation au saving le signale alors plutôt
 * qu'un 400.
 */
function circuitGroupsValid(lines: BuilderLine[]): boolean {
  const groups = new Map<string, number[]>()
  lines.forEach((line, index) => {
    if (line.circuit === null) return
    const indices = groups.get(line.circuit)
    if (indices) indices.push(index)
    else groups.set(line.circuit, [index])
  })
  for (const indices of groups.values()) {
    if (indices.length < 2) return false
    const contiguous = indices.every((value, i) => i === 0 || value === indices[i - 1] + 1)
    if (!contiguous) return false
    const signature = circuitSignature(lines[indices[0]])
    if (!indices.every((index) => circuitSignature(lines[index]) === signature)) return false
  }
  return true
}

/**
 * Répare les circuits après une suppression : un groupe dont il ne reste
 * qu'un membre ne peut pas former de circuit (règle backend ≥ 2) — il perd
 * son jeton, sinon le saving renverrait un 400. La suppression préserve la
 * contiguïté (un bloc consécutif le reste après retrait), donc le seul
 * comptage est nécessaire ici.
 */
function repairCircuits(lines: BuilderLine[]): BuilderLine[] {
  const counts = new Map<string, number>()
  for (const line of lines) {
    if (line.circuit === null) continue
    counts.set(line.circuit, (counts.get(line.circuit) ?? 0) + 1)
  }
  const orphans = new Set(
    [...counts.entries()].filter(([, count]) => count < 2).map(([token]) => token),
  )
  if (orphans.size === 0) return lines
  return lines.map((line) =>
    line.circuit !== null && orphans.has(line.circuit) ? { ...line, ...NO_CIRCUIT } : line,
  )
}

/** Le circuit d'une ligne est-il identique à l'original (dirty check) ? */
function circuitUnchanged(line: BuilderLine, original: WorkoutExercise): boolean {
  return (
    (line.circuit ?? null) === (original.circuit ?? null) &&
    (line.circuitMode ?? null) === (original.circuit_mode ?? null) &&
    (line.circuitRounds ?? null) === (original.circuit_rounds ?? null) &&
    (line.circuitGap ?? null) === (original.circuit_gap ?? null) &&
    (line.circuitRest ?? null) === (original.circuit_rest ?? null) &&
    (line.circuitEvery ?? null) === (original.circuit_every ?? null) &&
    (line.circuitCount ?? null) === (original.circuit_count ?? null) &&
    (line.circuitCap ?? null) === (original.circuit_cap ?? null)
  )
}

/** Presets openGym (`PYRAMID_PRESETS`) : remplissent les reps par série — et
 * ajustent le nombre de séries à la longueur du preset (le tableau EST la
 * liste des séries, comme `flatFromPyramid`). */
const PYRAMID_PRESETS: Array<Array<number | 'max'>> = [
  [12, 10, 8, 6],
  [6, 8, 10, 12],
  [12, 10, 8, 10, 12],
  [12, 8, 6, 'max', 12],
]

/** Libellé lisible d'un preset (« 12 · 10 · 8 · 6 », « Max » pour la chaîne). */
function pyramidPresetLabel(preset: Array<number | 'max'>): string {
  return preset.map((cell) => (cell === 'max' ? 'Max' : cell)).join(' · ')
}

/** Une cellule de pyramide valide : entier 1–100 OU la chaîne « max ». */
function isPyramidCell(value: PyramidCell): value is number | 'max' {
  return (
    value === 'max' ||
    (typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 100)
  )
}

/** Redimensionne les cellules de pyramide sur `sets` (tronque / complète par du vide). */
function resizePyramid(cells: readonly PyramidCell[] | null, sets: number): PyramidCell[] | null {
  if (cells === null) return null
  return Array.from({ length: sets }, (_, index) => cells[index] ?? null)
}

/** Redimensionne un tableau par série (poids/repos) sur `sets` (vide = repli). */
function resizePerSet(values: Array<number | null>, sets: number): Array<number | null> {
  return Array.from({ length: sets }, (_, index) => values[index] ?? null)
}

/**
 * Payload d'un tableau par série : longueur = ``sets``, cellule vide → 0
 * (« pas de plan », repli sur la valeur uniforme — convention openGym) ;
 * tableau tout à zéro (ou vide) → `null` (« all zeros is no field at all »).
 */
function perSetPayload(values: readonly (number | null)[], sets: number): number[] | null {
  const padded = Array.from({ length: sets }, (_, index) => values[index] ?? 0)
  return padded.every((value) => value === 0) ? null : padded
}

/** Clé de comparaison (dirty check) : la pyramide normalisée d'une ligne. */
function pyramidKey(
  pyramid: readonly PyramidCell[] | null,
  pyramidWeight: readonly (number | null)[],
  pyramidRest: readonly (number | null)[],
  sets: number,
): string {
  return JSON.stringify([
    pyramid === null ? null : resizePyramid(pyramid, sets),
    perSetPayload(pyramidWeight, sets),
    perSetPayload(pyramidRest, sets),
  ])
}

/**
 * Constructeur d'entraînement (F08) : exercices réordonnables par
 * glisser-déposer (dnd-kit, capteur clavier inclus), ajout via un picker de
 * bibliothèque (recherche serveur, facettes, « Charger plus »), prescription
 * openGym par ligne — séries (1–10), répétitions (1–100) OU temps (5–3600 s),
 * poids (kg) et repos (s, défaut 90 s). L'enregistrement remplace INTÉGRALEMENT
 * les lignes via `PUT /workouts/{id}/exercises/` et met à jour le nom / le
 * sportif / les notes du plan.
 */
export function WorkoutBuilder({ workout, onBack }: { workout: Workout; onBack: () => void }) {
  const { t } = useTranslation()
  const { data: athletes } = useAuthorizedAthletes()

  const [name, setName] = useState(workout.name)
  const [notes, setNotes] = useState(workout.notes ?? '')
  const [athleteId, setAthleteId] = useState(workout.athlete?.id ?? NO_ATHLETE)
  const [lines, setLines] = useState<BuilderLine[]>(() =>
    [...workout.exercises]
      .sort((a, b) => a.order - b.order)
      .map((line) => ({
        key: line.id,
        exerciseId: line.exercise.id,
        exerciseName: line.exercise.name,
        movementType: line.exercise.movement_type,
        targetSets: line.target_sets,
        // Mode « temps » si la ligne existante porte une durée (sinon reps).
        targetMode: line.target_seconds != null ? 'time' : 'reps',
        targetReps: line.target_reps ?? null,
        targetSeconds: line.target_seconds ?? null,
        targetWeight: line.target_weight ?? null,
        restSeconds: line.rest_seconds ?? null,
        // « pyramid sets » openGym : reflétés tels quels (tableaux redimensionnés
        // sur les séries — le backend garantit les longueurs, on s'aligne).
        pyramid: line.pyramid == null ? null : resizePyramid(line.pyramid, line.target_sets),
        pyramidWeight: resizePerSet(line.pyramid_weight ?? [], line.target_sets),
        pyramidRest: resizePerSet(line.pyramid_rest ?? [], line.target_sets),
        // Circuits openGym : jeton + mode + configuration reflétés tels quels
        // (la cohérence du groupe est garantie par le backend à l'écriture).
        circuit: line.circuit ?? null,
        circuitMode: line.circuit_mode ?? null,
        circuitRounds: line.circuit_rounds ?? null,
        circuitGap: line.circuit_gap ?? null,
        circuitRest: line.circuit_rest ?? null,
        circuitEvery: line.circuit_every ?? null,
        circuitCount: line.circuit_count ?? null,
        circuitCap: line.circuit_cap ?? null,
        // Médias de la référence compacte (miniature de la ligne).
        imageUrl: line.exercise.image_url ?? null,
        animationUrl: line.exercise.animation_url ?? null,
      })),
  )
  const [pickerOpen, setPickerOpen] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  // Sélection de lignes (clés) pour la création d'un circuit openGym.
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set())
  // Dialogue de configuration d'un circuit — `null` = fermé.
  const [circuitDialog, setCircuitDialog] = useState<CircuitDialogState | null>(null)

  // La liste des plans est mise à jour après chaque enregistrement réussi.
  const queryClient = useQueryClient()

  // Capteurs souris/tactile + clavier (espace : saisir/déposer, flèches : déplacer).
  const sensors = useSensors(
    useSensor(PointerSensor),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )

  const onDragEnd = (event: DragEndEvent) => {
    const { active, over } = event
    if (!over || active.id === over.id) return
    setLines((current) => {
      const oldIndex = current.findIndex((line) => line.key === active.id)
      const newIndex = current.findIndex((line) => line.key === over.id)
      if (oldIndex === -1 || newIndex === -1) return current
      const next = [...current]
      const [moved] = next.splice(oldIndex, 1)
      next.splice(newIndex, 0, moved)
      return next
    })
  }

  /**
   * Ajout depuis le picker : défauts openGym du contrat — 3 séries de 10
   * répétitions (mode reps), repos 90 s, poids non prescrit. Les médias de
   * l'exercice (objet complet du picker) alimentent la miniature de la ligne.
   */
  const addExercise = (exercise: Exercise) => {
    if (lines.some((line) => line.exerciseId === exercise.id)) return
    setLines((current) => [
      ...current,
      {
        key: crypto.randomUUID(),
        exerciseId: exercise.id,
        exerciseName: exercise.name,
        movementType: exercise.movement_type,
        targetSets: 3,
        targetMode: 'reps',
        targetReps: 10,
        targetSeconds: null,
        targetWeight: null,
        restSeconds: 90,
        pyramid: null,
        pyramidWeight: resizePerSet([], 3),
        pyramidRest: resizePerSet([], 3),
        // Hors circuit par défaut : la sélection de lignes regroupe ensuite.
        ...NO_CIRCUIT,
        imageUrl: exercise.image_url ?? null,
        animationUrl: exercise.animation_url ?? null,
      },
    ])
  }

  /** Suppression d'une ligne : les groupes de circuit orphelins sont défaits. */
  const removeLine = (key: string) => {
    setLines((current) => repairCircuits(current.filter((line) => line.key !== key)))
    setSelected((current) => {
      if (!current.has(key)) return current
      const next = new Set(current)
      next.delete(key)
      return next
    })
  }

  const updateLine = (key: string, patch: LinePatch) => {
    setLines((current) => current.map((line) => (line.key === key ? { ...line, ...patch } : line)))
  }

  /**
   * Changement du nombre de séries : les tableaux par série (pyramide, poids,
   * repos) sont redimensionnés — troncature si diminution, cellules vides
   * (= repli sur la valeur uniforme) si augmentation.
   */
  const changeTargetSets = (key: string, sets: number) => {
    setLines((current) =>
      current.map((line) =>
        line.key === key
          ? {
              ...line,
              targetSets: sets,
              pyramid: resizePyramid(line.pyramid, sets),
              pyramidWeight: resizePerSet(line.pyramidWeight, sets),
              pyramidRest: resizePerSet(line.pyramidRest, sets),
            }
          : line,
      ),
    )
  }

  /**
   * Bascule « Pyramide » (mode reps uniquement) : activation = une cellule par
   * série pré-remplie avec les reps uniformes courants ; désactivation =
   * retour au plat (les poids/repos par série sont CONSERVÉS — contrairement
   * à openGym, aucune donnée saisie n'est perdue silencieusement, et le
   * contrat API les accepte indépendamment de la pyramide).
   */
  const togglePyramid = (key: string, enabled: boolean) => {
    setLines((current) =>
      current.map((line) =>
        line.key === key
          ? {
              ...line,
              pyramid: enabled
                ? Array.from({ length: line.targetSets }, () => line.targetReps)
                : null,
            }
          : line,
      ),
    )
  }

  /** Édition d'une cellule de la table pyramide (reps, poids ou repos). */
  const updatePyramidCell = (key: string, index: number, value: PyramidCell) => {
    setLines((current) =>
      current.map((line) =>
        line.key === key && line.pyramid !== null
          ? {
              ...line,
              pyramid: line.pyramid.map((cell, i) => (i === index ? value : cell)),
            }
          : line,
      ),
    )
  }

  const updatePyramidWeightCell = (key: string, index: number, value: number | null) => {
    setLines((current) =>
      current.map((line) =>
        line.key === key
          ? {
              ...line,
              pyramidWeight: line.pyramidWeight.map((cell, i) => (i === index ? value : cell)),
            }
          : line,
      ),
    )
  }

  const updatePyramidRestCell = (key: string, index: number, value: number | null) => {
    setLines((current) =>
      current.map((line) =>
        line.key === key
          ? {
              ...line,
              pyramidRest: line.pyramidRest.map((cell, i) => (i === index ? value : cell)),
            }
          : line,
      ),
    )
  }

  /** Preset openGym : remplit les reps par série et ajuste le nombre de séries. */
  const applyPyramidPreset = (key: string, preset: Array<number | 'max'>) => {
    setLines((current) =>
      current.map((line) =>
        line.key === key
          ? {
              ...line,
              targetSets: preset.length,
              pyramid: [...preset],
              pyramidWeight: resizePerSet(line.pyramidWeight, preset.length),
              pyramidRest: resizePerSet(line.pyramidRest, preset.length),
            }
          : line,
      ),
    )
  }

  /** Bascule reps ↔ temps : l'autre champ est vidé (XOR garanti côté UI).
   * Passer en mode temps DÉSACTIVE la pyramide (réservée au mode reps). */
  const switchTargetMode = (key: string, mode: TargetMode) => {
    setLines((current) =>
      current.map((line) =>
        line.key === key
          ? mode === 'reps'
            ? { ...line, targetMode: mode, targetSeconds: null }
            : { ...line, targetMode: mode, targetReps: null, pyramid: null }
          : line,
      ),
    )
  }

  // --- Circuits openGym -----------------------------------------------------
  // Modèle du groupe (`sgCircuit` d'openGym) : des lignes CONSÉCUTIVES (≥ 2)
  // partagent un jeton + une configuration identiques. La sélection de lignes
  // (cases à cocher) regroupe ; le dialogue configure le mode. Sur une ligne
  // circuit, séries / repos / pyramide sont masqués et forcés au payload
  // (1 série par tour, repos 0, pyramide `null`) : le nombre de passages vit
  // dans les TOURS, la pause dans le repos ENTRE tours (pas de pause entre
  // exercices — un circuit s'enchaîne).

  /** Bascule la sélection d'une ligne (création de circuit). */
  const toggleSelect = (key: string, checked: boolean) => {
    setSelected((current) => {
      const next = new Set(current)
      if (checked) next.add(key)
      else next.delete(key)
      return next
    })
  }

  /** Ouvre le dialogue de création : la sélection doit former un bloc consécutif. */
  const openCreateCircuit = () => {
    const indices = lines
      .map((line, index) => (selected.has(line.key) ? index : -1))
      .filter((index) => index >= 0)
    const contiguous = indices.every((value, i) => i === 0 || value === indices[i - 1] + 1)
    if (indices.length < 2 || !contiguous) {
      toast(t('workouts.builder.circuit.nonContiguous'))
      return
    }
    setCircuitDialog({ variant: 'create', initial: DEFAULT_CIRCUIT_CONFIG })
  }

  /** Ouvre l'édition de configuration du groupe dont la ligne est membre. */
  const openEditCircuit = (key: string) => {
    const line = lines.find((candidate) => candidate.key === key)
    if (!line || line.circuit === null || line.circuitMode === null) return
    setCircuitDialog({
      variant: 'edit',
      token: line.circuit,
      initial: {
        mode: line.circuitMode,
        rounds: line.circuitRounds,
        gap: line.circuitGap,
        rest: line.circuitRest,
        every: line.circuitEvery,
        count: line.circuitCount,
        cap: line.circuitCap,
      },
    })
  }

  /** Application du dialogue : création (lignes sélectionnées) ou édition (tout le groupe). */
  const submitCircuit = (config: CircuitConfigDraft) => {
    if (circuitDialog === null) return
    if (circuitDialog.variant === 'create') {
      const token = crypto.randomUUID()
      setLines((current) =>
        current.map((line) =>
          selected.has(line.key) ? { ...line, circuit: token, ...circuitLineFields(config) } : line,
        ),
      )
      setSelected(new Set())
    } else {
      const { token } = circuitDialog
      setLines((current) =>
        current.map((line) =>
          line.circuit === token ? { ...line, ...circuitLineFields(config) } : line,
        ),
      )
    }
    setCircuitDialog(null)
  }

  /** Retire tous les membres d'un groupe du circuit (jeton + configuration remis à `null`). */
  const ungroupCircuit = (key: string) => {
    const token = lines.find((candidate) => candidate.key === key)?.circuit
    if (token === null || token === undefined) return
    setLines((current) =>
      current.map((line) => (line.circuit === token ? { ...line, ...NO_CIRCUIT } : line)),
    )
  }

  // Les lignes ont-elles changé par rapport à l'état chargé ? (dirty = lignes ou méta)
  const linesChanged = useMemo(() => {
    const original = [...workout.exercises].sort((a, b) => a.order - b.order)
    if (original.length !== lines.length) return true
    return lines.some(
      (line, index) =>
        line.exerciseId !== original[index].exercise.id ||
        line.targetSets !== original[index].target_sets ||
        (line.targetReps ?? null) !== (original[index].target_reps ?? null) ||
        (line.targetSeconds ?? null) !== (original[index].target_seconds ?? null) ||
        (line.targetWeight ?? null) !== (original[index].target_weight ?? null) ||
        (line.restSeconds ?? null) !== (original[index].rest_seconds ?? null) ||
        // « pyramid sets » : comparaison sur la forme NORMALISÉE (tableaux
        // pads sur les séries, tout à zéro → null) des deux côtés.
        pyramidKey(line.pyramid, line.pyramidWeight, line.pyramidRest, line.targetSets) !==
          pyramidKey(
            original[index].pyramid ?? null,
            original[index].pyramid_weight ?? [],
            original[index].pyramid_rest ?? [],
            original[index].target_sets,
          ) ||
        // « circuits » openGym : jeton + mode + configuration comparés aussi.
        !circuitUnchanged(line, original[index]),
    )
  }, [lines, workout])

  const metaDirty =
    name !== workout.name ||
    notes !== (workout.notes ?? '') ||
    athleteId !== (workout.athlete?.id ?? NO_ATHLETE)
  const dirty = metaDirty || linesChanged

  /**
   * Validation locale avant envoi (plages du contrat openGym + XOR reps/temps) ;
   * le backend reste l'autorité (400 `validation` géré proprement ci-dessous).
   */
  const validateLines = (): string | null => {
    for (const line of lines) {
      if (!Number.isInteger(line.targetSets) || line.targetSets < 1 || line.targetSets > 10) {
        return t('workouts.builder.invalidSets')
      }
      if (line.targetReps !== null && line.targetSeconds !== null) {
        return t('workouts.builder.invalidBoth')
      }
      if (
        line.targetReps !== null &&
        (!Number.isInteger(line.targetReps) || line.targetReps < 1 || line.targetReps > 100)
      ) {
        return t('workouts.builder.invalidReps')
      }
      if (
        line.targetSeconds !== null &&
        (!Number.isInteger(line.targetSeconds) ||
          line.targetSeconds < 5 ||
          line.targetSeconds > 3600)
      ) {
        return t('workouts.builder.invalidSeconds')
      }
      if (line.targetWeight !== null && (line.targetWeight < 0 || line.targetWeight > 9999.99)) {
        return t('workouts.builder.invalidWeight')
      }
      if (
        line.restSeconds !== null &&
        (!Number.isInteger(line.restSeconds) || line.restSeconds < 0 || line.restSeconds > 3600)
      ) {
        return t('workouts.builder.invalidRest')
      }
      // « pyramid sets » : chaque cellule de reps doit être saisie (entier
      // 1–100 ou « Max ») ; poids/repos par série dans les plages du contrat.
      if (line.pyramid !== null && !line.pyramid.every(isPyramidCell)) {
        return t('workouts.builder.invalidPyramid')
      }
      if (
        line.pyramidWeight.some((weight) => weight !== null && (weight < 0 || weight > 9999.99))
      ) {
        return t('workouts.builder.invalidPyramidWeight')
      }
      if (
        line.pyramidRest.some(
          (rest) => rest !== null && (!Number.isInteger(rest) || rest < 0 || rest > 3600),
        )
      ) {
        return t('workouts.builder.invalidPyramidRest')
      }
    }
    // Circuits : la règle backend (≥ 2 lignes consécutives à configuration
    // identique) est vérifiée avant envoi — le glisser-déposer peut briser la
    // contiguïté d'un groupe ; on refuse alors plutôt que de renvoyer un 400.
    if (!circuitGroupsValid(lines)) {
      return t('workouts.builder.circuit.invalidGroup')
    }
    return null
  }

  const onSave = async () => {
    if (saving) return // Protection contre le double envoi.
    const validationError = validateLines()
    if (validationError) {
      setFormError(validationError)
      return
    }
    setSaving(true)
    setFormError(null)
    try {
      await updateWorkout(workout.id, {
        name: name.trim() || workout.name,
        notes: notes.trim() || undefined,
        athlete: athleteId === NO_ATHLETE ? null : athleteId,
      })
      // Remplacement intégral dès que les lignes ont changé — y compris pour
      // vider le plan (PUT avec une liste vide).
      if (linesChanged) {
        await replaceWorkoutExercises(
          workout.id,
          lines.map((line) => {
            // Ligne circuit : séries, repos et pyramide sont PORTÉS PAR LE
            // CIRCUIT (les tours portent le nombre de passages, le repos
            // entre tours la pause, l'enchaînement interdit la pyramide) —
            // le payload force donc 1 série par tour, repos 0 et pyramide
            // `null`. L'état local est préservé : au retrait du circuit, les
            // valeurs redeviennent éditables et repartent telles quelles.
            const inCircuit = line.circuit !== null && line.circuitMode !== null
            return {
              exercise: line.exerciseId,
              target_sets: inCircuit ? 1 : line.targetSets,
              target_reps: line.targetReps,
              target_seconds: line.targetSeconds,
              target_weight: line.targetWeight,
              rest_seconds: inCircuit ? 0 : line.restSeconds,
              // « pyramid sets » openGym : la pyramide n'est envoyée que si le
              // toggle est actif (la validation ci-dessus garantit des cellules
              // saisies) ; poids/repos par série normalisés (« tout à zéro →
              // null », cellule vide → 0 = repli), indépendants du toggle.
              pyramid: inCircuit
                ? null
                : line.pyramid === null
                  ? null
                  : line.pyramid.filter(isPyramidCell),
              pyramid_weight: inCircuit ? null : perSetPayload(line.pyramidWeight, line.targetSets),
              pyramid_rest: inCircuit ? null : perSetPayload(line.pyramidRest, line.targetSets),
              // « circuits » openGym : jeton + mode + configuration (toujours
              // présents — `null` hors circuit, comme la pyramide).
              ...circuitPayload(line),
            }
          }),
        )
      }
      toast(t('workouts.saved'))
      void queryClient.invalidateQueries({ queryKey: queryKeys.workouts.all })
      onBack()
    } catch (error) {
      setFormError(
        error instanceof ApiError && error.code === 'forbidden'
          ? t('workouts.errors.forbidden')
          : authErrorMessage(error, {
              network: t('auth.errors.network'),
              fallback: t('auth.errors.server'),
            }),
      )
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-6">
      <Button variant="ghost" size="sm" onClick={onBack}>
        {t('workouts.builder.back')}
      </Button>

      <Card>
        <CardHeader>
          <CardTitle>{t('workouts.builder.title')}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-5">
          {formError ? (
            <p
              role="alert"
              className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
            >
              {formError}
            </p>
          ) : null}

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label htmlFor="builder-name" className="text-sm font-medium">
                {t('workouts.form.nameLabel')}
              </label>
              <Input
                id="builder-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="builder-athlete" className="text-sm font-medium">
                {t('workouts.form.athleteLabel')}
              </label>
              <Select value={athleteId} onValueChange={setAthleteId}>
                <SelectTrigger id="builder-athlete">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NO_ATHLETE}>{t('workouts.form.noAthlete')}</SelectItem>
                  {(athletes ?? []).map((athlete) => (
                    <SelectItem key={athlete.id} value={athlete.id}>
                      {athleteDisplayName(athlete)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="builder-notes" className="text-sm font-medium">
              {t('workouts.form.notesLabel')}
            </label>
            <Textarea
              id="builder-notes"
              rows={2}
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
            />
          </div>

          {/* Ajout d'un exercice depuis la bibliothèque (picker : recherche serveur,
              facettes, « Charger plus »). */}
          <div>
            <Button variant="secondary" onClick={() => setPickerOpen(true)}>
              <Plus className="size-4" aria-hidden />
              {t('workouts.builder.addExercise')}
            </Button>
          </div>

          {/* Barre de sélection (circuits openGym) : visible dès qu'au moins
              une ligne est cochée ; « Créer un circuit » exige ≥ 2 lignes
              consécutives (la règle backend). */}
          {selected.size > 0 ? (
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border/60 bg-muted/40 px-3 py-2">
              <span className="text-sm text-muted-foreground">
                {t('workouts.builder.circuit.selectedCount', { count: selected.size })}
              </span>
              <div className="ml-auto flex items-center gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={openCreateCircuit}
                  disabled={selected.size < 2}
                >
                  <Repeat className="size-4" aria-hidden />
                  {t('workouts.builder.circuit.create')}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>
                  {t('workouts.builder.circuit.clearSelection')}
                </Button>
              </div>
            </div>
          ) : null}

          {/* Lignes réordonnables (dnd-kit, accessible au clavier). */}
          {lines.length === 0 ? (
            <p className="rounded-xl border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">
              {t('workouts.builder.emptyLines')}
            </p>
          ) : (
            <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
              <SortableContext
                items={lines.map((line) => line.key)}
                strategy={verticalListSortingStrategy}
              >
                <ul aria-label={t('workouts.builder.linesListLabel')} className="space-y-2">
                  {lines.map((line, index) => (
                    <SortableLine
                      key={line.key}
                      line={line}
                      order={index + 1}
                      selected={selected.has(line.key)}
                      selectable={lines.length >= 2}
                      onToggleSelect={(checked) => toggleSelect(line.key, checked)}
                      onChange={(patch) => updateLine(line.key, patch)}
                      onModeChange={(mode) => switchTargetMode(line.key, mode)}
                      onSetsChange={(sets) => changeTargetSets(line.key, sets)}
                      onPyramidToggle={(enabled) => togglePyramid(line.key, enabled)}
                      onPyramidCell={(cellIndex, value) =>
                        updatePyramidCell(line.key, cellIndex, value)
                      }
                      onPyramidWeightCell={(cellIndex, value) =>
                        updatePyramidWeightCell(line.key, cellIndex, value)
                      }
                      onPyramidRestCell={(cellIndex, value) =>
                        updatePyramidRestCell(line.key, cellIndex, value)
                      }
                      onPyramidPreset={(preset) => applyPyramidPreset(line.key, preset)}
                      onEditCircuit={() => openEditCircuit(line.key)}
                      onUngroupCircuit={() => ungroupCircuit(line.key)}
                      onRemove={() => removeLine(line.key)}
                    />
                  ))}
                </ul>
              </SortableContext>
            </DndContext>
          )}

          <ExercisePickerDialog
            open={pickerOpen}
            onOpenChange={setPickerOpen}
            addedExerciseIds={lines.map((line) => line.exerciseId)}
            onSelect={addExercise}
          />

          {/* Dialogue de configuration d'un circuit (création depuis la
              sélection, ou édition d'un groupe existant) — monté seulement
              quand il est ouvert (brouillon frais à chaque ouverture). */}
          {circuitDialog === null ? null : (
            <CircuitDialog
              open
              onOpenChange={(open) => {
                if (!open) setCircuitDialog(null)
              }}
              variant={circuitDialog.variant}
              initial={circuitDialog.initial}
              onSubmit={submitCircuit}
            />
          )}

          <div className="flex items-center justify-end gap-3 border-t border-border pt-4">
            {dirty ? (
              <span className="text-sm text-muted-foreground">{t('workouts.builder.unsaved')}</span>
            ) : null}
            <Button onClick={() => void onSave()} disabled={saving || !dirty}>
              {saving ? t('workouts.saving') : t('workouts.builder.save')}
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}

/**
 * Ligne réordonnable du constructeur : poignée de drag, miniature de
 * l'exercice, nom + badge, puis la prescription openGym — séries (1–10),
 * bascule de mode « Répétitions » / « Temps » (XOR), poids (kg) et repos (s,
 * défaut plateforme 90 s), et table « Pyramide » (cibles par série) en mode
 * reps. Sur une ligne MEMBRE d'un circuit, séries / repos / pyramide sont
 * masqués (portés par le circuit) — seule la cible PAR TOUR reste éditable.
 */
function SortableLine({
  line,
  order,
  selected,
  selectable,
  onToggleSelect,
  onChange,
  onModeChange,
  onSetsChange,
  onPyramidToggle,
  onPyramidCell,
  onPyramidWeightCell,
  onPyramidRestCell,
  onPyramidPreset,
  onEditCircuit,
  onUngroupCircuit,
  onRemove,
}: {
  line: BuilderLine
  order: number
  /** Ligne cochée pour la création d'un circuit. */
  selected: boolean
  /** La sélection n'a de sens qu'à partir de 2 lignes (taille minimale d'un circuit). */
  selectable: boolean
  onToggleSelect: (checked: boolean) => void
  onChange: (patch: LinePatch) => void
  onModeChange: (mode: TargetMode) => void
  onSetsChange: (sets: number) => void
  onPyramidToggle: (enabled: boolean) => void
  onPyramidCell: (index: number, value: PyramidCell) => void
  onPyramidWeightCell: (index: number, value: number | null) => void
  onPyramidRestCell: (index: number, value: number | null) => void
  onPyramidPreset: (preset: Array<number | 'max'>) => void
  onEditCircuit: () => void
  onUngroupCircuit: () => void
  onRemove: () => void
}) {
  const { t } = useTranslation()
  const { active, over } = useDndContext()
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: line.key,
  })

  // Saisie intermédiaire du poids (« 22. » ne doit pas être écrasée par le
  // rendu contrôlé) : buffer local, remis à zéro au blur.
  const [weightDraft, setWeightDraft] = useState<string | null>(null)

  // Ligne de destination du glissement en cours : retour visuel utile au
  // réordonnancement clavier (on voit où l'exercice atterrira).
  const isDropTarget = Boolean(active && over && over.id !== active.id && over.id === line.key)

  // Ligne MEMBRE d'un circuit : séries, repos et pyramide sont MASQUÉS — le
  // nombre de passages est porté par les TOURS du circuit, la pause par le
  // repos ENTRE tours, l'enchaînement interdit la pyramide. L'état local est
  // conservé (les contrôles réapparaissent au retrait du circuit) ; le
  // payload de sauvegarde force 1 série / repos 0 / pyramide `null` (cf.
  // `onSave`).
  const inCircuit = line.circuit !== null && line.circuitMode !== null

  // Résumé lisible du circuit (mode + configuration) — affiché à côté du
  // badge, même formulation que la page détail (`circuitDisplay`).
  const circuitSummaryText = inCircuit ? circuitSummary(circuitValues(line), t) : null

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={`rounded-xl border bg-card px-3 py-2.5 ${
        isDragging
          ? 'z-10 border-ring shadow-lg'
          : isDropTarget
            ? 'border-ring/50'
            : 'border-border/60'
      }`}
    >
      <div className="flex items-center gap-3">
        {/* Case de sélection (circuits) : le regroupement se fait au plan,
            pas ligne à ligne — on coche plusieurs lignes puis « Créer un
            circuit ». Masquée sous 2 lignes (pas de circuit possible). */}
        {selectable ? (
          <Checkbox
            checked={selected}
            onCheckedChange={(checked) => onToggleSelect(checked === true)}
            aria-label={t('workouts.builder.circuit.selectLine', { exercise: line.exerciseName })}
            className="shrink-0"
          />
        ) : null}

        <button
          type="button"
          className="flex h-8 w-8 shrink-0 cursor-grab items-center justify-center rounded-lg text-muted-foreground hover:bg-muted active:cursor-grabbing"
          aria-label={t('workouts.builder.dragHandle', { exercise: line.exerciseName })}
          {...attributes}
          {...listeners}
        >
          <GripVertical className="size-4" aria-hidden />
        </button>

        <span className="w-6 shrink-0 text-center text-sm tabular-nums text-muted-foreground">
          {order}
        </span>

        {/* Miniature de l'exercice (animation en boucle si présente, photo
            sinon, placeholder neutre) — composants F08 réutilisés tels quels. */}
        <ExerciseThumbnail
          animationUrl={line.animationUrl}
          imageUrl={line.imageUrl}
          name={line.exerciseName}
          className="size-10"
        />

        <div className="min-w-0 flex-1 space-y-0.5">
          <p className="truncate text-sm font-medium">{line.exerciseName}</p>
          <div className="flex flex-wrap items-center gap-1.5">
            {line.movementType ? (
              <Badge variant="secondary" className="text-xs">
                {t(`exercises.movementTypes.${line.movementType}`)}
              </Badge>
            ) : null}
            {/* Badge circuit (openGym) : mode + configuration du groupe, avec
                les actions « modifier la configuration » et « retirer du
                circuit » (le groupe entier suit). */}
            {line.circuit !== null && line.circuitMode !== null ? (
              <>
                <Badge variant="outline" className="gap-1 text-xs font-normal">
                  <Repeat className="size-3" aria-hidden />
                  {circuitModeLabel(line.circuitMode, t)}
                </Badge>
                {circuitSummaryText ? (
                  <span className="text-xs text-muted-foreground">{circuitSummaryText}</span>
                ) : null}
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-6 text-muted-foreground"
                  onClick={onEditCircuit}
                  aria-label={t('workouts.builder.circuit.editConfig', {
                    exercise: line.exerciseName,
                  })}
                >
                  <Pencil className="size-3.5" aria-hidden />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-6 text-muted-foreground"
                  onClick={onUngroupCircuit}
                  aria-label={t('workouts.builder.circuit.ungroup', {
                    exercise: line.exerciseName,
                  })}
                >
                  <Unlink className="size-3.5" aria-hidden />
                </Button>
              </>
            ) : null}
          </div>
        </div>

        <Button
          variant="ghost"
          size="icon"
          className="shrink-0 text-destructive hover:bg-destructive/10 hover:text-destructive"
          onClick={onRemove}
          aria-label={t('workouts.builder.removeLine', { exercise: line.exerciseName })}
        >
          <Trash2 className="size-4" aria-hidden />
        </Button>
      </div>

      {/* Prescription openGym : séries, mode reps/temps (XOR), poids, repos. */}
      <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-2 pl-11">
        {/* Séries masquées sur une ligne circuit : le nombre de passages est
            porté par les TOURS du circuit (cf. commentaire `inCircuit`). */}
        {inCircuit ? null : (
          <label className="flex items-center gap-1.5 text-sm text-muted-foreground">
            {t('workouts.builder.targetSets')}
            <Input
              type="number"
              min={1}
              max={10}
              value={line.targetSets}
              onChange={(event) => onSetsChange(Number(event.target.value) || 0)}
              className="h-8 w-16 text-center"
              aria-label={t('workouts.builder.targetSetsLabel', { exercise: line.exerciseName })}
            />
          </label>
        )}

        <SegmentedControl
          value={line.targetMode}
          onValueChange={onModeChange}
          options={[
            { value: 'reps', label: t('workouts.builder.modeReps') },
            { value: 'time', label: t('workouts.builder.modeTime') },
          ]}
          aria-label={t('workouts.builder.modeLabel')}
          className="h-8"
        />

        {/* « Pyramide » openGym : cibles par série (mode reps uniquement —
            la pyramide est interdite en mode temps, contrat API). */}
        {/* Pyramide masquée sur une ligne circuit (l'enchaînement l'interdit ;
            le payload la force à `null`). */}
        {line.targetMode === 'reps' && !inCircuit ? (
          <div className="flex items-center gap-1.5">
            <span className="text-sm text-muted-foreground">{t('workouts.builder.pyramid')}</span>
            <Switch
              checked={line.pyramid !== null}
              onCheckedChange={onPyramidToggle}
              aria-label={t('workouts.builder.pyramidToggleLabel', {
                exercise: line.exerciseName,
              })}
            />
          </div>
        ) : null}

        {line.targetMode === 'reps' ? (
          <label className="flex items-center gap-1.5 text-sm text-muted-foreground">
            {t('workouts.builder.targetReps')}
            <Input
              type="number"
              min={1}
              max={100}
              value={line.targetReps ?? ''}
              onChange={(event) =>
                onChange({ targetReps: parseNullableNumber(event.target.value) })
              }
              className="h-8 w-20 text-center"
              aria-label={t('workouts.builder.targetRepsLabel', { exercise: line.exerciseName })}
            />
          </label>
        ) : (
          <label className="flex items-center gap-1.5 text-sm text-muted-foreground">
            {t('workouts.builder.targetSeconds')}
            <Input
              type="number"
              min={5}
              max={3600}
              value={line.targetSeconds ?? ''}
              onChange={(event) =>
                onChange({ targetSeconds: parseNullableNumber(event.target.value) })
              }
              className="h-8 w-20 text-center"
              aria-label={t('workouts.builder.targetSecondsLabel', { exercise: line.exerciseName })}
            />
          </label>
        )}

        <label className="flex items-center gap-1.5 text-sm text-muted-foreground">
          {t('workouts.builder.targetWeight')}
          <Input
            type="number"
            step={0.25}
            min={0}
            max={9999.99}
            value={weightDraft ?? line.targetWeight ?? ''}
            onChange={(event) => {
              setWeightDraft(event.target.value)
              onChange({ targetWeight: parseNullableNumber(event.target.value) })
            }}
            onBlur={() => setWeightDraft(null)}
            className="h-8 w-24 text-center"
            aria-label={t('workouts.builder.targetWeightLabel', { exercise: line.exerciseName })}
          />
        </label>

        {/* Repos masqué sur une ligne circuit : la pause vit au niveau du
            circuit (repos ENTRE tours) ; le payload force 0. */}
        {inCircuit ? null : (
          <label className="flex items-center gap-1.5 text-sm text-muted-foreground">
            {t('workouts.builder.restSeconds')}
            <Input
              type="number"
              min={0}
              max={3600}
              value={line.restSeconds ?? ''}
              onChange={(event) =>
                onChange({ restSeconds: parseNullableNumber(event.target.value) })
              }
              placeholder={t('workouts.builder.restDefault')}
              className="h-8 w-32 text-center"
              aria-label={t('workouts.builder.restSecondsLabel', { exercise: line.exerciseName })}
            />
          </label>
        )}
      </div>

      {/* Table « Pyramide » openGym : une sous-ligne par série (reps ou
          « Max », poids, repos) — visible en mode reps quand le toggle est
          actif. Les poids/repos par série restent éditables via la table ;
          une cellule vide retombe sur la valeur uniforme de la ligne. */}
      {line.targetMode === 'reps' && !inCircuit && line.pyramid !== null ? (
        <PyramidSetEditor
          line={line}
          exerciseName={line.exerciseName}
          onCellChange={onPyramidCell}
          onWeightChange={onPyramidWeightCell}
          onRestChange={onPyramidRestCell}
          onPreset={onPyramidPreset}
        />
      ) : null}
    </li>
  )
}

/**
 * Table « pyramid sets » openGym d'une ligne : une sous-ligne par série avec
 * [reps (1–100 ou « Max »)] [poids kg] [repos s]. Cellule vide = repli sur la
 * valeur uniforme de la ligne (convention openGym : 0 = « pas de plan »). Le
 * menu « Presets » remplit les reps par série et ajuste le nombre de séries à
 * la longueur du preset (le tableau EST la liste des séries).
 */
function PyramidSetEditor({
  line,
  exerciseName,
  onCellChange,
  onWeightChange,
  onRestChange,
  onPreset,
}: {
  line: BuilderLine
  exerciseName: string
  onCellChange: (index: number, value: PyramidCell) => void
  onWeightChange: (index: number, value: number | null) => void
  onRestChange: (index: number, value: number | null) => void
  onPreset: (preset: Array<number | 'max'>) => void
}) {
  const { t } = useTranslation()
  // Les tableaux par série sont synchronisés sur `targetSets` par les handlers
  // du constructeur ; `pyramid` fait foi pour le nombre de lignes affichées.
  const cells = line.pyramid ?? []

  return (
    <div className="mt-2.5 space-y-1.5 rounded-lg border border-border/60 bg-muted/30 px-3 py-2">
      {/* En-têtes de colonnes — desktop uniquement : en mobile les sous-lignes
          se replient sur deux rangées, l'alignement des colonnes casserait ;
          chaque cellule porte alors son propre libellé visible. */}
      <div className="hidden items-center gap-2 text-xs font-medium text-muted-foreground sm:flex">
        <span className="w-14 shrink-0">{t('workouts.builder.pyramidSetHeader')}</span>
        <span className="w-36 shrink-0">{t('workouts.builder.pyramidRepsHeader')}</span>
        <span className="w-24 shrink-0">{t('workouts.builder.pyramidWeightHeader')}</span>
        <span className="w-24 shrink-0">{t('workouts.builder.pyramidRestHeader')}</span>
      </div>

      {cells.map((cell, index) => (
        <div key={index} className="flex flex-wrap items-end gap-2">
          <span className="w-14 shrink-0 pb-1 text-xs text-muted-foreground">
            {t('workouts.builder.pyramidSetN', { n: index + 1 })}
          </span>

          {/* Reps de la série : valeur numérique OU « Max » (bascule). */}
          <div className="flex w-36 shrink-0 flex-col gap-0.5">
            <span className="text-xs text-muted-foreground sm:hidden">
              {t('workouts.builder.pyramidRepsHeader')}
            </span>
            <div className="flex items-center gap-1">
              <Input
                type="number"
                min={1}
                max={100}
                value={cell === 'max' ? '' : (cell ?? '')}
                disabled={cell === 'max'}
                onChange={(event) => onCellChange(index, parseNullableNumber(event.target.value))}
                className="h-7 flex-1 text-center text-sm disabled:opacity-50"
                aria-label={t('workouts.builder.pyramidRepsCellLabel', {
                  exercise: exerciseName,
                  n: index + 1,
                })}
              />
              <Button
                type="button"
                variant={cell === 'max' ? 'secondary' : 'ghost'}
                size="sm"
                className="h-7 shrink-0 px-2 text-xs"
                aria-pressed={cell === 'max'}
                aria-label={t('workouts.builder.pyramidMaxCellLabel', {
                  exercise: exerciseName,
                  n: index + 1,
                })}
                onClick={() => onCellChange(index, cell === 'max' ? null : 'max')}
              >
                {t('workouts.builder.maxTarget')}
              </Button>
            </div>
          </div>

          {/* Poids prévu (kg) — vide/0 = repli sur le poids uniforme : la
              valeur 0 s'affiche comme une case vide (convention openGym
              « 0 = pas de plan », cf. l'indication sous la table). */}
          <div className="flex w-24 shrink-0 flex-col gap-0.5">
            <span className="text-xs text-muted-foreground sm:hidden">
              {t('workouts.builder.pyramidWeightHeader')}
            </span>
            <Input
              type="number"
              step={0.25}
              min={0}
              max={9999.99}
              value={line.pyramidWeight[index] || ''}
              onChange={(event) => onWeightChange(index, parseNullableNumber(event.target.value))}
              className="h-7 w-24 text-center text-sm"
              aria-label={t('workouts.builder.pyramidWeightCellLabel', {
                exercise: exerciseName,
                n: index + 1,
              })}
            />
          </div>

          {/* Repos prévu (s) — vide/0 = repli sur le repos uniforme. */}
          <div className="flex w-24 shrink-0 flex-col gap-0.5">
            <span className="text-xs text-muted-foreground sm:hidden">
              {t('workouts.builder.pyramidRestHeader')}
            </span>
            <Input
              type="number"
              min={0}
              max={3600}
              value={line.pyramidRest[index] || ''}
              onChange={(event) => onRestChange(index, parseNullableNumber(event.target.value))}
              className="h-7 w-24 text-center text-sm"
              aria-label={t('workouts.builder.pyramidRestCellLabel', {
                exercise: exerciseName,
                n: index + 1,
              })}
            />
          </div>
        </div>
      ))}

      {/* Presets openGym + rappel du repli. */}
      <div className="flex flex-wrap items-center gap-2 pt-1">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="sm" className="h-7 px-2 text-xs">
              {t('workouts.builder.pyramidPresets')}
              <ChevronDown className="size-3" aria-hidden />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            {PYRAMID_PRESETS.map((preset) => (
              <DropdownMenuItem key={pyramidPresetLabel(preset)} onClick={() => onPreset(preset)}>
                {pyramidPresetLabel(preset)}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <span className="text-xs text-muted-foreground">{t('workouts.builder.pyramidHint')}</span>
      </div>
    </div>
  )
}
