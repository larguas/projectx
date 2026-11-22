/**
 * F13 — Équilibre gauche / droite du tableau de bord (style Apple Santé).
 *
 * Un muscle par ligne : barres miroir proportionnelles (le côté dominant fait
 * 100 %) et badge d'écart G/D. `asymmetry_pct` est calculé côté backend ; le
 * frontend ne choisit que la teinte d'affichage selon des seuils de lecture
 * (`BALANCE_BANDS`) — aucune logique métier dupliquée. Phase 1 : composant
 * présentatif, l'appelant fournit les muscles à afficher (ex. top N).
 */

import type * as React from 'react'
import { useTranslation } from 'react-i18next'

import { EmptyState } from '@/components/EmptyState'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import type { ChartTheme } from '@/lib/chart-theme'
import { useChartTheme } from '@/lib/chart-theme'

import type { DashboardMuscle } from './types'

interface BalanceCardProps extends React.ComponentProps<'div'> {
  /** Muscles à afficher, choisis par l'appelant (ex. top N). Ordre conservé. */
  muscles: DashboardMuscle[]
  loading?: boolean
}

type BalanceBand = 'balanced' | 'watch' | 'high'

/** Seuils d'affichage de l'écart G/D (confort de lecture, pas de logique métier). */
const BALANCE_BANDS: Record<
  BalanceBand,
  { maxPct: number; badgeVariant: 'success' | 'warning' | 'destructive' }
> = {
  balanced: { maxPct: 10, badgeVariant: 'success' },
  watch: { maxPct: 25, badgeVariant: 'warning' },
  high: { maxPct: Number.POSITIVE_INFINITY, badgeVariant: 'destructive' },
}

function bandFor(pct: number): BalanceBand {
  if (pct < BALANCE_BANDS.balanced.maxPct) return 'balanced'
  if (pct <= BALANCE_BANDS.watch.maxPct) return 'watch'
  return 'high'
}

function formatValue(value: number, language: string): string {
  return new Intl.NumberFormat(language, { maximumFractionDigits: 1 }).format(value)
}

/** Ligne d'un muscle : en-tête + badge, barres miroir, valeurs gauche / droite. */
function BalanceRow({
  muscle,
  locale,
  theme,
}: {
  muscle: DashboardMuscle
  locale: string
  theme: ChartTheme
}) {
  const { t } = useTranslation()

  const maxSide = Math.max(muscle.sides.left ?? 0, muscle.sides.right ?? 0)
  const widthPct = (side: number | null): number | null =>
    side !== null && maxSide > 0 ? (side / maxSide) * 100 : null
  const leftWidth = widthPct(muscle.sides.left)
  const rightWidth = widthPct(muscle.sides.right)
  const band = muscle.asymmetry_pct !== null ? bandFor(muscle.asymmetry_pct) : null

  return (
    <div data-testid={`balance-row-${muscle.code}`} className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <p className="min-w-0 truncate text-sm font-medium">
          {muscle.name}
          <span className="ml-2 text-xs font-normal text-muted-foreground">
            {muscle.group_name}
          </span>
        </p>
        {band !== null && muscle.asymmetry_pct !== null ? (
          <Badge variant={BALANCE_BANDS[band].badgeVariant} data-band={band}>
            {t('appDashboard.balance.asymmetry', {
              pct: formatValue(muscle.asymmetry_pct, locale),
            })}
            <span className="sr-only"> : {t(`appDashboard.balance.${band}`)}</span>
          </Badge>
        ) : null}
      </div>
      <div className="flex items-center gap-2">
        <div className="flex flex-1 justify-end">
          {leftWidth !== null ? (
            <div
              data-side="left"
              className="h-3 rounded-full"
              style={{ width: `${leftWidth}%`, backgroundColor: theme.categorical[0] }}
            />
          ) : null}
        </div>
        <div aria-hidden="true" className="w-px self-stretch bg-border" />
        <div className="flex flex-1 justify-start">
          {rightWidth !== null ? (
            <div
              data-side="right"
              className="h-3 rounded-full"
              style={{ width: `${rightWidth}%`, backgroundColor: theme.categorical[1] }}
            />
          ) : null}
        </div>
      </div>
      <div className="flex items-center justify-between text-xs tabular-nums text-muted-foreground">
        <span>
          <span className="sr-only">{t('appDashboard.balance.left')}</span>
          {muscle.sides.left !== null ? formatValue(muscle.sides.left, locale) : '—'}
        </span>
        <span>
          <span className="sr-only">{t('appDashboard.balance.right')}</span>
          {muscle.sides.right !== null ? formatValue(muscle.sides.right, locale) : '—'}
        </span>
      </div>
    </div>
  )
}

/** Carte « Équilibre gauche / droite » : barres miroir par muscle. */
export function BalanceCard({ muscles, loading = false, className, ...props }: BalanceCardProps) {
  const { t, i18n } = useTranslation()
  const theme = useChartTheme()

  return (
    <Card className={className} {...props}>
      <CardContent className="flex flex-col gap-4 p-6">
        <div>
          <h2 className="text-subheading font-semibold tracking-tight">
            {t('appDashboard.balance.title')}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {t('appDashboard.balance.description')}
          </p>
        </div>
        {loading ? (
          <div aria-hidden="true" className="flex flex-col gap-4">
            {[0, 1, 2].map((index) => (
              <div key={index} className="flex flex-col gap-2">
                <Skeleton className="h-4 w-1/3" />
                <Skeleton className="h-3 w-full" />
                <Skeleton className="h-3 w-1/4" />
              </div>
            ))}
          </div>
        ) : muscles.length === 0 ? (
          <EmptyState
            title={t('appDashboard.balance.emptyTitle')}
            message={t('appDashboard.balance.emptyMessage')}
          />
        ) : (
          <div className="flex flex-col gap-5">
            {muscles.map((muscle) => (
              <BalanceRow key={muscle.code} muscle={muscle} locale={i18n.language} theme={theme} />
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  )
}

export type { BalanceCardProps }
