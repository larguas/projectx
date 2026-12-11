import { useTranslation } from 'react-i18next'

import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { ExerciseThumbnail } from '@/features/exercises/ExerciseThumbnail'

import type { Workout, WorkoutExercise } from './workoutApi'
import { formatDateTime, formatKg } from './workoutFormat'

/**
 * Poids effectif d'une série : cellule 0/vide = repli sur le poids uniforme de
 * la ligne (convention openGym). `null` = non prescrit.
 */
function effectiveWeight(line: WorkoutExercise, index: number): number | null {
  const cell = line.pyramid_weight?.[index]
  return cell !== undefined && cell !== 0 ? cell : line.target_weight
}

/** Repos effectif d'une série : cellule 0/vide = repli sur le repos uniforme de la ligne. */
function effectiveRest(line: WorkoutExercise, index: number): number | null {
  const cell = line.pyramid_rest?.[index]
  return cell !== undefined && cell !== 0 ? cell : line.rest_seconds
}

export interface WorkoutDetailDialogProps {
  /** Plan à consulter — `null` : le dialogue est fermé. */
  workout: Workout | null
  onOpenChange: (open: boolean) => void
  /** CTA « Modifier » : le parent ferme le détail puis ouvre le constructeur. */
  onEdit: () => void
}

/**
 * Détail d'un entraînement en LECTURE SEULE (F08) : ouvert par un clic sur une
 * ligne (ou une carte) de la liste — à la différence du constructeur, aucun
 * champ n'est éditable. Les exercices viennent de la liste elle-même (les
 * lignes du plan sont incluses dans `GET /workouts/`) : aucun fetch
 * supplémentaire. La prescription est résumée par série, replis openGym
 * appliqués (cellule 0/vide = valeur uniforme de la ligne ; repos non prescrit
 * = défaut plateforme 90 s ; poids 0 = poids du corps).
 */
export function WorkoutDetailDialog({ workout, onOpenChange, onEdit }: WorkoutDetailDialogProps) {
  const { t, i18n } = useTranslation()
  const locale = i18n.resolvedLanguage ?? 'fr'

  /** Segment « poids » d'une prescription : `null` (non prescrit) omis, 0 = poids du corps. */
  const weightSegment = (weight: number | null): string | null => {
    if (weight === null) return null
    if (weight === 0) return t('workouts.detail.bodyweight')
    return t('workouts.detail.weightKg', { weight: formatKg(weight, locale) })
  }

  /** Segment « repos » : `null` = défaut plateforme 90 s (affiché comme tel). */
  const restSegment = (rest: number | null): string =>
    rest === null ? t('workouts.detail.restDefault') : t('workouts.detail.rest', { seconds: rest })

  /** Ligne de prescription : segments non nuls joints par « · ». */
  const prescription = (segments: Array<string | null>): string =>
    segments.filter((segment): segment is string => segment !== null).join(' · ')

  /** Prescription d'une ligne : pyramide (une ligne par série) ou plat. */
  const renderPrescription = (line: WorkoutExercise) => {
    if (line.pyramid !== null) {
      return (
        <ul className="mt-1 space-y-0.5">
          {line.pyramid.map((cell, index) => (
            <li key={index} className="text-sm text-muted-foreground">
              {prescription([
                `${t('workouts.detail.setLabel', { n: index + 1 })} : ${
                  cell === 'max'
                    ? t('workouts.detail.maxReps')
                    : t('workouts.detail.reps', { reps: cell })
                }`,
                weightSegment(effectiveWeight(line, index)),
                restSegment(effectiveRest(line, index)),
              ])}
            </li>
          ))}
        </ul>
      )
    }
    const target =
      line.target_reps !== null
        ? t('workouts.detail.setsReps', { sets: line.target_sets, reps: line.target_reps })
        : line.target_seconds !== null
          ? t('workouts.detail.setsSeconds', {
              sets: line.target_sets,
              seconds: line.target_seconds,
            })
          : t('workouts.detail.setsOnly', { sets: line.target_sets })
    return (
      <p className="mt-1 text-sm text-muted-foreground">
        {prescription([target, weightSegment(line.target_weight), restSegment(line.rest_seconds)])}
      </p>
    )
  }

  return (
    <Dialog open={workout !== null} onOpenChange={onOpenChange}>
      {workout !== null ? (
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="pr-8">{workout.name}</DialogTitle>
            <DialogDescription>
              {t('workouts.detail.subtitle', {
                athlete: workout.athlete ? workout.athlete.sport || '—' : t('workouts.noAthlete'),
                count: workout.exercises.length,
                date: formatDateTime(workout.updated_at, locale),
              })}
            </DialogDescription>
          </DialogHeader>

          {workout.notes?.trim() ? (
            <div className="space-y-1">
              <h3 className="text-xs font-medium text-muted-foreground">
                {t('workouts.detail.notesLabel')}
              </h3>
              <p className="whitespace-pre-line text-sm">{workout.notes}</p>
            </div>
          ) : null}

          {workout.exercises.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              {t('workouts.detail.empty')}
            </p>
          ) : (
            <ul
              aria-label={t('workouts.detail.exercisesLabel')}
              className="max-h-[50dvh] space-y-1.5 overflow-y-auto overscroll-contain"
            >
              {workout.exercises.map((line) => (
                <li
                  key={line.id}
                  className="flex items-start gap-3 rounded-xl border border-border/60 bg-card px-3 py-2.5"
                >
                  {/* Média de l'exercice (même composant que le constructeur et
                      le picker) : boucle d'animation si présente, photo sinon,
                      placeholder neutre quand l'exercice n'a aucun média. */}
                  <ExerciseThumbnail
                    animationUrl={line.exercise.animation_url}
                    imageUrl={line.exercise.image_url}
                    name={line.exercise.name}
                    className="mt-0.5 size-10"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <p className="min-w-0 truncate text-sm font-medium">{line.exercise.name}</p>
                      {line.exercise.movement_type ? (
                        <Badge variant="secondary" className="shrink-0">
                          {t(`exercises.movementTypes.${line.exercise.movement_type}`)}
                        </Badge>
                      ) : null}
                    </div>
                    {renderPrescription(line)}
                  </div>
                </li>
              ))}
            </ul>
          )}

          <DialogFooter>
            <Button variant="ghost" onClick={() => onOpenChange(false)}>
              {t('workouts.cancel')}
            </Button>
            <Button onClick={onEdit}>{t('workouts.edit')}</Button>
          </DialogFooter>
        </DialogContent>
      ) : null}
    </Dialog>
  )
}
