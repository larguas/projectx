import { useMemo } from 'react'
import { useSearchParams } from 'react-router'
import { useTranslation } from 'react-i18next'

import type { components } from '@/api/schema'
import { PageHeader } from '@/components/PageHeader'
import { EmptyState } from '@/components/EmptyState'
import { ErrorState } from '@/components/ErrorState'
import { Card, CardContent } from '@/components/ui/card'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { CHANNEL_METRICS } from '@/features/analytics/metrics'
import type { MetricId } from '@/features/analytics/types'
import { BalanceChart } from '@/features/comparison/components/BalanceChart'
import { ComparisonSummary } from '@/features/comparison/components/ComparisonSummary'
import { ProgressChart } from '@/features/comparison/components/ProgressChart'
import { SessionPicker } from '@/features/comparison/components/SessionPicker'
import {
  toSessionOptions,
  useComparisonAthleteId,
  useComparisonSessions,
  useComparability,
  useComparisonSessionDetail,
  useSessionRun,
} from '@/features/comparison/hooks'
import {
  sideBySideRows,
  type BalanceFilters,
  type ProgressFilters,
} from '@/features/comparison/mapping'

/** Onglets (F14) : Comparer / Progression / Équilibre. */
const TABS = ['compare', 'progress', 'balance'] as const
type TabId = (typeof TABS)[number]

/** Ids des indicateurs par canal (validation des paramètres de l'URL). */
const METRIC_IDS: readonly string[] = CHANNEL_METRICS.map((meta) => meta.id)

function isChannelMetricId(value: string | null): value is MetricId {
  return value !== null && METRIC_IDS.includes(value)
}

type SessionDetail = components['schemas']['SessionDetail']
type TFunction = ReturnType<typeof useTranslation>['t']

/** Libellés des canaux EMG (muscle — côté) ; même règle que l'analyse de séance (F11). */
function channelLabelMap(session: SessionDetail | undefined, t: TFunction): Map<number, string> {
  const map = new Map<number, string>()
  if (session === undefined) return map
  for (const channel of session.channels) {
    if (!channel.data_type.startsWith('emg')) continue
    map.set(
      channel.channel_id,
      channel.side === 'na'
        ? channel.muscle.name
        : `${channel.muscle.name} — ${t(`analytics.side.${channel.side}`)}`,
    )
  }
  return map
}

/**
 * Comparaisons (F14) — page fine : onglets synchronisés avec l'URL (`?tab=…`,
 * partageable) et filtres liés à l'URL, PARTAGÉS entre les vues (les onglets
 * sont exclusifs) : `a`/`b` (comparer), `metric` (les trois vues), `exercise`
 * (progression), `group` (équilibre), `from`/`to` (période). Les valeurs
 * invalides retombent sur les défauts — aucune requête non validée.
 */
export function ComparisonsPage() {
  const { t } = useTranslation()
  const athleteId = useComparisonAthleteId()
  const [searchParams, setSearchParams] = useSearchParams()

  // Onglet synchronisé avec l'URL : partageable (même convention que F10).
  const rawTab = searchParams.get('tab')
  const activeTab: TabId = (TABS as readonly string[]).includes(rawTab ?? '')
    ? (rawTab as TabId)
    : 'compare'

  /** Écrit un paramètre de l'URL (vide → retiré, URL toujours minimale). */
  const setParam = (key: string, value: string | null) => {
    const params = new URLSearchParams(searchParams)
    if (value === null || value === '') params.delete(key)
    else params.set(key, value)
    setSearchParams(params)
  }

  // Indicateur partagé par les trois vues : validation de l'URL → défaut `rms`.
  const rawMetric = searchParams.get('metric')
  const metricId: MetricId = isChannelMetricId(rawMetric) ? rawMetric : 'rms'

  // Filtres progression (niveau d'affichage ; conversion backend dans mapping.ts).
  const progressFilters: ProgressFilters = {
    metricId,
    exerciseId: searchParams.get('exercise'),
    from: searchParams.get('from'),
    to: searchParams.get('to'),
  }
  const applyProgressPatch = (patch: Partial<ProgressFilters>) => {
    const params = new URLSearchParams(searchParams)
    const write = (key: string, value: string | null | undefined) => {
      if (value === null || value === undefined || value === '') params.delete(key)
      else params.set(key, value)
    }
    if (patch.metricId !== undefined) write('metric', patch.metricId)
    if (patch.exerciseId !== undefined) write('exercise', patch.exerciseId)
    if (patch.from !== undefined) write('from', patch.from)
    if (patch.to !== undefined) write('to', patch.to)
    setSearchParams(params)
  }

  // Filtres équilibre G/D (mêmes bornes de période que la progression).
  const balanceFilters: BalanceFilters = {
    metricId,
    groupCode: searchParams.get('group'),
    from: searchParams.get('from'),
    to: searchParams.get('to'),
  }
  const applyBalancePatch = (patch: Partial<BalanceFilters>) => {
    const params = new URLSearchParams(searchParams)
    const write = (key: string, value: string | null | undefined) => {
      if (value === null || value === undefined || value === '') params.delete(key)
      else params.set(key, value)
    }
    if (patch.metricId !== undefined) write('metric', patch.metricId)
    if (patch.groupCode !== undefined) write('group', patch.groupCode)
    if (patch.from !== undefined) write('from', patch.from)
    if (patch.to !== undefined) write('to', patch.to)
    setSearchParams(params)
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow={t('appShell.nav.comparisons')}
        title={t('comparison.title')}
        description={t('comparison.description')}
      />

      <Tabs
        value={activeTab}
        onValueChange={(value) => setParam('tab', value === 'compare' ? null : value)}
      >
        <TabsList aria-label={t('comparison.tabs.ariaLabel')}>
          {TABS.map((tab) => (
            <TabsTrigger key={tab} value={tab}>
              {t(`comparison.tabs.${tab}`)}
            </TabsTrigger>
          ))}
        </TabsList>

        <TabsContent value="compare">
          <CompareTab
            athleteId={athleteId}
            metricId={metricId}
            sessionA={searchParams.get('a')}
            sessionB={searchParams.get('b')}
            onSessionAChange={(id) => setParam('a', id)}
            onSessionBChange={(id) => setParam('b', id)}
            onMetricChange={(id) => setParam('metric', id)}
          />
        </TabsContent>

        <TabsContent value="progress">
          <ProgressChart
            athleteId={athleteId}
            filters={progressFilters}
            onFilterChange={applyProgressPatch}
          />
        </TabsContent>

        <TabsContent value="balance">
          <BalanceChart
            athleteId={athleteId}
            filters={balanceFilters}
            onFilterChange={applyBalancePatch}
          />
        </TabsContent>
      </Tabs>
    </div>
  )
}

interface CompareTabProps {
  athleteId: string | null
  metricId: MetricId
  sessionA: string | null
  sessionB: string | null
  onSessionAChange: (id: string) => void
  onSessionBChange: (id: string) => void
  onMetricChange: (id: MetricId) => void
}

/**
 * Onglet « Comparer » : choix des deux séances + indicateur, puis bandeau de
 * comparabilité et indicateurs côte à côte. Les requêtes de runs/détails ne
 * tournent que pour une paire DISTINCTE de séances (le backend refuse `a === b`).
 */
function CompareTab({
  athleteId,
  metricId,
  sessionA,
  sessionB,
  onSessionAChange,
  onSessionBChange,
  onMetricChange,
}: CompareTabProps) {
  const { t } = useTranslation()

  // Séances terminées de l'athlète consulté (options des sélecteurs A/B).
  const sessionsQuery = useComparisonSessions(athleteId)
  const options = useMemo(
    () => toSessionOptions(sessionsQuery.data?.results ?? []),
    [sessionsQuery.data],
  )

  // Paire distincte : seules les conditions où la comparaison a un sens.
  const distinct = sessionA !== null && sessionB !== null && sessionA !== sessionB

  const comparability = useComparability(athleteId, sessionA, sessionB)
  const runA = useSessionRun(distinct ? sessionA : null)
  const runB = useSessionRun(distinct ? sessionB : null)
  const detailA = useComparisonSessionDetail(distinct ? sessionA : null)
  const detailB = useComparisonSessionDetail(distinct ? sessionB : null)

  // États des runs (404 `no_run` = état vide honnête, pas une erreur).
  const noRun = distinct && (runA.noRun || runB.noRun)
  const runsError = distinct && ((runA.isError && !runA.noRun) || (runB.isError && !runB.noRun))

  // Lignes côte à côte : moyennes de fenêtre des deux runs courants (backend).
  const rows = useMemo(() => {
    if (!distinct || noRun || runsError) return null
    if (runA.run === undefined || runB.run === undefined) return null
    return sideBySideRows(metricId, runA.run, runB.run)
  }, [distinct, noRun, runsError, metricId, runA.run, runB.run])

  const labelsA = useMemo(() => channelLabelMap(detailA.data, t), [detailA.data, t])
  const labelsB = useMemo(() => channelLabelMap(detailB.data, t), [detailB.data, t])

  if (sessionsQuery.isPending) {
    return (
      <Card>
        <CardContent className="flex flex-col gap-4 p-4 sm:p-6" aria-busy>
          <div className="flex flex-col gap-3 sm:flex-row">
            <Skeleton className="h-9 w-full flex-1" />
            <Skeleton className="h-9 w-full flex-1" />
          </div>
          <Skeleton className="h-4 w-72 max-w-full" />
        </CardContent>
      </Card>
    )
  }

  if (sessionsQuery.isError) {
    return <ErrorState onRetry={() => void sessionsQuery.refetch()} />
  }

  if (options.length < 2) {
    return (
      <EmptyState
        title={t('comparison.compare.noSessionsTitle')}
        message={t('comparison.compare.noSessionsMessage')}
      />
    )
  }

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardContent className="flex flex-col gap-4 p-4 sm:p-6">
          <SessionPicker
            options={options}
            sessionA={sessionA}
            sessionB={sessionB}
            onSessionAChange={onSessionAChange}
            onSessionBChange={onSessionBChange}
          />
          {/* Indicateur des valeurs côte à côte (partagé avec les autres onglets). */}
          <div className="flex flex-col gap-1 sm:max-w-40">
            <span id="compare-select-metric" className="text-xs text-muted-foreground">
              {t('comparison.compare.metricLabel')}
            </span>
            <Select value={metricId} onValueChange={(value) => onMetricChange(value as MetricId)}>
              <SelectTrigger aria-labelledby="compare-select-metric" className="h-9 w-full">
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
        </CardContent>
      </Card>

      {sessionA !== null && sessionA === sessionB ? (
        // Même séance des deux côtés : aucune requête, simple rappel.
        <Card>
          <CardContent className="p-4 sm:p-6">
            <p className="text-sm text-muted-foreground">
              {t('comparison.compare.sameSessionWarning')}
            </p>
          </CardContent>
        </Card>
      ) : distinct ? (
        <ComparisonSummary
          view={comparability.view}
          isPending={comparability.isPending}
          isError={comparability.isError}
          onRetry={() => {
            void comparability.refetch()
            void runA.refetch()
            void runB.refetch()
          }}
          rows={rows}
          noRun={noRun}
          runsError={runsError}
          labelsA={labelsA}
          labelsB={labelsB}
          metricId={metricId}
        />
      ) : null}
    </div>
  )
}
