import { Repeat } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { PageHeader } from '@/components/PageHeader'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { ExerciseBodyMap } from '@/features/exercises/ExerciseBodyMap'
import { ExerciseThumbnail } from '@/features/exercises/ExerciseThumbnail'

import { circuitModeLabel, circuitSummary } from './circuitDisplay'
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

export interface WorkoutDetailPageProps {
  /** Plan à consulter (les lignes du plan viennent de la liste : aucun fetch). */
  workout: Workout
  onBack: () => void
  /** Action « Modifier » : le parent quitte le détail puis ouvre le constructeur. */
  onEdit: () => void
}

/**
 * Détail d'un entraînement en LECTURE SEULE (F08) : pleine page (même gabarit
 * que le constructeur — retour à la liste, en-tête de page, contenu en carte),
 * ouverte par un clic sur une ligne (ou une carte) de la liste. Chaque exercice
 * occupe TROIS BOXES COLLÉES : l'exercice (média : boucle d'animation ou
 * photo), le schéma anatomique des muscles sollicités (même librairie que le
 * schéma des capteurs du tableau de bord), puis son détail (nom, mouvement,
 * prescription) ; empilées en mobile, côte à côte en desktop. Les lignes du
 * plan ne portant pas les muscles, le schéma récupère le détail de chaque
 * exercice (`GET /exercises/{id}/`, mis en cache par TanStack Query). Aucun
 * champ n'est éditable ici ;
 * la prescription est résumée par série avec les replis openGym (cellule
 * 0/vide = valeur uniforme de la ligne ; repos non prescrit = défaut plateforme
 * 90 s affiché « (défaut) » ; poids 0 = « poids du corps » ; cellule « max » =
 * « Max »).
 */
export function WorkoutDetailPage({ workout, onBack, onEdit }: WorkoutDetailPageProps) {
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

  /**
   * Badge circuit (openGym) : mode + configuration du groupe, affiché sur
   * CHAQUE membre (la configuration est identique pour tous — modèle
   * `sgCircuit`). `null` = hors circuit.
   */
  const renderCircuit = (line: WorkoutExercise) => {
    if (line.circuit === null || line.circuit_mode === null) return null
    const summary = circuitSummary(
      {
        mode: line.circuit_mode,
        rounds: line.circuit_rounds,
        gap: line.circuit_gap,
        rest: line.circuit_rest,
        every: line.circuit_every,
        count: line.circuit_count,
        cap: line.circuit_cap,
      },
      t,
    )
    return (
      <span className="flex flex-wrap items-center gap-1.5">
        <Badge variant="outline" className="w-fit gap-1">
          <Repeat className="size-3" aria-hidden />
          {circuitModeLabel(line.circuit_mode, t)}
        </Badge>
        {summary ? <span className="text-xs text-muted-foreground">{summary}</span> : null}
      </span>
    )
  }

  /** Prescription d'une ligne : pyramide (une ligne par série), circuit
   * (cible PAR tour) ou plat. */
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
    // Ligne circuit : séries et repos vivent AU NIVEAU DU CIRCUIT (les tours
    // portent le nombre de passages, le repos entre tours la pause — cf. le
    // badge au-dessus). La ligne n'affiche donc que sa cible PAR TOUR (reps
    // ou durée) et son poids ; les valeurs stockées legacy (séries > 1, repos
    // prescrit) sont masquées.
    if (line.circuit !== null && line.circuit_mode !== null) {
      const target =
        line.target_reps !== null
          ? t('workouts.detail.reps', { reps: line.target_reps })
          : line.target_seconds !== null
            ? t('workouts.detail.secondsValue', { seconds: line.target_seconds })
            : null
      const text = prescription([target, weightSegment(line.target_weight)])
      return text ? <p className="mt-1 text-sm text-muted-foreground">{text}</p> : null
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
    <div className="space-y-6">
      <Button variant="ghost" size="sm" className="-ml-2" onClick={onBack}>
        {t('workouts.detail.back')}
      </Button>

      <PageHeader
        eyebrow={t('workouts.eyebrow')}
        title={workout.name}
        description={t('workouts.detail.subtitle', {
          athlete: workout.athlete ? workout.athlete.sport || '—' : t('workouts.noAthlete'),
          count: workout.exercises.length,
          date: formatDateTime(workout.updated_at, locale),
        })}
        actions={<Button onClick={onEdit}>{t('workouts.edit')}</Button>}
      />

      <Card>
        <CardContent className="space-y-4 pt-6">
          {workout.notes?.trim() ? (
            <div className="space-y-1 border-b border-border/60 pb-4">
              <h2 className="text-xs font-medium text-muted-foreground">
                {t('workouts.detail.notesLabel')}
              </h2>
              <p className="whitespace-pre-line text-sm">{workout.notes}</p>
            </div>
          ) : null}

          {workout.exercises.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              {t('workouts.detail.empty')}
            </p>
          ) : (
            <ul aria-label={t('workouts.detail.exercisesLabel')} className="space-y-3">
              {workout.exercises.map((line) => (
                // Trois boxes COLLÉES par exercice : l'exercice (média), le
                // schéma des muscles sollicités, puis le détail — empilées en
                // mobile, côte à côte en desktop. La carte (border +
                // overflow-hidden) soude les trois.
                <li
                  key={line.id}
                  className="grid overflow-hidden rounded-xl border border-border/60 bg-card sm:grid-cols-[10rem_8.5rem_minmax(0,1fr)] lg:grid-cols-[12rem_10.5rem_minmax(0,1fr)]"
                >
                  {/* Box 1 — l'exercice : boucle d'animation si présente, photo
                      sinon, placeholder neutre quand l'exercice n'a aucun média
                      (même composant que le constructeur et le picker). Le
                      filet sépare visuellement les boxes quand un média a un
                      fond clair (thème clair) : sans lui, les deux surfaces
                      blanches se fondent en une seule. */}
                  <div className="h-40 border-b border-border/60 bg-muted/40 sm:h-auto sm:min-h-40 sm:border-b-0 sm:border-r lg:min-h-44">
                    <ExerciseThumbnail
                      animationUrl={line.exercise.animation_url}
                      imageUrl={line.exercise.image_url}
                      name={line.exercise.name}
                      className="size-full rounded-none border-0"
                    />
                  </div>
                  {/* Box 2 — les muscles sollicités : silhouette Face/Dos avec
                      les groupes de l'exercice en accent (fetch du détail
                      exercice, mis en cache par id). */}
                  <div className="flex min-w-0 items-center justify-center border-b border-border/60 bg-muted/40 p-3 sm:border-b-0 sm:border-r">
                    <ExerciseBodyMap exerciseId={line.exercise.id} />
                  </div>
                  {/* Box 3 — le détail : nom, type de mouvement, circuit
                      éventuel (badge mode + configuration), prescription. */}
                  <div className="flex min-w-0 flex-col justify-center gap-2 p-4 sm:p-5">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <p className="min-w-0 text-base font-medium">{line.exercise.name}</p>
                      {line.exercise.movement_type ? (
                        <Badge variant="secondary" className="shrink-0">
                          {t(`exercises.movementTypes.${line.exercise.movement_type}`)}
                        </Badge>
                      ) : null}
                    </div>
                    {renderCircuit(line)}
                    {renderPrescription(line)}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
