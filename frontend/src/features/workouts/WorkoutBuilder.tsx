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
import { ChevronDown, GripVertical, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { ApiError } from '@/api/client'
import { queryKeys } from '@/api/queryKeys'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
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

import { ExercisePickerDialog } from './ExercisePickerDialog'
import { replaceWorkoutExercises, updateWorkout, type Workout } from './workoutApi'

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
  /** Séries cibles (1–10, requis). */
  targetSets: number
  /** Mode actif : détermine quel champ (reps ou durée) est saisi. */
  targetMode: TargetMode
  /** Répétitions cibles (1–100) — `null` si effacé ou en mode temps. */
  targetReps: number | null
  /** Durée cible en secondes (5–3600) — `null` si effacé ou en mode reps. */
  targetSeconds: number | null
  /** Poids cible en kg (0–9999.99) — `null` si non prescrit (0 = poids du corps). */
  targetWeight: number | null
  /** Repos entre séries en secondes (0–3600) — `null` = défaut plateforme 90 s. */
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
  /** Médias de l'exercice (miniature de la ligne) — référence compacte enrichie. */
  imageUrl: string | null
  animationUrl: string | null
}

/** Patch éditable d'une ligne (le mode de cible passe par un handler dédié, XOR). */
type LinePatch = Partial<
  Pick<BuilderLine, 'targetSets' | 'targetReps' | 'targetSeconds' | 'targetWeight' | 'restSeconds'>
>

/** Champ numérique effaçable : vide (ou non numérique) → `null` (champs optionnels). */
function parseNullableNumber(raw: string): number | null {
  const trimmed = raw.trim()
  if (trimmed === '') return null
  const value = Number(trimmed)
  return Number.isFinite(value) ? value : null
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
        // Médias de la référence compacte (miniature de la ligne).
        imageUrl: line.exercise.image_url ?? null,
        animationUrl: line.exercise.animation_url ?? null,
      })),
  )
  const [pickerOpen, setPickerOpen] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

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
        imageUrl: exercise.image_url ?? null,
        animationUrl: exercise.animation_url ?? null,
      },
    ])
  }

  const removeLine = (key: string) => {
    setLines((current) => current.filter((line) => line.key !== key))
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
          ),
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
          lines.map((line) => ({
            exercise: line.exerciseId,
            target_sets: line.targetSets,
            target_reps: line.targetReps,
            target_seconds: line.targetSeconds,
            target_weight: line.targetWeight,
            rest_seconds: line.restSeconds,
            // « pyramid sets » openGym : la pyramide n'est envoyée que si le
            // toggle est actif (la validation ci-dessus garantit des cellules
            // saisies) ; poids/repos par série normalisés (« tout à zéro →
            // null », cellule vide → 0 = repli), indépendants du toggle.
            pyramid: line.pyramid === null ? null : line.pyramid.filter(isPyramidCell),
            pyramid_weight: perSetPayload(line.pyramidWeight, line.targetSets),
            pyramid_rest: perSetPayload(line.pyramidRest, line.targetSets),
          })),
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
 * reps.
 */
function SortableLine({
  line,
  order,
  onChange,
  onModeChange,
  onSetsChange,
  onPyramidToggle,
  onPyramidCell,
  onPyramidWeightCell,
  onPyramidRestCell,
  onPyramidPreset,
  onRemove,
}: {
  line: BuilderLine
  order: number
  onChange: (patch: LinePatch) => void
  onModeChange: (mode: TargetMode) => void
  onSetsChange: (sets: number) => void
  onPyramidToggle: (enabled: boolean) => void
  onPyramidCell: (index: number, value: PyramidCell) => void
  onPyramidWeightCell: (index: number, value: number | null) => void
  onPyramidRestCell: (index: number, value: number | null) => void
  onPyramidPreset: (preset: Array<number | 'max'>) => void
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
          {line.movementType ? (
            <Badge variant="secondary" className="text-xs">
              {t(`exercises.movementTypes.${line.movementType}`)}
            </Badge>
          ) : null}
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
        {line.targetMode === 'reps' ? (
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

        <label className="flex items-center gap-1.5 text-sm text-muted-foreground">
          {t('workouts.builder.restSeconds')}
          <Input
            type="number"
            min={0}
            max={3600}
            value={line.restSeconds ?? ''}
            onChange={(event) => onChange({ restSeconds: parseNullableNumber(event.target.value) })}
            placeholder={t('workouts.builder.restDefault')}
            className="h-8 w-32 text-center"
            aria-label={t('workouts.builder.restSecondsLabel', { exercise: line.exerciseName })}
          />
        </label>
      </div>

      {/* Table « Pyramide » openGym : une sous-ligne par série (reps ou
          « Max », poids, repos) — visible en mode reps quand le toggle est
          actif. Les poids/repos par série restent éditables via la table ;
          une cellule vide retombe sur la valeur uniforme de la ligne. */}
      {line.targetMode === 'reps' && line.pyramid !== null ? (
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
