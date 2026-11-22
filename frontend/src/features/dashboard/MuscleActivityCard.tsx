/**
 * F13 — Activité musculaire par groupe du tableau de bord (style Apple Santé).
 *
 * Une ligne par groupe : pastille + libellé backend, valeur moyenne sur 30
 * jours (µV), barre proportionnelle et variation de tendance (dernier point
 * vs premier) en teinte neutre — une hausse n'est pas automatiquement « bonne ».
 * La teinte est stable par code de groupe (hash déterministe), indépendante du
 * tri. Les couleurs passent par le thème de graphiques (tokens résolus) —
 * aucune couleur en dur. Phase 1 : composant purement présentatif, l'appelant
 * fournit les groupes dans l'ordre d'affichage.
 */

import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react'
import type * as React from 'react'
import { useTranslation } from 'react-i18next'

import { EmptyState } from '@/components/EmptyState'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import type { ChartTheme } from '@/lib/chart-theme'
import { useChartTheme } from '@/lib/chart-theme'

import type { DashboardMuscleGroup } from './types'

interface MuscleActivityCardProps extends React.ComponentProps<'div'> {
  /** Groupes dans l'ordre d'affichage (l'appelant trie, typiquement value desc). */
  groups: DashboardMuscleGroup[]
  loading?: boolean
}

const TREND_ICON = {
  up: ArrowUpRight,
  down: ArrowDownRight,
  flat: Minus,
} as const

type TrendDirection = keyof typeof TREND_ICON

/** Teinte stable par code de groupe (somme des codes caractères, palette catégorielle). */
function colorFor(code: string, theme: ChartTheme): string {
  let hash = 0
  for (let i = 0; i < code.length; i += 1) hash += code.charCodeAt(i)
  return theme.categorical[hash % theme.categorical.length]
}

/** Variation du dernier point vs le premier ; `null` si base nulle ou série trop courte. */
function trendDelta(
  trend: Array<{ value: number }>,
): { pct: number; direction: TrendDirection } | null {
  if (trend.length < 2) return null
  const first = trend[0].value
  const last = trend[trend.length - 1].value
  if (first === 0) return null
  const pct = ((last - first) / Math.abs(first)) * 100
  const direction: TrendDirection = last > first ? 'up' : last < first ? 'down' : 'flat'
  return { pct, direction }
}

function formatValue(value: number, language: string): string {
  return new Intl.NumberFormat(language, { maximumFractionDigits: 1 }).format(value)
}

/** Ligne d'un groupe : en-tête (pastille + nom + valeur), barre, séances et tendance. */
function MuscleRow({
  group,
  locale,
  theme,
  maxValue,
}: {
  group: DashboardMuscleGroup
  locale: string
  theme: ChartTheme
  maxValue: number
}) {
  const { t } = useTranslation()
  const color = colorFor(group.code, theme)
  const widthPct = maxValue > 0 ? (group.value / maxValue) * 100 : 0
  const delta = trendDelta(group.trend)
  const TrendIcon = delta ? TREND_ICON[delta.direction] : null

  return (
    <div data-testid={`muscle-row-${group.code}`} className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-x-3">
        <p className="flex min-w-0 items-center gap-2 text-sm font-medium">
          <span
            aria-hidden="true"
            className="size-2.5 shrink-0 rounded-full"
            style={{ backgroundColor: color }}
          />
          <span className="truncate">{group.name}</span>
        </p>
        <p className="shrink-0 text-sm tabular-nums">
          {formatValue(group.value, locale)} <span className="text-muted-foreground">µV</span>
        </p>
      </div>
      <div className="h-2.5 overflow-hidden rounded-full bg-muted">
        <div
          data-bar
          className="h-full rounded-full"
          style={{ width: `${widthPct}%`, backgroundColor: color }}
        />
      </div>
      <p className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-muted-foreground">
        <span>{t('appDashboard.muscleActivity.sessions', { count: group.session_count })}</span>
        {delta && TrendIcon ? (
          <span className="inline-flex items-center gap-1">
            <TrendIcon aria-hidden="true" className="size-3.5" />
            {formatValue(Math.abs(delta.pct), locale)} %
            <span className="sr-only">
              {delta.direction === 'up'
                ? t('appDashboard.muscleActivity.trendUp')
                : delta.direction === 'down'
                  ? t('appDashboard.muscleActivity.trendDown')
                  : t('appDashboard.muscleActivity.trendFlat')}
            </span>
          </span>
        ) : null}
      </p>
    </div>
  )
}

/** Carte « Activité musculaire » : une ligne par groupe, dans l'ordre fourni. */
export function MuscleActivityCard({
  groups,
  loading = false,
  className,
  ...props
}: MuscleActivityCardProps) {
  const { t, i18n } = useTranslation()
  const theme = useChartTheme()
  const maxValue = Math.max(0, ...groups.map((group) => group.value))

  return (
    <Card className={className} {...props}>
      <CardContent className="flex flex-col gap-4 p-6">
        <div>
          <h2 className="text-subheading font-semibold tracking-tight">
            {t('appDashboard.muscleActivity.title')}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {t('appDashboard.muscleActivity.description')}
          </p>
        </div>
        {loading ? (
          <div aria-hidden="true" className="flex flex-col gap-4">
            {[0, 1, 2, 3].map((index) => (
              <div key={index} className="flex flex-col gap-2">
                <Skeleton className="h-4 w-1/3" />
                <Skeleton className="h-2.5 w-full" />
                <Skeleton className="h-3 w-1/4" />
              </div>
            ))}
          </div>
        ) : groups.length === 0 ? (
          <EmptyState
            title={t('appDashboard.muscleActivity.emptyTitle')}
            message={t('appDashboard.muscleActivity.emptyMessage')}
          />
        ) : (
          <div className="flex flex-col gap-5">
            {groups.map((group) => (
              <MuscleRow
                key={group.code}
                group={group}
                locale={i18n.language}
                theme={theme}
                maxValue={maxValue}
              />
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  )
}

export type { MuscleActivityCardProps }
