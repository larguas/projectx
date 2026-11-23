/**
 * F13 — Activité quotidienne du tableau de bord (style Apple Santé).
 *
 * Un histogramme des 14 derniers jours UTC (`daily_activity.days` de la
 * synthèse, toujours 14 entrées) : une barre par jour, hauteur = nombre de
 * séances terminées démarrées ce jour-là. L'opacité croît avec l'intensité du
 * jour (ratio sur le jour le plus chargé) — couleur `categorical[0]` du thème
 * de graphiques via `withAlpha`, aucune couleur en dur. Durée cumulée du jour
 * dans l'info-bulle. États chargement / vide comme les autres cartes ; un
 * histogramme « tous zéros » est traité comme vide (aucune séance mesurable).
 */

import { useMemo, type ReactNode } from 'react'
import type * as React from 'react'
import {
  Bar,
  BarChart,
  Cell,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { useTranslation } from 'react-i18next'

import { EmptyState } from '@/components/EmptyState'
import { ErrorState } from '@/components/ErrorState'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import type { AthleteSummary } from '@/features/athletes/athleteApi'
import { formatTotalSeconds } from '@/features/sessions/format'
import { useChartTheme, withAlpha } from '@/lib/chart-theme'

type Day = AthleteSummary['daily_activity']['days'][number]

interface DailyActivityCardProps extends React.ComponentProps<'div'> {
  /** Les 14 jours de la synthèse (du plus ancien au plus récent). */
  days: readonly Day[]
  loading?: boolean
  /** Échec de la synthèse : état erreur avec « Réessayer ». */
  isError?: boolean
  onRetry?: () => void
  /** Action de l'état vide (« Créer une séance »). */
  onCreateSession?: () => void
}

/** Info-bulle : date complète, nombre de séances (pluralisé) et durée du jour. */
function DayTooltip({
  active,
  payload,
}: {
  active?: boolean
  payload?: ReadonlyArray<{ payload: Day }>
}): ReactNode {
  const { t, i18n } = useTranslation()
  const day = payload?.[0]?.payload
  if (!active || !day) return null

  const dateLabel = new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium' }).format(
    new Date(`${day.date}T00:00:00Z`),
  )

  return (
    <div className="flex flex-col gap-1 rounded-lg border border-border bg-card px-3 py-2 text-xs shadow-sm">
      <span className="font-medium">{dateLabel}</span>
      <span>{t('appDashboard.dailyActivity.sessions', { count: day.session_count })}</span>
      <span className="text-muted-foreground">
        {t('appDashboard.dailyActivity.duration')}: {formatTotalSeconds(day.duration_s, t)}
      </span>
    </div>
  )
}

/** Carte « Activité quotidienne » : histogramme des 14 derniers jours. */
export function DailyActivityCard({
  days,
  loading = false,
  isError = false,
  onRetry,
  onCreateSession,
  className,
  ...props
}: DailyActivityCardProps) {
  const { t, i18n } = useTranslation()
  const theme = useChartTheme()

  const maxCount = useMemo(() => Math.max(0, ...days.map((day) => day.session_count)), [days])
  const isEmpty = days.length === 0 || maxCount === 0

  const dateTick = (iso: string) =>
    new Intl.DateTimeFormat(i18n.language, { day: '2-digit', month: 'short' }).format(
      new Date(`${iso}T00:00:00Z`),
    )

  return (
    <Card className={className} {...props}>
      <CardContent className="flex flex-col gap-4 p-4 sm:p-6">
        <div>
          <h2 className="text-subheading font-semibold tracking-tight">
            {t('appDashboard.dailyActivity.title')}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {t('appDashboard.dailyActivity.description')}
          </p>
        </div>
        {loading ? (
          <div className="flex h-56 flex-col gap-3" aria-hidden="true">
            <Skeleton className="h-full w-full" />
          </div>
        ) : isError ? (
          <ErrorState onRetry={onRetry} />
        ) : isEmpty ? (
          <EmptyState
            title={t('appDashboard.dailyActivity.emptyTitle')}
            message={t('appDashboard.dailyActivity.emptyMessage')}
            actionLabel={onCreateSession ? t('appDashboard.dailyActivity.emptyAction') : undefined}
            onAction={onCreateSession}
          />
        ) : (
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={[...days]} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                <XAxis
                  dataKey="date"
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={dateTick}
                  minTickGap={24}
                  tick={{ fill: theme.mutedForeground, fontSize: theme.baseFontSize }}
                />
                <YAxis
                  allowDecimals={false}
                  tickLine={false}
                  axisLine={false}
                  width={36}
                  domain={[0, Math.max(2, maxCount)]}
                  tick={{ fill: theme.mutedForeground, fontSize: theme.baseFontSize }}
                />
                <RechartsTooltip
                  cursor={{ fill: withAlpha(theme.mutedForeground, 0.08) }}
                  content={<DayTooltip />}
                />
                <Bar
                  dataKey="session_count"
                  name={t('appDashboard.dailyActivity.sessionsLabel')}
                  radius={[5, 5, 0, 0]}
                >
                  {days.map((day) => (
                    <Cell
                      key={day.date}
                      fill={withAlpha(
                        theme.categorical[0],
                        maxCount > 0 ? 0.25 + 0.75 * (day.session_count / maxCount) : 0.25,
                      )}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </CardContent>
    </Card>
  )
}

export type { DailyActivityCardProps }
