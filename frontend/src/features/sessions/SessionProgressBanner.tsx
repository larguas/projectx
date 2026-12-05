import { type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from 'react-router'
import { useTranslation } from 'react-i18next'
import { ArrowRight } from 'lucide-react'

import { queryKeys } from '@/api/queryKeys'
import { cn } from '@/lib/utils'
import { Progress } from '@/components/ui/progress'
import { Button } from '@/components/ui/button'
import type { UseSessionEventsResult } from '@/features/realtime/hooks'
import { listRuns } from '@/features/analytics/analyticsApi'

import { getSessionIngestion } from './sessionApi'

/**
 * F18 — Bandeau de progression de la séance en direct.
 *
 * - Enregistrement : compteurs cumulés fournis par `GET /sessions/{id}/ingestion/`
 *   (jamais devinés) + luminosité « en direct » / « repli » selon la connexion WS.
 * - Séance terminée : état de l'analyse (run courant + événements `analysis.*`)
 *   jusqu'au succès, puis lien vers les résultats. Le badge n'affiche jamais
 *   « en direct » quand le run est figé (succès/échec) — il reflète l'état
 *   terminal honnêtement.
 *
 * Aucune donnée de signal n'apparaît ici — les événements et la API ne
 * transportent que du méta-état (compteurs, statuts).
 */
export function SessionProgressBanner({
  sessionId,
  sessionStatus,
  realtime,
}: {
  sessionId: string
  sessionStatus: string
  /** État de connexion temps réel de la séance (propriétaire : le détail de la séance). */
  realtime: UseSessionEventsResult
}) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { fallbackActive, status: wsStatus, lastEvent } = realtime

  const isRecording = sessionStatus === 'recording'

  const ingestionQuery = useQuery({
    queryKey: queryKeys.sessions.ingestion(sessionId),
    queryFn: () => getSessionIngestion(sessionId),
    enabled: isRecording,
    // Repli : interrogation régulière quand le WebSocket est indisponible ;
    // en temps réel, les événements invalident la requête (≤ 4/s).
    refetchInterval: fallbackActive ? 3000 : false,
  })

  // Runs de la séance (même clé TanStack Query que l'onglet « Analyse ») :
  // c'est la cible de `analysis.*` — le tableau est ordonné du plus récent au
  // plus ancien côté backend.
  const runsQuery = useQuery({
    queryKey: queryKeys.analytics.runs(sessionId),
    queryFn: () => listRuns(sessionId),
    // Les runs ne servent qu'à la séance terminée — pas d'appel pendant l'enregistrement.
    enabled: Boolean(sessionId) && sessionStatus === 'completed',
    refetchInterval: fallbackActive ? 3000 : false,
  })

  const liveEvent = lastEvent
  const totalBlocks =
    ingestionQuery.data?.streams.reduce((sum, stream) => sum + stream.blocks_received, 0) ?? 0
  const totalMissing =
    ingestionQuery.data?.streams.reduce(
      (sum, stream) => sum + stream.missing_sequences.length,
      0,
    ) ?? 0

  // Progression live de l'analyse (dernier événement `analysis.progress`).
  const analysisProgress = liveEvent?.type === 'analysis.progress' ? liveEvent : null
  const analysisPct = (() => {
    if (!analysisProgress) return null
    const progress = analysisProgress.progress
    if (typeof progress === 'number' && progress > 0) return Math.round(progress * 100)
    if (
      analysisProgress.stream_index &&
      analysisProgress.total_streams &&
      analysisProgress.total_streams > 0
    ) {
      return Math.round((analysisProgress.stream_index / analysisProgress.total_streams) * 100)
    }
    return null
  })()

  const latestRun = runsQuery.data?.[0] ?? null
  const isPending = latestRun?.status === 'pending' || latestRun?.status === 'running'
  const isSucceeded = latestRun?.status === 'succeeded'
  const isFailed = latestRun?.status === 'failed'

  if (isRecording) {
    return (
      <BannerFrame wsStatus={wsStatus} fallbackActive={fallbackActive} kind="recording">
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="text-sm font-medium">{t('realtime.banner.recording')}</span>
          {ingestionQuery.isPending || ingestionQuery.isError ? null : (
            <>
              <span className="text-sm text-muted-foreground">
                {t('realtime.banner.blocksReceived', { count: totalBlocks })}
              </span>
              {totalMissing > 0 ? (
                <span className="text-sm text-warning">
                  {t('realtime.banner.missingGaps', { count: totalMissing })}
                </span>
              ) : null}
            </>
          )}
        </span>
      </BannerFrame>
    )
  }

  if (sessionStatus === 'completed') {
    if (isPending || isSucceeded || isFailed) {
      return (
        <BannerFrame
          wsStatus={wsStatus}
          fallbackActive={fallbackActive}
          kind="analysis"
          terminalBadge={
            isPending
              ? undefined
              : {
                  label: t('realtime.banner.completed'),
                  tone: isSucceeded ? 'success' : 'danger',
                }
          }
        >
          {isPending ? (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <span className="text-sm font-medium">
                {t('realtime.banner.analysisRunning', {
                  pct: analysisPct ?? 0,
                })}
              </span>
              {analysisPct != null && analysisPct > 0 ? (
                <div className="flex min-w-32 flex-1 items-center gap-3">
                  <Progress
                    value={analysisPct}
                    label={t('realtime.banner.analysisRunning', { pct: analysisPct })}
                    className="flex-1"
                  />
                  <span className="w-12 text-right text-sm text-muted-foreground">
                    {analysisPct} %
                  </span>
                </div>
              ) : null}
              {analysisProgress?.stream_index && analysisProgress?.total_streams ? (
                <span className="text-xs text-muted-foreground">
                  {t('realtime.banner.analysisProgress', {
                    stream: analysisProgress.stream_index,
                    total: analysisProgress.total_streams,
                  })}
                </span>
              ) : null}
            </div>
          ) : null}
          {isSucceeded ? (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <span className="text-sm font-medium">{t('realtime.banner.analysisSucceeded')}</span>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => navigate(`/app/sessions/${sessionId}?tab=analysis`)}
              >
                {t('realtime.banner.analysisSeeResults')}
                <ArrowRight aria-hidden className="size-3.5" />
              </Button>
            </div>
          ) : null}
          {isFailed ? (
            <span className="text-sm font-medium text-destructive">
              {t('realtime.banner.analysisFailed')}
            </span>
          ) : null}
        </BannerFrame>
      )
    }
    return null
  }

  return null
}

function BannerFrame({
  wsStatus,
  fallbackActive,
  kind,
  children,
  terminalBadge,
}: {
  wsStatus: 'connected' | 'connecting' | 'unavailable' | 'closed'
  fallbackActive: boolean
  kind: 'recording' | 'analysis'
  children: ReactNode
  /**
   * Badge honnête interdit le repli « en direct » quand l'analyse est terminée
   * (succès/échec) — sinon le bandeau prétendrait « en direct » alors que la
   * séance et le run sont figés. Absent pendant l'enregistrement et l'analyse
   * en cours (les événements circulent encore : streaming/repli honnêtes).
   */
  terminalBadge?: { label: string; tone: 'success' | 'danger' }
}) {
  const { t } = useTranslation()
  const live = wsStatus === 'connected' && !fallbackActive
  const label = terminalBadge
    ? terminalBadge.label
    : fallbackActive
      ? t('realtime.banner.fallback')
      : live
        ? t('realtime.banner.streaming')
        : t('realtime.banner.fallback')
  const tone = terminalBadge ? terminalBadge.tone : live ? 'live' : 'fallback'

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="session-progress-banner"
      className={cn(
        'flex flex-col gap-2 rounded-xl border border-border/60 bg-card/70 px-4 py-3 sm:flex-row sm:items-center sm:justify-between',
        kind === 'analysis' ? 'border-success/30' : 'border-primary/30',
      )}
    >
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-2">{children}</div>
      <span
        className={cn(
          'inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs',
          tone === 'live' || tone === 'success'
            ? 'border-success/30 bg-success/10 text-success'
            : tone === 'danger'
              ? 'border-destructive/30 bg-destructive/10 text-destructive'
              : 'border-warning/30 bg-warning/10 text-warning',
        )}
      >
        <span
          aria-hidden
          className={cn(
            'size-1.5 rounded-full',
            tone === 'live' || tone === 'success'
              ? 'bg-success'
              : tone === 'danger'
                ? 'bg-destructive'
                : 'bg-warning',
          )}
        />
        {label}
      </span>
    </div>
  )
}
