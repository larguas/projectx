import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'

import { queryKeys } from '@/api/queryKeys'
import { ErrorState } from '@/components/ErrorState'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { ExerciseThumbnail } from '@/features/exercises/ExerciseThumbnail'
import { circuitModeLabel, circuitSummary } from '@/features/workouts/circuitDisplay'
import { formatKg } from '@/features/workouts/workoutFormat'

import { getWorkoutSummary } from '../sessionApi'
import { SessionTimeSection } from '../time/SessionTimeSection'
import { metricLabel } from './metricLabel'

/** Variante de pastille selon la conformité (`above` / `met` / `below`). */
const COMPLIANCE_VARIANT = {
  above: 'secondary',
  met: 'success',
  below: 'warning',
} as const

/**
 * Récapitulatif « déclaré vs fait » d'une séance guidée terminée : séries du
 * plan avec cibles, réel validé, badge de conformité par série (calculé côté
 * backend), totaux déclarés/réels et séries hors plan (plan modifié pendant
 * la séance). L'interface affiche, ne recalcule rien.
 */
export function WorkoutSummaryView({ sessionId }: { sessionId: string }) {
  const { t, i18n } = useTranslation()
  const summaryQuery = useQuery({
    queryKey: queryKeys.sessions.workoutSummary(sessionId),
    queryFn: () => getWorkoutSummary(sessionId),
  })

  if (summaryQuery.isPending) {
    return (
      <div className="space-y-4" aria-busy>
        <Skeleton className="h-16 w-full rounded-xl" />
        <Skeleton className="h-48 w-full rounded-xl" />
      </div>
    )
  }
  if (summaryQuery.isError) {
    return <ErrorState onRetry={() => void summaryQuery.refetch()} />
  }

  const summary = summaryQuery.data
  const locale = i18n.language
  const totals = summary.totals
  const loggedAny =
    summary.rows.some((row) => row.sets.some((set) => set.actual !== null)) ||
    summary.extra_logs.length > 0

  return (
    <div className="space-y-4">
      <div className="space-y-1">
        <h2 className="text-xl font-semibold tracking-tight">{t('sessionRun.summary.title')}</h2>
        {summary.workout ? (
          <p className="text-sm text-muted-foreground">
            {t('sessionRun.summary.workout', { name: summary.workout.name })}
          </p>
        ) : null}
      </div>

      {!loggedAny ? (
        <p className="rounded-lg border border-dashed border-border bg-card/50 px-4 py-6 text-center text-sm text-muted-foreground">
          {t('sessionRun.summary.nothingValidated')}
        </p>
      ) : null}

      {summary.rows.map((row) => (
        <Card key={row.order}>
          <CardContent className="space-y-3 pt-6">
            <div className="flex items-center gap-3">
              <ExerciseThumbnail
                animationUrl={row.exercise.animation_url}
                imageUrl={row.exercise.image_url}
                name={row.exercise.name}
                className="size-12"
              />
              <div className="min-w-0">
                <h3 className="truncate font-semibold">{row.exercise.name}</h3>
                {row.circuit ? (
                  <p className="truncate text-xs text-muted-foreground">
                    {circuitModeLabel(row.circuit.mode, t)}
                    {circuitSummary(row.circuit, t) ? ` · ${circuitSummary(row.circuit, t)}` : ''}
                  </p>
                ) : null}
              </div>
            </div>

            <ul className="space-y-2">
              {row.sets.map((set) => (
                <li
                  key={set.set_number}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border px-3 py-2.5"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium">
                      {t('sessionRun.setLabel', { n: set.set_number })}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {t('sessionRun.summary.declared')} :{' '}
                      {metricLabel(
                        {
                          reps: set.target.reps,
                          repsMax: set.target.reps_max,
                          seconds: set.target.seconds,
                          weight: set.target.weight,
                        },
                        t,
                        locale,
                      )}
                    </p>
                  </div>

                  {/* Groupe réductible : sur mobile, un libellé long (ex. maintien
                      30 s + poids du corps) replie la pastille au lieu de la
                      faire déborder de la rangée. */}
                  <div className="flex min-w-0 flex-wrap items-center justify-end gap-2">
                    {set.actual !== null ? (
                      <>
                        <span className="text-sm font-medium tabular-nums">
                          {t('sessionRun.summary.actual')} :{' '}
                          {metricLabel(
                            {
                              reps: set.actual.reps,
                              repsMax: false,
                              seconds: set.actual.seconds,
                              weight: set.actual.weight,
                            },
                            t,
                            locale,
                          )}
                        </span>
                        {set.compliance?.overall ? (
                          <Badge variant={COMPLIANCE_VARIANT[set.compliance.overall]}>
                            {t(`sessionRun.summary.compliance.${set.compliance.overall}`)}
                          </Badge>
                        ) : null}
                      </>
                    ) : (
                      <span className="text-sm text-muted-foreground">
                        {t('sessionRun.summary.missing')}
                      </span>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ))}

      {/* Analyse du temps (séries/tours mesurés) — mêmes données que le
          récapitulatif (même clé de cache). Masquée sans série journalisée :
          le message « aucune série validée » ci-dessus suffit alors. */}
      {summary.segments.length > 0 ? (
        <SessionTimeSection sessionId={sessionId} variant="summary" />
      ) : null}

      {/* Totaux déclarés vs réels (calculés côté backend). */}
      <Card>
        <CardContent className="space-y-3 pt-6">
          <h3 className="font-semibold">{t('sessionRun.summary.totalsTitle')}</h3>
          <dl className="grid grid-cols-[1fr_auto_auto] items-center gap-x-6 gap-y-2 text-sm">
            <span aria-hidden />
            <dd className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              {t('sessionRun.summary.declared')}
            </dd>
            <dd className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              {t('sessionRun.summary.actual')}
            </dd>

            <dt>{t('sessionRun.summary.totalSets')}</dt>
            <dd className="text-right tabular-nums">{totals.declared_sets}</dd>
            <dd className="text-right font-medium tabular-nums">{totals.logged_sets}</dd>

            <dt>{t('sessionRun.summary.totalReps')}</dt>
            <dd className="text-right tabular-nums">{totals.declared_reps}</dd>
            <dd className="text-right font-medium tabular-nums">{totals.actual_reps}</dd>

            <dt>{t('sessionRun.summary.totalSeconds')}</dt>
            <dd className="text-right tabular-nums">{totals.declared_seconds}</dd>
            <dd className="text-right font-medium tabular-nums">{totals.actual_seconds}</dd>

            <dt>{t('sessionRun.summary.totalVolume')}</dt>
            <dd className="text-right tabular-nums">
              {formatKg(Number(totals.declared_volume_kg), locale)}
            </dd>
            <dd className="text-right font-medium tabular-nums">
              {formatKg(Number(totals.actual_volume_kg), locale)}
            </dd>
          </dl>
        </CardContent>
      </Card>

      {/* Séries validées mais devenues orphelines (plan modifié pendant la séance). */}
      {summary.extra_logs.length > 0 ? (
        <Card>
          <CardContent className="space-y-3 pt-6">
            <h3 className="font-semibold">{t('sessionRun.summary.extraTitle')}</h3>
            <p className="text-sm text-muted-foreground">{t('sessionRun.summary.extraHint')}</p>
            <ul className="space-y-2">
              {summary.extra_logs.map((log) => (
                <li
                  key={log.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border px-3 py-2.5 text-sm"
                >
                  <span className="text-muted-foreground">
                    {t('sessionRun.summary.line', { n: log.line_order })} ·{' '}
                    {t('sessionRun.setLabel', { n: log.set_number })}
                  </span>
                  <span className="font-medium tabular-nums">
                    {metricLabel(
                      {
                        reps: log.actual_reps,
                        repsMax: false,
                        seconds: log.actual_seconds,
                        weight: log.actual_weight,
                      },
                      t,
                      locale,
                    )}
                  </span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}
    </div>
  )
}
