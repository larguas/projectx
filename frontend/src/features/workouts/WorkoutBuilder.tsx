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
import { GripVertical, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { ApiError } from '@/api/client'
import { queryKeys } from '@/api/queryKeys'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { SegmentedControl } from '@/components/ui/segmented-control'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { athleteDisplayName } from '@/features/athletes/athleteDisplay'
import { useAuthorizedAthletes } from '@/features/athletes/useAuthorizedAthletes'
import { authErrorMessage } from '@/features/authentication/authErrors'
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
   * répétitions (mode reps), repos 90 s, poids non prescrit.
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
      },
    ])
  }

  const removeLine = (key: string) => {
    setLines((current) => current.filter((line) => line.key !== key))
  }

  const updateLine = (key: string, patch: LinePatch) => {
    setLines((current) => current.map((line) => (line.key === key ? { ...line, ...patch } : line)))
  }

  /** Bascule reps ↔ temps : l'autre champ est vidé (XOR garanti côté UI). */
  const switchTargetMode = (key: string, mode: TargetMode) => {
    setLines((current) =>
      current.map((line) =>
        line.key === key
          ? mode === 'reps'
            ? { ...line, targetMode: mode, targetSeconds: null }
            : { ...line, targetMode: mode, targetReps: null }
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
        (line.restSeconds ?? null) !== (original[index].rest_seconds ?? null),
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
 * Ligne réordonnable du constructeur : poignée de drag, nom + badge, puis la
 * prescription openGym — séries (1–10), bascule de mode « Répétitions » /
 * « Temps » (XOR), poids (kg) et repos (s, défaut plateforme 90 s).
 */
function SortableLine({
  line,
  order,
  onChange,
  onModeChange,
  onRemove,
}: {
  line: BuilderLine
  order: number
  onChange: (patch: LinePatch) => void
  onModeChange: (mode: TargetMode) => void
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
            onChange={(event) => onChange({ targetSets: Number(event.target.value) || 0 })}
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
    </li>
  )
}
