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
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { GripVertical, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { ApiError } from '@/api/client'
import { queryKeys } from '@/api/queryKeys'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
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
import { listExercises, type MovementType } from '@/features/exercises/exerciseApi'

import { replaceWorkoutExercises, updateWorkout, type Workout } from './workoutApi'

/** Valeur du sélecteur « sans sportif ». */
const NO_ATHLETE = 'none'

/** Ligne locale du constructeur (non sauvegardée tant que « Enregistrer »). */
interface BuilderLine {
  /** Clé stable de la ligne : `id` d'une ligne existante, sinon UUID local. */
  key: string
  exerciseId: string
  exerciseName: string
  movementType?: MovementType
  targetSets: number
  targetReps: number
}

/**
 * Constructeur d'entraînement (F08) : exercices réordonnables par
 * glisser-déposer (dnd-kit, capteur clavier inclus), séries/répétitions cibles,
 * ajout/suppression depuis la bibliothèque visible. L'enregistrement remplace
 * INTÉGRALEMENT les lignes via `PUT /workouts/{id}/exercises/` et met à jour le
 * nom / le sportif / les notes du plan.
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
        targetReps: line.target_reps,
      })),
  )
  const [librarySearch, setLibrarySearch] = useState('')
  const [formError, setFormError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  // La liste des plans est mise à jour après chaque enregistrement réussi.
  const queryClient = useQueryClient()

  // Bibliothèque d'exercices visibles pour l'ajout (recherche backend).
  const { data: library } = useQuery({
    queryKey: queryKeys.exercises.list(1, { search: librarySearch.trim() || undefined }),
    queryFn: () => listExercises(1, { search: librarySearch.trim() || undefined }),
  })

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

  const addExercise = (exerciseId: string) => {
    const exercise = library?.results.find((entry) => entry.id === exerciseId)
    if (!exercise || lines.some((line) => line.exerciseId === exerciseId)) return
    setLines((current) => [
      ...current,
      {
        key: crypto.randomUUID(),
        exerciseId: exercise.id,
        exerciseName: exercise.name,
        movementType: exercise.movement_type,
        targetSets: 3,
        targetReps: 10,
      },
    ])
  }

  const removeLine = (key: string) => {
    setLines((current) => current.filter((line) => line.key !== key))
  }

  const updateLine = (
    key: string,
    patch: Partial<Pick<BuilderLine, 'targetSets' | 'targetReps'>>,
  ) => {
    setLines((current) => current.map((line) => (line.key === key ? { ...line, ...patch } : line)))
  }

  // Le plan a-t-il changé par rapport à l'état chargé ?
  const dirty = useMemo(() => {
    const metaDirty =
      name !== workout.name ||
      notes !== (workout.notes ?? '') ||
      athleteId !== (workout.athlete?.id ?? NO_ATHLETE)
    if (metaDirty) return true
    const original = [...workout.exercises].sort((a, b) => a.order - b.order)
    if (original.length !== lines.length) return true
    return lines.some(
      (line, index) =>
        line.exerciseId !== original[index].exercise.id ||
        line.targetSets !== original[index].target_sets ||
        line.targetReps !== original[index].target_reps,
    )
  }, [name, notes, athleteId, lines, workout])

  const onSave = async () => {
    if (saving) return // Protection contre le double envoi.
    if (lines.some((line) => line.targetSets < 1 || line.targetReps < 1)) {
      setFormError(t('workouts.builder.invalidTargets'))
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
      if (lines.length > 0) {
        await replaceWorkoutExercises(
          workout.id,
          lines.map((line) => ({
            exercise: line.exerciseId,
            target_sets: line.targetSets,
            target_reps: line.targetReps,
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

          {/* Ajout d'un exercice depuis la bibliothèque visible. */}
          <div className="space-y-1.5">
            <label htmlFor="builder-add-exercise" className="text-sm font-medium">
              {t('workouts.builder.addExercise')}
            </label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input
                type="search"
                aria-label={t('workouts.builder.librarySearchLabel')}
                value={librarySearch}
                onChange={(event) => setLibrarySearch(event.target.value)}
                placeholder={t('workouts.builder.librarySearchPlaceholder')}
                className="sm:w-64"
              />
              <Select onValueChange={addExercise}>
                <SelectTrigger id="builder-add-exercise" className="flex-1">
                  <SelectValue placeholder={t('workouts.builder.addExercisePlaceholder')} />
                </SelectTrigger>
                <SelectContent>
                  {(library?.results ?? []).map((exercise) => {
                    const alreadyAdded = lines.some((line) => line.exerciseId === exercise.id)
                    return (
                      <SelectItem key={exercise.id} value={exercise.id} disabled={alreadyAdded}>
                        {exercise.name}
                        {alreadyAdded ? ` — ${t('workouts.builder.alreadyAdded')}` : ''}
                      </SelectItem>
                    )
                  })}
                </SelectContent>
              </Select>
            </div>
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
                      onRemove={() => removeLine(line.key)}
                    />
                  ))}
                </ul>
              </SortableContext>
            </DndContext>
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

/** Ligne réordonnable du constructeur : poignée de drag, ordres cibles, suppression. */
function SortableLine({
  line,
  order,
  onChange,
  onRemove,
}: {
  line: BuilderLine
  order: number
  onChange: (patch: Partial<Pick<BuilderLine, 'targetSets' | 'targetReps'>>) => void
  onRemove: () => void
}) {
  const { t } = useTranslation()
  const { active, over } = useDndContext()
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: line.key,
  })

  // Ligne de destination du glissement en cours : retour visuel utile au
  // réordonnancement clavier (on voit où l'exercice atterrira).
  const isDropTarget = Boolean(active && over && over.id !== active.id && over.id === line.key)

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={`flex flex-wrap items-center gap-3 rounded-xl border bg-card px-3 py-2.5 ${
        isDragging
          ? 'z-10 border-ring shadow-lg'
          : isDropTarget
            ? 'border-ring/50'
            : 'border-border/60'
      }`}
    >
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

      <div className="flex items-center gap-2">
        <label className="flex items-center gap-1.5 text-sm text-muted-foreground">
          {t('workouts.builder.targetSets')}
          <Input
            type="number"
            min={1}
            value={line.targetSets}
            onChange={(event) => onChange({ targetSets: Number(event.target.value) || 0 })}
            className="h-8 w-16 text-center"
            aria-label={t('workouts.builder.targetSetsLabel', { exercise: line.exerciseName })}
          />
        </label>
        <label className="flex items-center gap-1.5 text-sm text-muted-foreground">
          {t('workouts.builder.targetReps')}
          <Input
            type="number"
            min={1}
            value={line.targetReps}
            onChange={(event) => onChange({ targetReps: Number(event.target.value) || 0 })}
            className="h-8 w-16 text-center"
            aria-label={t('workouts.builder.targetRepsLabel', { exercise: line.exerciseName })}
          />
        </label>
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
    </li>
  )
}
