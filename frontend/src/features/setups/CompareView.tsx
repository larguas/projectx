import { useQuery } from '@tanstack/react-query'
import { GitCompareArrows } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { queryKeys } from '@/api/queryKeys'
import { CaveatList } from '@/components/CaveatList'
import { ComparabilityBadge } from '@/components/ComparabilityBadge'
import { Card, CardContent } from '@/components/ui/card'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'

import { compareSetups, type SensorSetup } from './setupApi'

const EMPTY = ''

export interface CompareViewProps {
  /** Versions courantes du sportif actif (options des deux sélecteurs). */
  setups: SensorSetup[]
  isPending: boolean
  /** Sélection synchronisée à l'URL (`?a=` / `?b=`), convention F08. */
  valueA: string | null
  valueB: string | null
  onParam: (key: 'a' | 'b', value: string | null) => void
}

/**
 * Comparaison de deux placements (F09) : le niveau de comparabilité et les
 * raisons viennent du backend (`GET /setups/compare/`) — affichés tels quels,
 * jamais recalculés. Un setup absent ou illisible renvoie `unknown` : affiché
 * en l'état (l'existence n'est jamais révélée).
 */
export function CompareView({ setups, isPending, valueA, valueB, onParam }: CompareViewProps) {
  const { t } = useTranslation()

  const a = valueA ?? ''
  const b = valueB ?? ''
  const bothSelected = a !== '' && b !== ''

  const {
    data: comparison,
    isPending: comparing,
    isError,
    refetch,
  } = useQuery({
    queryKey: queryKeys.setups.compare(a, b),
    queryFn: () => compareSetups(a, b),
    enabled: bothSelected,
    retry: false,
  })

  const optionLabel = (setup: SensorSetup) =>
    `${setup.name} — ${t('setups.version', { version: setup.version })}`

  return (
    <Card className="mt-4">
      <CardContent className="space-y-5 pt-6">
        <p className="text-sm text-muted-foreground">{t('setups.compareHint')}</p>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label htmlFor="compare-a" className="text-sm font-medium">
              {t('setups.compareSetupA')}
            </label>
            <Select
              value={a || EMPTY}
              onValueChange={(value) => onParam('a', value === EMPTY ? null : value)}
            >
              <SelectTrigger id="compare-a">
                <SelectValue placeholder={t('setups.comparePlaceholder')} />
              </SelectTrigger>
              <SelectContent>
                {isPending ? null : setups.length === 0 ? (
                  <SelectItem value="__none__" disabled>
                    {t('setups.emptyTitle')}
                  </SelectItem>
                ) : (
                  setups.map((setup) => (
                    <SelectItem key={setup.id} value={setup.id}>
                      {optionLabel(setup)}
                    </SelectItem>
                  ))
                )}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="compare-b" className="text-sm font-medium">
              {t('setups.compareSetupB')}
            </label>
            <Select
              value={b || EMPTY}
              onValueChange={(value) => onParam('b', value === EMPTY ? null : value)}
            >
              <SelectTrigger id="compare-b">
                <SelectValue placeholder={t('setups.comparePlaceholder')} />
              </SelectTrigger>
              <SelectContent>
                {isPending ? null : setups.length === 0 ? (
                  <SelectItem value="__none__" disabled>
                    {t('setups.emptyTitle')}
                  </SelectItem>
                ) : (
                  setups.map((setup) => (
                    <SelectItem key={setup.id} value={setup.id}>
                      {optionLabel(setup)}
                    </SelectItem>
                  ))
                )}
              </SelectContent>
            </Select>
          </div>
        </div>

        {!bothSelected ? (
          <p className="flex items-center gap-2 rounded-lg bg-muted/40 p-3 text-sm text-muted-foreground">
            <GitCompareArrows className="size-4" aria-hidden />
            {t('setups.compareSelectBoth')}
          </p>
        ) : isError ? (
          <div role="alert" className="flex flex-col items-center gap-2 py-6 text-center">
            <p className="text-sm font-medium">{t('errorState.defaultTitle')}</p>
            <button type="button" className="text-sm underline" onClick={() => void refetch()}>
              {t('common.retry')}
            </button>
          </div>
        ) : comparing ? (
          <Skeleton className="h-16 w-full rounded-xl" />
        ) : comparison ? (
          <div className="space-y-4" aria-live="polite">
            <div className="flex items-center gap-3">
              <ComparabilityBadge level={comparison.level} />
              <span className="text-xs text-muted-foreground">
                {t('setups.compareResultLabel')}
              </span>
            </div>
            {comparison.reasons.length > 0 ? (
              <CaveatList items={comparison.reasons} title={t('setups.compareReasonsTitle')} />
            ) : null}
          </div>
        ) : null}
      </CardContent>
    </Card>
  )
}
