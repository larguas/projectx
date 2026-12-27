import * as React from 'react'
import type { TFunction } from 'i18next'
import { FileSearch, RefreshCw } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import type { components } from '@/api/schema'
import { ApiError } from '@/api/client'
import { CaveatList } from '@/components/CaveatList'
import { EmptyState } from '@/components/EmptyState'
import { ErrorState } from '@/components/ErrorState'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { Skeleton } from '@/components/ui/skeleton'
import { SessionTimeSection } from '@/features/sessions/time/SessionTimeSection'

import { useCurrentRun, useRuns } from './hooks'
import { formatRunDate } from './format'
import { toAnalysisView } from './mapping'
import type { AnalysisLabels, AnalysisView } from './types'
import { MetricCard } from './components/MetricCard'
import { MetricsTable } from './components/MetricsTable'
import { ProvenanceDrawer } from './components/ProvenanceDrawer'
import { QualityPanel } from './components/QualityPanel'
import { ReprocessDialog } from './components/ReprocessDialog'
import { RunSelector } from './components/RunSelector'

/** Détail de séance (contrat feature 06) — source des libellés de canaux. */
type Session = components['schemas']['SessionDetail']

interface AnalyticsTabProps {
  /** Séance analysée (`GET /sessions/{id}/analytics/`). */
  sessionId: string
  /** Détail de la séance : canaux (muscle + côté) pour les libellés d'affichage. */
  session: Session
}

/**
 * Libellés des canaux EMG de la séance (ordre de la séance, muscle + côté).
 * Les canaux non-EMG (IMU…) ne sont pas affichés comme groupes de cartes :
 * leurs résultats remontent au niveau séance/qualité. Côté `'na'` → muscle seul.
 */
function channelLabels(session: Session, t: TFunction): AnalysisLabels['channels'] {
  return session.channels
    .filter((channel) => channel.data_type.startsWith('emg'))
    .map((channel) => ({
      channelId: channel.channel_id,
      label:
        channel.side === 'na'
          ? channel.muscle.name
          : `${channel.muscle.name} — ${t(`analytics.side.${channel.side}`)}`,
    }))
}

/** Réserves racine localisées (`analytics.caveats.<code>`, inconnu → `unknown`). */
function localizeCaveats(codes: AnalysisView['caveats'], t: TFunction): string[] {
  return codes.map((code) =>
    t(`analytics.caveats.${code}`, {
      code,
      defaultValue: t('analytics.caveats.unknown', { code }),
    }),
  )
}

/** Squelettes de chargement (même grille que la vue réussie). */
function LoadingSkeletons() {
  return (
    <div data-testid="analytics-tab" aria-busy className="flex flex-col gap-6">
      <Skeleton className="h-5 w-72 max-w-full" />
      <div className="flex items-center justify-between gap-3">
        <Skeleton className="h-10 w-full max-w-md rounded-full" />
        <Skeleton className="hidden h-9 w-48 shrink-0 sm:block" />
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 8 }, (_, index) => (
          <Skeleton key={index} className="h-24 rounded-lg" />
        ))}
      </div>
      <Skeleton className="h-64 w-full rounded-lg" />
    </div>
  )
}

/**
 * Onglet « Analyse » d'une séance (F11) : run courant (épinglé ou dernier réussi —
 * le backend décide), historique via sélecteur, réserves racine, cartes par canal,
 * tableau détaillé, qualité du signal et traçabilité. Les valeurs en % MVC ne sont
 * affichées que si le backend les fournit (jamais recalculées côté client).
 */
export function AnalyticsTab({ sessionId, session }: AnalyticsTabProps) {
  const { t, i18n } = useTranslation()
  const locale = i18n.resolvedLanguage ?? 'fr'

  // `null` = run courant décidé par l'API ; un id explicite après sélection ou
  // lancement d'un retraitement (l'onglet poll alors ce run précis).
  const [selectedRunId, setSelectedRunId] = React.useState<string | null>(null)
  const [provenanceOpen, setProvenanceOpen] = React.useState(false)
  const [reprocessOpen, setReprocessOpen] = React.useState(false)

  const currentQuery = useCurrentRun(sessionId, selectedRunId ?? undefined)
  const runsQuery = useRuns(sessionId)

  const labels: AnalysisLabels = React.useMemo(
    () => ({
      channels: channelLabels(session, t),
      imuLabel: t('analytics.imuLabel'),
      // Traçabilité : le placement vient de la séance (rien n'est inventé).
      setupName: session.setup_declared && session.setup ? session.setup.name : null,
    }),
    [session, t],
  )

  if (currentQuery.isPending) {
    return <LoadingSkeletons />
  }

  if (currentQuery.isError) {
    // 404 `no_run` : la séance n'a aucun run réussi → état vide honnête.
    // L'analyse du temps (journaux de séries) reste affichée : elle ne dépend
    // pas du run capteur — c'est le cas des séances guidées sans capteur.
    if (currentQuery.error instanceof ApiError && currentQuery.error.code === 'no_run') {
      return (
        <div data-testid="analytics-tab" className="flex flex-col gap-6">
          <EmptyState
            data-testid="analytics-empty"
            title={t('analytics.noRuns.title')}
            message={t('analytics.noRuns.message')}
          />
          <SessionTimeSection sessionId={sessionId} variant="full" />
        </div>
      )
    }
    return (
      <div data-testid="analytics-tab">
        <ErrorState onRetry={() => void currentQuery.refetch()} />
      </div>
    )
  }

  const view = currentQuery.data ? toAnalysisView(currentQuery.data, labels) : undefined
  if (!view) return null // Défensif : hors pending/erreur, la donnée existe.

  // Nouveau run lancé (retraitement) : l'onglet bascule dessus et le poll (3 s)
  // suit son statut jusqu'à `succeeded`/`failed`.
  const handleLaunched = (runId: string) => setSelectedRunId(runId)
  const reprocessDialog = (
    <ReprocessDialog
      open={reprocessOpen}
      onOpenChange={setReprocessOpen}
      sessionId={sessionId}
      onLaunched={handleLaunched}
    />
  )

  if (view.status === 'pending' || view.status === 'running') {
    const isRunning = view.status === 'running'
    const title = t(isRunning ? 'analytics.running.title' : 'analytics.pending.title')
    return (
      <div data-testid="analytics-tab" className="flex flex-col gap-4">
        <div
          data-testid="analytics-running"
          className="flex flex-col gap-3 rounded-lg border border-border bg-card p-6"
        >
          <h2 className="text-subheading font-semibold tracking-tight">{title}</h2>
          <p className="text-sm text-muted-foreground">
            {t(isRunning ? 'analytics.running.message' : 'analytics.pending.message')}
          </p>
          {/* Le backend ne fournit pas de pourcentage : barre neutre, nom accessible requis. */}
          <Progress label={title} />
        </div>
      </div>
    )
  }

  if (view.status === 'failed') {
    return (
      <div data-testid="analytics-tab" className="flex flex-col gap-4">
        <div
          data-testid="analytics-failed"
          role="alert"
          className="flex flex-col gap-3 rounded-lg border border-destructive/30 bg-destructive/10 p-6"
        >
          <h2 className="text-subheading font-semibold tracking-tight text-destructive">
            {t('analytics.failed.title')}
          </h2>
          <p className="text-sm text-muted-foreground">
            {view.error ?? t('analytics.failed.defaultMessage')}
          </p>
          <div>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setReprocessOpen(true)}
            >
              {t('analytics.failed.retry')}
            </Button>
          </div>
        </div>
        {reprocessDialog}
      </div>
    )
  }

  // `succeeded` : vue complète.
  const processedAt = view.provenance.processedAt
    ? t('analytics.header.processedAt', {
        date: formatRunDate(view.provenance.processedAt, locale),
      })
    : null

  return (
    <div data-testid="analytics-tab" className="flex flex-col gap-6">
      {/* En-tête : version d'algorithme, date de traitement, épinglage, historique, déclencheurs. */}
      <header className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
          <span>
            {t('analytics.header.algorithmVersion', { version: view.provenance.algorithmVersion })}
          </span>
          {processedAt ? (
            <>
              <span aria-hidden>·</span>
              <span>{processedAt}</span>
            </>
          ) : null}
          {view.provenance.isPinned ? (
            <Badge variant="secondary">{t('analytics.runSelector.pinned')}</Badge>
          ) : null}
        </div>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <RunSelector
            runs={runsQuery.data ?? []}
            selectedId={selectedRunId ?? currentQuery.data?.id ?? null}
            onSelect={setSelectedRunId}
          />
          <div className="flex shrink-0 flex-wrap gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              data-testid="analytics-provenance-trigger"
              onClick={() => setProvenanceOpen(true)}
            >
              <FileSearch aria-hidden className="size-4" />
              {t('analytics.provenance.trigger')}
            </Button>
            {/* La relance n'est autorisée que sur une séance terminée (le backend reste l'autorité). */}
            {session.status === 'completed' ? (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                data-testid="analytics-reprocess-trigger"
                onClick={() => setReprocessOpen(true)}
              >
                <RefreshCw aria-hidden className="size-4" />
                {t('analytics.reprocess.trigger')}
              </Button>
            ) : null}
          </div>
        </div>
      </header>

      {/* Analyse du temps (journaux de séries guidées) — indépendante du run
          capteur : les données viennent du récapitulatif, pas du worker. */}
      <SessionTimeSection sessionId={sessionId} variant="full" />

      {/* Réserves racine de la réponse (localisées ; inconnues affichées telles quelles). */}
      <CaveatList items={localizeCaveats(view.caveats, t)} />

      {/* Cartes par canal EMG (muscle + côté) : les 8 features de fenêtre + activation. */}
      {view.channels.map((channel) => (
        <section key={String(channel.channelId)} className="flex flex-col gap-3">
          <h3 className="text-subheading font-semibold tracking-tight">{channel.label}</h3>
          {channel.metrics.length > 0 ? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {channel.metrics.map((metric) => (
                <MetricCard key={metric.id} metric={metric.id} value={metric} />
              ))}
            </div>
          ) : null}
        </section>
      ))}

      {/* Indicateurs de niveau séance (répétitions) — sans libellé de canal. */}
      {view.sessionLevel.length > 0 ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {view.sessionLevel.map((metric) => (
            <MetricCard key={metric.id} metric={metric.id} value={metric} />
          ))}
        </div>
      ) : null}

      <MetricsTable channels={view.channels} sessionLevel={view.sessionLevel} />
      <QualityPanel quality={view.quality} />

      <ProvenanceDrawer
        open={provenanceOpen}
        onOpenChange={setProvenanceOpen}
        provenance={view.provenance}
      />
      {reprocessDialog}
    </div>
  )
}
