import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowLeft,
  ClipboardList,
  ListChecks,
  Pause,
  Play,
  RotateCcw,
  Square,
  XCircle,
} from 'lucide-react'
import { Link, useSearchParams } from 'react-router'
import { toast } from 'sonner'
import { useTranslation } from 'react-i18next'
import { useState } from 'react'

import { ApiError } from '@/api/client'
import { queryKeys } from '@/api/queryKeys'
import { AnalyticsTab } from '@/features/analytics/AnalyticsTab'
import { authErrorMessage } from '@/features/authentication/authErrors'
import { athleteDisplayName } from '@/features/athletes/athleteDisplay'
import { getDevice } from '@/features/devices/deviceApi'
import { useSessionEvents } from '@/features/realtime/hooks'
import { SessionProgressBanner } from '@/features/sessions/SessionProgressBanner'
import { SessionReportActions } from '@/features/reports/SessionReportActions'
import { SignalsTab } from '@/features/signals/SignalsTab'
import { EmptyState } from '@/components/EmptyState'
import { ErrorState } from '@/components/ErrorState'
import { StatusBadge } from '@/components/StatusBadge'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'

import { formatDateTime } from './format'
import { AnnotationsTab } from './detail/AnnotationsTab'
import { InsightsTab } from './detail/InsightsTab'
import { IntegrityTab } from './detail/IntegrityTab'
import { SummaryTab } from './detail/SummaryTab'
import {
  cancelSession,
  completeSession,
  getSession,
  pauseSession,
  resumeSession,
  startSession,
} from './sessionApi'

/** Onglets du détail (F10) : Signaux (F12), Analyse (F11), Insights (F15). */
const TABS = ['summary', 'analysis', 'insights', 'signals', 'annotations', 'integrity'] as const
type TabId = (typeof TABS)[number]

/** Actions d'état possibles par statut (`created → recording | cancelled`, …). */
function actionsForStatus(status: string): Array<'start' | 'complete' | 'cancel'> {
  switch (status) {
    case 'created':
      return ['start', 'cancel']
    case 'recording':
      return ['complete', 'cancel']
    default:
      return []
  }
}

/** Appareils de la séance, primaire d'abord (ordre des rôles — jamais de hasard). */
function sortedSessionDevices(session: {
  devices: ReadonlyArray<{ device?: { id?: string }; role?: string }>
}) {
  const roleOrder = { primary: 0, secondary: 1 } as Record<string, number>
  return [...session.devices].sort(
    (a, b) => (roleOrder[a.role ?? ''] ?? 9) - (roleOrder[b.role ?? ''] ?? 9),
  )
}

/**
 * Détail d'une séance (F10) : métadonnées, actions d'état avec confirmation,
 * onglets à chargement différé. Les transitions invalides renvoyées par le
 * backend (`409`) sont expliquées à l'utilisateur.
 */
export function SessionDetailPanel({ sessionId }: { sessionId: string }) {
  const { t, i18n } = useTranslation()
  const queryClient = useQueryClient()
  const locale = i18n.resolvedLanguage ?? 'fr'

  // Onglet synchronisé avec l'URL (`?tab=…`) : partageable.
  const [searchParams, setSearchParams] = useSearchParams()
  const rawTab = searchParams.get('tab')
  const activeTab: TabId = (TABS as readonly string[]).includes(rawTab ?? '')
    ? (rawTab as TabId)
    : 'summary'
  const setTab = (value: TabId) => {
    const params = new URLSearchParams(searchParams)
    if (value === 'summary') params.delete('tab')
    else params.set('tab', value)
    setSearchParams(params)
  }

  const [pendingAction, setPendingAction] = useState<'start' | 'complete' | 'cancel' | null>(null)

  const sessionQuery = useQuery({
    queryKey: queryKeys.sessions.detail(sessionId),
    queryFn: () => getSession(sessionId),
  })

  // Connexion temps réel à la room de la séance — montée ici (et non dans le
  // bandeau) pour rester ouverte pendant l'enregistrement comme pendant l'analyse.
  const realtime = useSessionEvents(sessionId)

  // État d'acquisition rapporté par le relay pour les capteurs de la séance
  // (source de vérité ; le détail de la séance ne transport pas cet état).
  const orderedDevices = sortedSessionDevices(sessionQuery.data ?? { devices: [] })
  const deviceQueries = useQueries({
    queries: orderedDevices
      .filter((sd) => sd.device?.id)
      .map((sd) => ({
        queryKey: queryKeys.devices.detail(sd.device!.id!),
        queryFn: () => getDevice(sd.device!.id!),
      })),
  })
  const acquisitionReport =
    deviceQueries
      .map((q) => q.data?.acquisition ?? null)
      .find((acq) => acq && acq.session_id === sessionId) ?? null

  const actionMutation = useMutation({
    mutationFn: (action: 'start' | 'complete' | 'cancel') => {
      switch (action) {
        case 'start':
          return startSession(sessionId)
        case 'complete':
          return completeSession(sessionId)
        case 'cancel':
          return cancelSession(sessionId)
      }
    },
    onSuccess: () => {
      toast(t('sessions.detail.confirm.done'))
      setPendingAction(null)
      // Le statut change : la liste (et le détail) sont rafraîchis.
      void queryClient.invalidateQueries({ queryKey: queryKeys.sessions.all })
    },
    onError: (error) => {
      if (error instanceof ApiError && error.status === 409) {
        toast.error(t('sessions.detail.errors.conflict'))
      } else if (error instanceof ApiError && error.status === 403) {
        toast.error(t('sessions.detail.errors.forbidden'))
      } else {
        toast.error(
          authErrorMessage(error, {
            network: t('auth.errors.network'),
            fallback: t('auth.errors.server'),
          }),
        )
      }
    },
  })

  const acquisitionMutation = useMutation({
    mutationFn: (action: 'pause' | 'resume') =>
      action === 'pause' ? pauseSession(sessionId) : resumeSession(sessionId),
    onSuccess: (_data, action) => {
      toast(t(action === 'pause' ? 'sessions.detail.pausedToast' : 'sessions.detail.resumedToast'))
      void queryClient.invalidateQueries({ queryKey: queryKeys.sessions.detail(sessionId) })
      void queryClient.invalidateQueries({ queryKey: queryKeys.devices.all })
    },
    onError: (error) => {
      if (error instanceof ApiError && error.code === 'sensor_offline') {
        toast.error(t('sessions.detail.errors.sensorOffline'))
      } else if (error instanceof ApiError && error.code === 'device_not_in_session') {
        toast.error(t('sessions.detail.errors.noDevice'))
      } else if (error instanceof ApiError && error.status === 409) {
        toast.error(t('sessions.detail.errors.conflict'))
      } else {
        toast.error(
          authErrorMessage(error, {
            network: t('auth.errors.network'),
            fallback: t('auth.errors.server'),
          }),
        )
      }
    },
  })

  if (sessionQuery.isPending) {
    return (
      <div className="space-y-6" aria-busy>
        <Skeleton className="h-5 w-40" />
        <Skeleton className="h-9 w-72 max-w-full" />
        <Skeleton className="h-5 w-56" />
        <Skeleton className="h-10 w-full max-w-xl rounded-full" />
        <Skeleton className="h-64 w-full rounded-xl" />
      </div>
    )
  }

  if (sessionQuery.isError) {
    const notFound = sessionQuery.error instanceof ApiError && sessionQuery.error.status === 404
    return (
      <div className="space-y-6">
        <BackLink />
        {notFound ? (
          <EmptyState
            title={t('sessions.detail.notFoundTitle')}
            message={t('sessions.detail.notFoundMessage')}
            actionLabel={t('sessions.detail.back')}
            onAction={() => {
              window.history.back()
            }}
          />
        ) : (
          <ErrorState onRetry={() => void sessionQuery.refetch()} />
        )}
      </div>
    )
  }

  const session = sessionQuery.data
  const title =
    session.exercise?.name ??
    session.workout?.name ??
    t('sessions.detail.titleFallback', { date: formatDateTime(session.created_at, locale) })
  const actions = session.editable ? actionsForStatus(session.status) : []
  const acquisitionPaused = acquisitionReport?.state === 'paused'
  // Entrée du lecteur guidé : une séance rattachée à un plan se déroule
  // (`created` / `recording`) ou se récapitule (`completed`). L'autorité
  // d'écriture reste le backend (403 géré dans le lecteur).
  const showRunEntry =
    session.workout != null &&
    (session.status === 'created' ||
      session.status === 'recording' ||
      session.status === 'completed')

  return (
    <div className="space-y-6">
      <BackLink />

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 space-y-2">
          <h1 className="truncate text-2xl font-semibold tracking-tight sm:text-3xl">{title}</h1>
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
            <StatusBadge kind="session" status={session.status} />
            {session.status === 'recording' && acquisitionReport ? (
              <Badge
                variant={acquisitionPaused ? 'warning' : 'success'}
                data-testid="acquisition-state"
              >
                {acquisitionPaused
                  ? t('sessions.detail.acquisitionPaused')
                  : t('sessions.detail.acquisitionRecording')}
              </Badge>
            ) : null}
            <span>{athleteDisplayName(session.athlete)}</span>
            <span aria-hidden>·</span>
            <span>{t(`sessions.types.${session.session_type}`)}</span>
          </p>
        </div>

        {actions.length > 0 || showRunEntry ? (
          <div className="flex shrink-0 flex-wrap gap-2">
            {showRunEntry ? (
              <Button variant="secondary" asChild>
                <Link to={`/app/sessions/${sessionId}/run`}>
                  {session.status === 'completed' ? (
                    <ClipboardList className="size-4" aria-hidden />
                  ) : (
                    <ListChecks className="size-4" aria-hidden />
                  )}
                  {session.status === 'completed'
                    ? t('sessionRun.entrySummary')
                    : t('sessionRun.entry')}
                </Link>
              </Button>
            ) : null}
            {actions.includes('start') ? (
              <Button onClick={() => setPendingAction('start')}>
                <Play className="size-4" aria-hidden />
                {t('sessions.detail.actions.start')}
              </Button>
            ) : null}
            {actions.includes('complete') ? (
              <>
                {acquisitionPaused ? (
                  <Button
                    variant="secondary"
                    disabled={acquisitionMutation.isPending}
                    onClick={() => acquisitionMutation.mutate('resume')}
                  >
                    <RotateCcw className="size-4" aria-hidden />
                    {t('sessions.detail.actions.resume')}
                  </Button>
                ) : (
                  <Button
                    variant="secondary"
                    disabled={acquisitionMutation.isPending}
                    onClick={() => acquisitionMutation.mutate('pause')}
                  >
                    <Pause className="size-4" aria-hidden />
                    {t('sessions.detail.actions.pause')}
                  </Button>
                )}
                <Button onClick={() => setPendingAction('complete')}>
                  <Square className="size-4" aria-hidden />
                  {t('sessions.detail.actions.complete')}
                </Button>
              </>
            ) : null}
            {actions.includes('cancel') ? (
              <Button variant="destructive" onClick={() => setPendingAction('cancel')}>
                <XCircle className="size-4" aria-hidden />
                {t('sessions.detail.actions.cancel')}
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* Bandeau de progression temps réel (F18) : enregistrement et analyse. */}
      {session.status === 'recording' || session.status === 'completed' ? (
        <SessionProgressBanner
          sessionId={sessionId}
          sessionStatus={session.status}
          realtime={realtime}
        />
      ) : null}

      {/* Rapports & exports (F17) : disponibles une fois la séance terminée. */}
      {session.status === 'completed' ? (
        <Card>
          <CardContent className="space-y-4 pt-6">
            <h2 className="text-base font-semibold">{t('reports.actions.title')}</h2>
            <SessionReportActions sessionId={sessionId} />
          </CardContent>
        </Card>
      ) : null}

      <Tabs value={activeTab} onValueChange={(value) => setTab(value as TabId)}>
        <TabsList aria-label={t('sessions.detail.tabs.ariaLabel')}>
          {TABS.map((tab) => (
            <TabsTrigger key={tab} value={tab}>
              {t(`sessions.detail.tabs.${tab}`)}
            </TabsTrigger>
          ))}
        </TabsList>

        {/* Chargement différé : seul l'onglet actif est monté. */}
        {activeTab === 'summary' ? (
          <TabsContent value="summary">
            <SummaryTab session={session} />
          </TabsContent>
        ) : null}
        {activeTab === 'analysis' ? (
          <TabsContent value="analysis">
            <AnalyticsTab sessionId={sessionId} session={session} />
          </TabsContent>
        ) : null}
        {activeTab === 'insights' ? (
          <TabsContent value="insights">
            <InsightsTab sessionId={sessionId} />
          </TabsContent>
        ) : null}
        {activeTab === 'signals' ? (
          <TabsContent value="signals">
            <SignalsTab sessionId={sessionId} session={session} realtime={realtime} />
          </TabsContent>
        ) : null}
        {activeTab === 'annotations' ? (
          <TabsContent value="annotations">
            <AnnotationsTab sessionId={sessionId} session={session} />
          </TabsContent>
        ) : null}
        {activeTab === 'integrity' ? (
          <TabsContent value="integrity">
            <IntegrityTab />
          </TabsContent>
        ) : null}
      </Tabs>

      <ActionConfirmationDialog
        action={pendingAction}
        isPending={actionMutation.isPending}
        onCancel={() => setPendingAction(null)}
        onConfirm={(action) => void actionMutation.mutateAsync(action).catch(() => undefined)}
      />
    </div>
  )
}

function BackLink() {
  const { t } = useTranslation()
  return (
    <Link
      to="/app/sessions"
      className="inline-flex items-center gap-1.5 text-sm text-muted-foreground underline-offset-4 hover:underline hover:text-foreground focus-visible:outline-2"
    >
      <ArrowLeft className="size-4" aria-hidden />
      {t('sessions.detail.back')}
    </Link>
  )
}

interface ActionConfirmationDialogProps {
  action: 'start' | 'complete' | 'cancel' | null
  isPending: boolean
  onCancel: () => void
  onConfirm: (action: 'start' | 'complete' | 'cancel') => void
}

/** Confirmation avant chaque action d'état (le backend reste l'autorité). */
function ActionConfirmationDialog({
  action,
  isPending,
  onCancel,
  onConfirm,
}: ActionConfirmationDialogProps) {
  const { t } = useTranslation()
  if (!action) return null

  const confirmKey = action === 'start' ? 'start' : action === 'complete' ? 'complete' : 'cancel'

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onCancel()
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t(`sessions.detail.confirm.${confirmKey}Title`)}</DialogTitle>
          <DialogDescription>{t(`sessions.detail.confirm.${confirmKey}Message`)}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="ghost" onClick={onCancel}>
            {t('common.close')}
          </Button>
          <Button
            variant={action === 'cancel' ? 'destructive' : 'default'}
            disabled={isPending}
            onClick={() => onConfirm(action)}
          >
            {t(`sessions.detail.actions.${action}`)}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
