/**
 * Section « Analyse du temps » d'une séance (F10 récapitulatif + F11 onglet
 * Analyse) : temps de travail, repos et réel vs cible par série/tour.
 *
 * Source : `segments` + totaux temps de `GET /sessions/{id}/workout-summary/`
 * (même clé de cache que le récapitulatif — pas de requête en double). Tout
 * est calculé côté backend (déduplication des tours de circuit, écarts de
 * repos, tolérance ±15 s) ; le frontend affiche, ne recalcule rien.
 *
 * Honnêteté des données : les valeurs non mesurées (NULL) s'affichent « — » /
 * « non mesuré », jamais zéro inventé ; un graphe sans donnée n'est pas rendu.
 * Variants : `summary` (KPIs + travail/repos + réel vs cible — récapitulatif
 * du lecteur guidé) et `full` (en plus : repos prescrit vs pris + rythme —
 * onglet Analyse, indépendant de l'état du run capteur).
 */

import type { ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'

import { queryKeys } from '@/api/queryKeys'
import { ErrorState } from '@/components/ErrorState'
import { StatCard } from '@/components/StatCard'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { formatTotalSeconds } from '@/features/sessions/format'

import { getWorkoutSummary } from '../sessionApi'
import { RestAdherenceChart, SegmentPaceChart, SegmentTargetChart, WorkRestChart } from './charts'

interface SessionTimeSectionProps {
  sessionId: string
  /** `summary` : version courte (récapitulatif). `full` : complète (onglet Analyse). */
  variant?: 'summary' | 'full'
}

/** Carte-graphe : titre + description + zone de rendu (hauteur fixe). */
function ChartCard({
  title,
  hint,
  testId,
  children,
}: {
  title: string
  hint: string
  testId: string
  children: ReactNode
}) {
  return (
    <Card>
      <CardContent className="space-y-3 pt-6">
        <div>
          <h3 className="font-semibold">{title}</h3>
          <p className="mt-1 text-sm text-muted-foreground">{hint}</p>
        </div>
        <div
          className="h-56 w-full"
          role="img"
          aria-label={`${title} — ${hint}`}
          data-testid={testId}
        >
          {children}
        </div>
      </CardContent>
    </Card>
  )
}

export function SessionTimeSection({ sessionId, variant = 'summary' }: SessionTimeSectionProps) {
  const { t, i18n } = useTranslation()
  const full = variant === 'full'

  const summaryQuery = useQuery({
    queryKey: queryKeys.sessions.workoutSummary(sessionId),
    queryFn: () => getWorkoutSummary(sessionId),
  })

  if (summaryQuery.isPending) {
    return (
      <section className="space-y-4" aria-busy data-testid="session-time-section">
        <Skeleton className="h-8 w-64 max-w-full rounded-lg" />
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {Array.from({ length: 4 }, (_, index) => (
            <Skeleton key={index} className="h-28 rounded-xl" />
          ))}
        </div>
        <Skeleton className="h-64 w-full rounded-xl" />
      </section>
    )
  }
  if (summaryQuery.isError) {
    return (
      <section data-testid="session-time-section">
        <ErrorState onRetry={() => void summaryQuery.refetch()} />
      </section>
    )
  }

  const { segments, totals, rows } = summaryQuery.data

  // Nom d'exercice par ligne de plan (`rows[].order` = `segments[].line_order`) :
  // sans lui, deux exercices numérotent leurs séries à partir de 1 et les
  // segments sont homonymes sur les graphes.
  const rowNames = new Map(rows.map((row) => [row.order, row.exercise.name]))

  // Aucune série validée : le récapitulatif déjà affiché le dit — pas de doublon.
  if (segments.length === 0) {
    return (
      <section data-testid="session-time-section">
        <p className="rounded-lg border border-dashed border-border bg-card/50 px-4 py-6 text-center text-sm text-muted-foreground">
          {t('sessionTime.empty')}
        </p>
      </section>
    )
  }

  // Données réellement mesurées (les NULL du backend ne deviennent jamais 0).
  const hasWork = segments.some((segment) => segment.work_seconds != null)
  const hasRest = segments.some((segment) => segment.rest_taken_seconds != null)
  const hasReps = segments.some(
    (segment) => segment.reps_actual != null || segment.reps_target != null,
  )
  const hasSeconds = segments.some(
    (segment) => segment.seconds_actual != null || segment.seconds_target != null,
  )

  if (!hasWork && !hasRest && !hasReps && !hasSeconds) {
    return (
      <section data-testid="session-time-section">
        <p className="rounded-lg border border-dashed border-border bg-card/50 px-4 py-6 text-center text-sm text-muted-foreground">
          {t('sessionTime.nothingMeasured')}
        </p>
      </section>
    )
  }

  // Ratio travail : repos lu « 1 : X » (X = repos par unité de travail — la
  // valeur backend est travail/repos). NULL = non mesurable : « — ».
  const ratio = totals.work_rest_ratio
  const ratioLabel =
    ratio != null && ratio > 0
      ? t('sessionTime.kpis.ratioValue', {
          rest: new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 1 }).format(
            1 / ratio,
          ),
        })
      : '—'

  const restMeasured = totals.rest_measured_segments > 0

  return (
    <section className="space-y-4" data-testid="session-time-section">
      <header className="space-y-1">
        <h2 className="text-xl font-semibold tracking-tight">{t('sessionTime.title')}</h2>
        <p className="text-sm text-muted-foreground">{t('sessionTime.description')}</p>
      </header>

      {/* KPIs (totaux backend — pas de recalcul côté client). */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" data-testid="session-time-kpis">
        <StatCard
          label={t('sessionTime.kpis.work')}
          value={hasWork ? formatTotalSeconds(totals.work_seconds_total, t) : '—'}
        />
        <StatCard
          label={t('sessionTime.kpis.rest')}
          value={restMeasured ? formatTotalSeconds(totals.rest_seconds_total, t) : '—'}
        />
        <StatCard label={t('sessionTime.kpis.ratio')} value={ratioLabel} />
        <StatCard
          label={t('sessionTime.kpis.restOnTarget')}
          value={
            restMeasured
              ? t('sessionTime.kpis.restOnTargetValue', {
                  on: totals.rest_on_target_segments,
                  total: totals.rest_measured_segments,
                })
              : '—'
          }
          sub={
            restMeasured
              ? t('sessionTime.kpis.restOnTargetHint')
              : t('sessionTime.kpis.restNotMeasured')
          }
        />
      </div>

      {(hasWork || hasRest) && (
        <ChartCard
          title={t('sessionTime.charts.workRestTitle')}
          hint={t('sessionTime.charts.workRestHint')}
          testId="session-time-chart-work-rest"
        >
          <WorkRestChart segments={segments} rowNames={rowNames} />
        </ChartCard>
      )}

      {full && hasRest && (
        <ChartCard
          title={t('sessionTime.charts.adherenceTitle')}
          hint={t('sessionTime.charts.adherenceHint')}
          testId="session-time-chart-adherence"
        >
          <RestAdherenceChart segments={segments} rowNames={rowNames} />
        </ChartCard>
      )}

      {hasReps && (
        <ChartCard
          title={t('sessionTime.charts.targetRepsTitle')}
          hint={t('sessionTime.charts.targetHint')}
          testId="session-time-chart-reps"
        >
          <SegmentTargetChart segments={segments} rowNames={rowNames} metric="reps" />
        </ChartCard>
      )}

      {hasSeconds && (
        <ChartCard
          title={t('sessionTime.charts.targetSecondsTitle')}
          hint={t('sessionTime.charts.targetHint')}
          testId="session-time-chart-seconds"
        >
          <SegmentTargetChart segments={segments} rowNames={rowNames} metric="seconds" />
        </ChartCard>
      )}

      {full && hasWork && (
        <ChartCard
          title={t('sessionTime.charts.paceTitle')}
          hint={t('sessionTime.charts.paceHint')}
          testId="session-time-chart-pace"
        >
          <SegmentPaceChart segments={segments} rowNames={rowNames} />
        </ChartCard>
      )}
    </section>
  )
}
