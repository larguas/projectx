/**
 * F14 — Bandeau de comparabilité + indicateurs côte à côte.
 *
 * Contrat d'affichage (F14) : le niveau, les raisons et les réserves viennent
 * du backend (feature 09) — le composant ne recalcule rien. `canShowDifference`
 * est la règle centralisée : `different` / `unknown` n'obtiennent JAMAIS d'écart
 * chiffré, seulement l'explication et ce qui permettrait de comparer. Les
 * valeurs côte à côte sont les moyennes de fenêtre des runs courants (feature 09).
 */

import { useTranslation } from 'react-i18next'

import { CaveatList } from '@/components/CaveatList'
import { ComparabilityBadge } from '@/components/ComparabilityBadge'
import { EmptyState } from '@/components/EmptyState'
import { ErrorState } from '@/components/ErrorState'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import type { MetricId } from '@/features/analytics/types'
import { CHANNEL_METRICS } from '@/features/analytics/metrics'

import {
  caveatItems,
  canShowDifference,
  type ComparabilityView,
  type SideBySideRow,
} from '../mapping'

interface ComparisonSummaryProps {
  /** Vue affinée de la réponse `Comparability` (absente tant que non chargée). */
  view?: ComparabilityView
  isPending: boolean
  isError: boolean
  onRetry: () => void
  /**
   * Lignes côte à côte de l'indicateur choisi ; `null` tant que les runs ne sont
   * pas chargés (ou indisponibles — voir `noRun` / `runsError`).
   */
  rows: SideBySideRow[] | null
  /** Une des séances n'a aucun run d'analyse réussi (`no_run`, état vide honnête). */
  noRun: boolean
  /** Échec d'une requête de run autre que `no_run` : état erreur + « Réessayer ». */
  runsError: boolean
  /** Libellés des canaux (muscle — côté) par séance ; vides si détails inconnus. */
  labelsA: ReadonlyMap<number, string>
  labelsB: ReadonlyMap<number, string>
  metricId: MetricId
}

function formatValue(value: number, precision: number, locale: string): string {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: precision }).format(value)
}

/** Tableau des indicateurs côte à côte (écart = B − A, calcul d'affichage simple). */
function SideBySideTable({
  rows,
  labelsA,
  labelsB,
  metricId,
}: {
  rows: readonly SideBySideRow[]
  labelsA: ReadonlyMap<number, string>
  labelsB: ReadonlyMap<number, string>
  metricId: MetricId
}) {
  const { t, i18n } = useTranslation()
  const meta = CHANNEL_METRICS.find((entry) => entry.id === metricId) ?? CHANNEL_METRICS[0]

  return (
    <div className="overflow-x-auto rounded-lg border border-border">
      <table className="w-full min-w-96 text-sm">
        <caption className="sr-only">{t('comparison.compare.indicatorsTitle')}</caption>
        <thead>
          <tr className="border-b border-border text-left text-xs text-muted-foreground">
            <th scope="col" className="px-3 py-2 font-medium">
              {t('comparison.compare.channelColumn')}
            </th>
            <th scope="col" className="px-3 py-2 text-right font-medium">
              {t('comparison.compare.columnA')}
            </th>
            <th scope="col" className="px-3 py-2 text-right font-medium">
              {t('comparison.compare.columnB')}
            </th>
            <th scope="col" className="px-3 py-2 text-right font-medium">
              {t('comparison.compare.diffColumn')}
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const label = labelsA.get(row.channelId) ?? labelsB.get(row.channelId)
            const diff = row.valueA !== null && row.valueB !== null ? row.valueB - row.valueA : null
            return (
              <tr key={row.channelId} className="border-b border-border last:border-0">
                <th scope="row" className="px-3 py-2 text-left font-normal">
                  {label ?? t('comparison.compare.channelFallback', { channel: row.channelId })}
                </th>
                <td className="px-3 py-2 text-right tabular-nums">
                  {row.valueA !== null
                    ? formatValue(row.valueA, meta.precision, i18n.language)
                    : '—'}
                </td>
                <td className="px-3 py-2 text-right tabular-nums">
                  {row.valueB !== null
                    ? formatValue(row.valueB, meta.precision, i18n.language)
                    : '—'}
                </td>
                <td className="px-3 py-2 text-right tabular-nums">
                  {diff !== null
                    ? `${diff > 0 ? '+' : ''}${formatValue(diff, meta.precision, i18n.language)} ${meta.unit}`
                    : '—'}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

/**
 * Bandeau de comparaison : pastille de niveau, raisons du backend, état des
 * calibrations et des appareils, réserves systématiques — puis indicateurs côte
 * à côte seulement si le niveau le permet.
 */
export function ComparisonSummary({
  view,
  isPending,
  isError,
  onRetry,
  rows,
  noRun,
  runsError,
  labelsA,
  labelsB,
  metricId,
}: ComparisonSummaryProps) {
  const { t } = useTranslation()

  if (isPending) {
    return (
      <Card>
        <CardContent className="flex flex-col gap-4 p-6">
          <Skeleton className="h-6 w-40" />
          <Skeleton className="h-24 w-full" />
        </CardContent>
      </Card>
    )
  }

  if (isError || view === undefined) {
    return <ErrorState onRetry={onRetry} />
  }

  const comparable = canShowDifference(view.level)

  return (
    <div className="flex flex-col gap-4" data-level={view.level}>
      {/* Bandeau de comparabilité — toujours en tête des résultats. */}
      <Card>
        <CardContent className="flex flex-col gap-3 p-4 sm:p-6">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <ComparabilityBadge level={view.level} />
            {view.deviceModelMatch ? (
              <Badge variant="secondary">{t('comparison.compare.deviceMatch')}</Badge>
            ) : (
              <Badge variant="warning">{t('comparison.compare.deviceMismatch')}</Badge>
            )}
          </div>
          {view.reasons.length > 0 ? (
            <div className="text-sm">
              <p className="mb-1 font-medium text-foreground">
                {t('comparison.compare.reasonsTitle')}
              </p>
              <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
                {view.reasons.map((reason, index) => (
                  <li key={index}>{reason}</li>
                ))}
              </ul>
            </div>
          ) : null}
          <div className="flex flex-wrap gap-x-6 gap-y-1 text-xs text-muted-foreground">
            <span>
              {t('comparison.compare.sessionA')} ·{' '}
              {view.calibrationCountA > 0
                ? t('comparison.compare.calibrationCount', { count: view.calibrationCountA })
                : t('comparison.compare.calibrationNone')}
            </span>
            <span>
              {t('comparison.compare.sessionB')} ·{' '}
              {view.calibrationCountB > 0
                ? t('comparison.compare.calibrationCount', { count: view.calibrationCountB })
                : t('comparison.compare.calibrationNone')}
            </span>
          </div>
          {/* Réserves systématiques (codes stables du backend, localisés). */}
          <CaveatList items={caveatItems(view.caveats, t)} />
        </CardContent>
      </Card>

      {comparable ? (
        noRun ? (
          // Séance sans run réussi : état vide honnête, pas une erreur.
          <EmptyState
            title={t('comparison.compare.noRunTitle')}
            message={t('comparison.compare.noRunMessage')}
          />
        ) : runsError ? (
          <Card>
            <CardContent className="p-6">
              <ErrorState onRetry={onRetry} />
            </CardContent>
          </Card>
        ) : rows === null ? (
          // Runs en cours de chargement.
          <Card>
            <CardContent className="flex flex-col gap-3 p-6">
              <Skeleton className="h-5 w-56" />
              <Skeleton className="h-20 w-full" />
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardContent className="flex flex-col gap-3 p-4 sm:p-6">
              <div>
                <h2 className="text-subheading font-semibold tracking-tight">
                  {t('comparison.compare.indicatorsTitle')}
                </h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  {t('comparison.compare.activityNote')}
                </p>
              </div>
              <SideBySideTable
                rows={rows}
                labelsA={labelsA}
                labelsB={labelsB}
                metricId={metricId}
              />
            </CardContent>
          </Card>
        )
      ) : (
        // `different` / `unknown` : AUCUNE différence chiffrée — explication et
        // conditions à réunir pour comparer.
        <Card>
          <CardContent className="flex flex-col gap-2 p-6">
            <h2 className="text-subheading font-semibold tracking-tight">
              {t('comparison.compare.notComparableTitle')}
            </h2>
            <p className="text-sm text-muted-foreground">
              {t('comparison.compare.notComparableMessage')}
            </p>
            <p className="text-sm text-muted-foreground">
              {t('comparison.compare.makeComparableMessage')}
            </p>
          </CardContent>
        </Card>
      )}
    </div>
  )
}
