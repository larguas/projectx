/**
 * F14 — Équilibre gauche / droite par muscle sur la période.
 *
 * Les données viennent de `GET /athletes/{id}/balance/` (feature 12) : moyennes
 * par muscle et par côté, conditions de mesure TOUJOURS renvoyées, `comparable`
 * et caveats stables. Règles d'affichage F14 :
 * - le panneau des conditions de mesure est toujours présenté avec la vue ;
 * - si `comparable: false` : AUCUNE conclusion — pas de badge d'écart, pas de
 *   valeurs chiffrées, seulement l'explication et les réserves ;
 * - barres miroir (même pattern que le tableau de bord F13) ; les seuils des
 *   bandes viennent de `@/lib/balance-bands` (affichage uniquement).
 */

import { useMemo } from 'react'
import { Check, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import type { components } from '@/api/schema'
import { CaveatList } from '@/components/CaveatList'
import { EmptyState } from '@/components/EmptyState'
import { ErrorState } from '@/components/ErrorState'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { CHANNEL_METRICS } from '@/features/analytics/metrics'
import type { MetricId } from '@/features/analytics/types'
import { useMuscleCatalog } from '@/features/exercises/useMuscleCatalog'
import { BALANCE_BANDS, bandFor } from '@/lib/balance-bands'
import { useChartTheme, type ChartTheme } from '@/lib/chart-theme'

import { useBalance } from '../hooks'
import { caveatItems, toBalanceQuery, type BalanceFilters } from '../mapping'

type AthleteBalanceMuscle = components['schemas']['AthleteBalanceMuscle']

/** Valeur du sélecteur « groupe » quand aucun filtre n'est actif (Select sans valeur vide). */
const ALL_GROUPS = 'all'

interface BalanceChartProps {
  /** ID du profil consulté (`null` = compte neuf, requête désactivée). */
  athleteId: string | null
  /** Filtres d'affichage (indicateur, groupe musculaire, bornes de période). */
  filters: BalanceFilters
  /** Patch partiel appliqué par l'appelant à l'URL (filtres liés à l'URL, F14). */
  onFilterChange: (patch: Partial<BalanceFilters>) => void
}

function formatValue(value: number, language: string, precision: number): string {
  return new Intl.NumberFormat(language, { maximumFractionDigits: precision }).format(value)
}

/** Ligne du panneau des conditions : libellé + état (réuni / manquant). */
function ConditionRow({ label, met }: { label: string; met: boolean }) {
  const { t } = useTranslation()
  return (
    <div className="flex items-center justify-between gap-3 rounded-md border border-border px-3 py-2">
      <span className="min-w-0 text-sm">{label}</span>
      <Badge variant={met ? 'success' : 'destructive'} className="shrink-0 gap-1">
        {met ? (
          <Check aria-hidden="true" className="size-3" />
        ) : (
          <X aria-hidden="true" className="size-3" />
        )}
        {met ? t('comparison.balance.conditionOk') : t('comparison.balance.conditionMissing')}
      </Badge>
    </div>
  )
}

/** Ligne d'un muscle : barres miroir (côté dominant = 100 %) + badge d'écart G/D. */
function BalanceMuscleRow({
  muscle,
  locale,
  precision,
  showAsymmetry,
  theme,
}: {
  muscle: AthleteBalanceMuscle
  locale: string
  precision: number
  /** Badge d'écart affiché seulement quand le backend déclare `comparable`. */
  showAsymmetry: boolean
  theme: ChartTheme
}) {
  const { t } = useTranslation()

  const maxSide = Math.max(muscle.sides.left ?? 0, muscle.sides.right ?? 0)
  const widthPct = (side: number | null): number | null =>
    side !== null && maxSide > 0 ? (side / maxSide) * 100 : null
  const leftWidth = widthPct(muscle.sides.left)
  const rightWidth = widthPct(muscle.sides.right)
  // Le pourcentage est calculé côté backend ; ici, choix de la teinte seulement.
  const band = showAsymmetry && muscle.asymmetry_pct !== null ? bandFor(muscle.asymmetry_pct) : null

  return (
    <div data-testid={`balance-muscle-${muscle.code}`} className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <p className="min-w-0 truncate text-sm font-medium">
          {muscle.name}
          <span className="ml-2 text-xs font-normal text-muted-foreground">
            {muscle.group_name}
          </span>
        </p>
        {band !== null && muscle.asymmetry_pct !== null ? (
          // Libellés des bandes : mêmes termes que le tableau de bord (F13).
          <Badge variant={BALANCE_BANDS[band].badgeVariant} data-band={band}>
            {t('comparison.balance.asymmetry', {
              pct: formatValue(muscle.asymmetry_pct, locale, 1),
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
          {muscle.sides.left !== null ? formatValue(muscle.sides.left, locale, precision) : '—'}
        </span>
        <span>
          <span className="sr-only">{t('appDashboard.balance.right')}</span>
          {muscle.sides.right !== null ? formatValue(muscle.sides.right, locale, precision) : '—'}
        </span>
      </div>
    </div>
  )
}

/** Carte « Équilibre gauche / droite » : filtres, conditions de mesure toujours
 * visibles, écart G/D seulement si le backend déclare la période comparable. */
export function BalanceChart({ athleteId, filters, onFilterChange }: BalanceChartProps) {
  const { t, i18n } = useTranslation()
  const theme = useChartTheme()

  const balanceQuery = useBalance(athleteId, toBalanceQuery(filters))
  const catalog = useMuscleCatalog()

  const caveatItemsList = useMemo(
    () => caveatItems(balanceQuery.data?.caveats ?? [], t),
    [balanceQuery.data, t],
  )

  // Compte neuf : requête désactivée, jamais de squelette infini.
  const isPending = athleteId !== null && balanceQuery.isPending
  const isError = balanceQuery.isError
  const data = balanceQuery.data
  const hasMuscles = (data?.muscles.length ?? 0) > 0

  const metricMeta =
    CHANNEL_METRICS.find((meta) => meta.id === filters.metricId) ?? CHANNEL_METRICS[0]
  const precision = metricMeta.precision
  const unit = metricMeta.unit
  const formatDay = (iso: string) =>
    new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium' }).format(new Date(iso))

  return (
    <Card>
      <CardContent className="flex flex-col gap-4 p-4 sm:p-6">
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
          <div className="min-w-0">
            <h2 className="text-subheading font-semibold tracking-tight">
              {t('comparison.balance.title')}
            </h2>
            <p className="mt-1 truncate text-sm text-muted-foreground">
              {t(`analytics.metrics.${filters.metricId}.label`)}
              {unit ? ` (${unit})` : ''} — {t('comparison.balance.description')}
            </p>
          </div>

          {/* Filtres liés à l'URL (l'appelant écrit dans les paramètres de la page). */}
          <div className="flex flex-wrap items-end gap-3">
            <div className="flex flex-col gap-1">
              <span id="balance-select-metric" className="text-xs text-muted-foreground">
                {t('comparison.balance.metricLabel')}
              </span>
              <Select
                value={filters.metricId}
                onValueChange={(value) => onFilterChange({ metricId: value as MetricId })}
              >
                <SelectTrigger
                  aria-labelledby="balance-select-metric"
                  className="h-9 w-full min-w-36 sm:w-40"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CHANNEL_METRICS.map((meta) => (
                    <SelectItem key={meta.id} value={meta.id}>
                      {t(`analytics.metrics.${meta.id}.label`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-col gap-1">
              <span id="balance-select-group" className="text-xs text-muted-foreground">
                {t('comparison.balance.groupLabel')}
              </span>
              <Select
                value={filters.groupCode ?? ALL_GROUPS}
                onValueChange={(value) =>
                  onFilterChange({ groupCode: value === ALL_GROUPS ? null : value })
                }
              >
                <SelectTrigger
                  aria-labelledby="balance-select-group"
                  className="h-9 w-full min-w-36 sm:w-44"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL_GROUPS}>{t('comparison.balance.allGroups')}</SelectItem>
                  {catalog.data?.groups.map((group) => (
                    <SelectItem key={group.code} value={group.code}>
                      {group.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-col gap-1">
              <label htmlFor="balance-filter-from" className="text-xs text-muted-foreground">
                {t('comparison.balance.fromLabel')}
              </label>
              <Input
                id="balance-filter-from"
                type="date"
                value={filters.from ?? ''}
                onChange={(event) => onFilterChange({ from: event.target.value || null })}
                className="h-9 w-36"
              />
            </div>

            <div className="flex flex-col gap-1">
              <label htmlFor="balance-filter-to" className="text-xs text-muted-foreground">
                {t('comparison.balance.toLabel')}
              </label>
              <Input
                id="balance-filter-to"
                type="date"
                value={filters.to ?? ''}
                onChange={(event) => onFilterChange({ to: event.target.value || null })}
                className="h-9 w-36"
              />
            </div>
          </div>
        </div>

        {isPending ? (
          <div aria-hidden="true" className="flex flex-col gap-4">
            <Skeleton className="h-20 w-full" />
            {[0, 1, 2].map((index) => (
              <div key={index} className="flex flex-col gap-2">
                <Skeleton className="h-4 w-1/3" />
                <Skeleton className="h-3 w-full" />
              </div>
            ))}
          </div>
        ) : isError ? (
          <ErrorState onRetry={() => void balanceQuery.refetch()} />
        ) : !hasMuscles ? (
          <EmptyState
            title={t('comparison.balance.emptyTitle')}
            message={t('comparison.balance.emptyMessage')}
          />
        ) : (
          data !== undefined && (
            <div className="flex flex-col gap-4" data-comparable={String(data.comparable)}>
              <p className="text-xs text-muted-foreground">
                {t('comparison.balance.periodSummary', {
                  start: formatDay(data.period.start),
                  end: formatDay(data.period.end),
                  count: data.session_count,
                })}
              </p>

              {/* Conditions de mesure — toujours présentées avec la vue (F14). */}
              <div className="flex flex-col gap-2">
                <h3 className="text-sm font-medium">{t('comparison.balance.conditionsTitle')}</h3>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <ConditionRow
                    label={t('comparison.balance.conditions.setupDeclared')}
                    met={data.conditions.setup_declared}
                  />
                  <ConditionRow
                    label={t('comparison.balance.conditions.setupDetailed')}
                    met={data.conditions.setup_detailed}
                  />
                  <ConditionRow
                    label={t('comparison.balance.conditions.mvcCalibration')}
                    met={data.conditions.mvc_calibration_applicable}
                  />
                  <ConditionRow
                    label={t('comparison.balance.conditions.sidesCovered')}
                    met={data.conditions.sides_covered.left && data.conditions.sides_covered.right}
                  />
                </div>
              </div>

              {data.comparable ? (
                <div className="flex flex-col gap-5">
                  {data.muscles.map((muscle) => (
                    <BalanceMuscleRow
                      key={muscle.code}
                      muscle={muscle}
                      locale={i18n.language}
                      precision={precision}
                      showAsymmetry
                      theme={theme}
                    />
                  ))}
                </div>
              ) : (
                // `comparable: false` → AUCUNE conclusion : explication et
                // réserves seulement, aucune valeur chiffrée.
                <div className="rounded-lg border border-border bg-muted/50 p-4">
                  <h3 className="text-subheading font-semibold tracking-tight">
                    {t('comparison.balance.notComparableTitle')}
                  </h3>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {t('comparison.balance.notComparableMessage')}
                  </p>
                </div>
              )}
            </div>
          )
        )}

        {!isPending && !isError ? <CaveatList items={caveatItemsList} /> : null}
      </CardContent>
    </Card>
  )
}
