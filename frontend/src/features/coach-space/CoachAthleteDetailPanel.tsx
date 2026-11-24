import { useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  Activity,
  ArrowLeftRight,
  FileText,
  ListChecks,
  UserRound,
  type LucideIcon,
} from 'lucide-react'
import { Link, useParams } from 'react-router'
import { useTranslation } from 'react-i18next'

import { ApiError } from '@/api/client'
import { queryKeys } from '@/api/queryKeys'
import { ErrorState } from '@/components/ErrorState'
import { PageLoading } from '@/components/PageLoading'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { getAthlete } from '@/features/athletes/athleteApi'
import { athleteDisplayName } from '@/features/athletes/athleteDisplay'
import { SessionReportActions } from '@/features/reports/SessionReportActions'
import { formatDateTime } from '@/features/sessions/format'
import { listSessions, type SessionListFilters } from '@/features/sessions/sessionApi'
import { GrantScopeChips } from '@/features/sharing/GrantRow'
import { useActiveAthleteStore } from '@/stores/activeAthleteStore'

import { useCoachActiveGrants } from './useCoachAthletes'

/** Raccourci vers une vue existante ; le scope requis gris le lien s'il manque. */
interface Shortcut {
  id: 'sessions' | 'progression' | 'balance' | 'reports'
  to: string
  icon: LucideIcon
  /** Droit attendu dans le partage (le backend reste l'autorité en cas de 403). */
  scope: string
}

const SHORTCUTS: readonly Shortcut[] = [
  { id: 'sessions', to: '/app/sessions', icon: ListChecks, scope: 'sessions:read' },
  {
    id: 'progression',
    to: '/app/comparisons?tab=progress',
    icon: Activity,
    scope: 'analytics:read',
  },
  {
    id: 'balance',
    to: '/app/comparisons?tab=balance',
    icon: ArrowLeftRight,
    scope: 'analytics:read',
  },
  { id: 'reports', to: '/app/reports', icon: FileText, scope: 'reports:read' },
]

/**
 * Fiche d'un sportif pour son coach (F16) : bannière « données d'un autre
 * utilisateur », niveau d'accès du partage et raccourcis vers les vues
 * existantes. L'athlète est défini comme actif à l'entrée, ce qui alimente
 * les vues ciblées par les raccourcis (même mécanisme que F07).
 */
export function CoachAthleteDetailPanel() {
  const { t } = useTranslation()
  const { athleteId } = useParams<{ athleteId: string }>()
  const setActiveAthlete = useActiveAthleteStore((s) => s.setActiveAthlete)

  useEffect(() => {
    if (athleteId) setActiveAthlete(athleteId)
  }, [athleteId, setActiveAthlete])

  const profileQuery = useQuery({
    queryKey: queryKeys.athletes.detail(athleteId ?? ''),
    queryFn: () => getAthlete(athleteId as string),
    enabled: !!athleteId,
  })
  const grantsQuery = useCoachActiveGrants()
  const grant = (grantsQuery.data ?? []).find((g) => g.athlete_id === athleteId) ?? null

  if (profileQuery.isPending) return <PageLoading />

  // 404 : partage expiré/révocé, en attente, ou identifiant inconnu — même
  // état lisible, sans distinction (le backend ne les différencie pas).
  if (
    profileQuery.isError &&
    profileQuery.error instanceof ApiError &&
    profileQuery.error.status === 404
  ) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center gap-3 py-12 text-center">
          <p className="text-base font-semibold">{t('coachSpace.detail.revokedTitle')}</p>
          <p className="max-w-md text-sm text-muted-foreground">
            {t('coachSpace.detail.revokedMessage')}
          </p>
          <Link
            to="/app/coach"
            className="text-sm font-medium text-primary underline-offset-4 hover:underline"
          >
            {t('coachSpace.detail.backToDashboard')}
          </Link>
        </CardContent>
      </Card>
    )
  }

  if (profileQuery.isError) return <ErrorState onRetry={() => void profileQuery.refetch()} />

  const athlete = profileQuery.data

  return (
    <div className="flex flex-col gap-8">
      {/* Bannière : on est chez un autre utilisateur, pas chez soi. */}
      <div
        role="status"
        className="flex flex-col gap-2 rounded-lg border border-border bg-accent/50 p-4 sm:flex-row sm:items-center sm:justify-between"
      >
        <p className="flex items-center gap-2 text-sm font-medium">
          <UserRound className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          {t('coachSpace.detail.banner', { name: athleteDisplayName(athlete) })}
        </p>
        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <span className="text-xs text-muted-foreground">
            {t('coachSpace.detail.accessLevel')}
          </span>
          {grant ? (
            <GrantScopeChips scopes={grant.scopes} />
          ) : (
            <span className="text-xs text-muted-foreground">
              {t('coachSpace.detail.noGrantFound')}
            </span>
          )}
        </div>
      </div>

      {/* Raccourcis vers les vues existantes de l'athlète actif. */}
      <section aria-label={t('coachSpace.detail.shortcutsTitle')}>
        <h2 className="mb-3 text-base font-semibold">{t('coachSpace.detail.shortcutsTitle')}</h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {SHORTCUTS.map((shortcut) => {
            const allowed = !grant || grant.scopes.includes(shortcut.scope)
            if (!allowed) {
              // Confort d'interface : le backend reste l'autorité (403 géré dans les vues).
              return (
                <div
                  key={shortcut.id}
                  className="flex flex-col gap-1.5 rounded-lg border border-border bg-muted/40 p-4 opacity-75"
                >
                  <span className="flex items-center gap-2 font-medium text-muted-foreground">
                    <shortcut.icon className="size-5 shrink-0" aria-hidden />
                    {t(`coachSpace.detail.${shortcut.id}.title`)}
                  </span>
                  <span className="text-sm text-muted-foreground">
                    {t(`coachSpace.detail.${shortcut.id}.description`)}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {t('coachSpace.detail.missingScope', { scope: shortcut.scope })}
                  </span>
                </div>
              )
            }
            return (
              <Link
                key={shortcut.id}
                to={shortcut.to}
                className="flex items-start gap-3 rounded-lg border border-border bg-card p-4 transition-colors duration-(--duration-fast) hover:border-ring/50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                <shortcut.icon className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden />
                <span className="min-w-0">
                  <span className="block font-medium">
                    {t(`coachSpace.detail.${shortcut.id}.title`)}
                  </span>
                  <span className="block text-sm text-muted-foreground">
                    {t(`coachSpace.detail.${shortcut.id}.description`)}
                  </span>
                </span>
              </Link>
            )
          })}
        </div>
      </section>

      {/* Rapports & exports (F17) : sur la dernière séance terminée de l'athlète. */}
      <section aria-label={t('coachSpace.detail.reportsSectionTitle')}>
        <h2 className="mb-3 text-base font-semibold">
          {t('coachSpace.detail.reportsSectionTitle')}
        </h2>
        <LatestSessionReports athleteId={athleteId as string} />
      </section>
    </div>
  )
}

/**
 * Rapports & exports (F17) de la dernière séance terminée de l'athlète :
 * génération, suivi et téléchargements. Sans séance terminée, message vide —
 * les actions n'existent pas encore pour ce sportif.
 */
function LatestSessionReports({ athleteId }: { athleteId: string }) {
  const { t, i18n } = useTranslation()
  const locale = i18n.resolvedLanguage ?? 'fr'

  // Une seule page : la séance terminée la plus récente (tri côté serveur).
  const filters: SessionListFilters = {
    athlete: athleteId,
    status: 'completed',
    sort_by: 'started_at',
    order: 'desc',
    page_size: 1,
  }
  const query = useQuery({
    queryKey: queryKeys.sessions.list(1, filters),
    queryFn: () => listSessions(1, filters),
  })

  if (query.isPending) return <Skeleton className="h-24 w-full rounded-lg" />
  if (query.isError) return <ErrorState onRetry={() => void query.refetch()} />

  const session = query.data?.results[0] ?? null
  if (!session) {
    return (
      <p className="rounded-lg border border-dashed border-border bg-card/50 p-4 text-sm text-muted-foreground">
        {t('coachSpace.detail.noCompletedSession')}
      </p>
    )
  }

  return (
    <Card>
      <CardContent className="space-y-4 pt-6">
        <p className="text-sm text-muted-foreground">
          {t('coachSpace.detail.latestSessionLabel')} :{' '}
          <Link
            to={`/app/sessions/${session.id}`}
            className="font-medium text-foreground underline-offset-4 hover:underline focus-visible:outline-2"
          >
            {formatDateTime(session.started_at ?? session.created_at, locale)}
          </Link>
        </p>
        <SessionReportActions sessionId={session.id} />
      </CardContent>
    </Card>
  )
}
