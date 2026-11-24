import { useMemo, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import type { LegacyColumnDef } from '@tanstack/react-table/legacy'
import { Search } from 'lucide-react'
import { Link } from 'react-router'
import { toast } from 'sonner'
import { useTranslation } from 'react-i18next'

import { queryKeys } from '@/api/queryKeys'
import { EmptyState } from '@/components/EmptyState'
import { ErrorState } from '@/components/ErrorState'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { DataTable } from '@/components/ui/data-table'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { athleteDisplayName } from '@/features/athletes/athleteDisplay'
import { GrantScopeChips } from '@/features/sharing/GrantRow'
import { acceptGrant, denyGrant } from '@/features/sharing/grantsApi'

import {
  useCoachAthletes,
  useCoachPendingGrants,
  useTeamNames,
  type CoachAthleteEntry,
} from './useCoachAthletes'

/** Filtre client du tableau de bord (petit volume : la règle F16). */
type AccessFilter = 'all' | 'direct' | 'team' | 'alerts'

/** Date ISO de la dernière séance terminée (tri + affichage), ou `null`. */
function lastSessionDate(entry: CoachAthleteEntry): string | null {
  const session = entry.summary?.sessions.last_session
  return session ? (session.started_at ?? session.created_at) : null
}

/**
 * Tableau de bord de l'espace coach (F16) : les sportifs qui ont accordé un
 * partage actif, leur activité récente, leurs alertes et le niveau d'accès.
 * Regroupement par type d'accès (partages directs / équipes) ; recherche,
 * filtre et tri côté client sur ce petit volume.
 */
export function CoachDashboardPanel() {
  const { t, i18n } = useTranslation()
  const queryClient = useQueryClient()
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<AccessFilter>('all')

  const { entries, isPending, error, refetch } = useCoachAthletes()
  const teamNames = useTeamNames()
  const pendingGrants = useCoachPendingGrants()

  const locale = i18n.resolvedLanguage ?? 'fr'
  const formatDate = (iso: string) =>
    new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(new Date(iso))

  // Recherche sur le nom affiché et le sport ; filtre par type d'accès ou
  // présence d'alertes. Tout est client : un coach suit peu de sportifs.
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return entries.filter((entry) => {
      if (q) {
        const name = athleteDisplayName(entry.row.athlete).toLowerCase()
        const sport = (entry.row.athlete.sport ?? '').toLowerCase()
        if (!name.includes(q) && !sport.includes(q)) return false
      }
      const grant = entry.row.grant
      const viaTeam = !!grant && grant.grantee_type === 'team'
      if (filter === 'direct' && viaTeam) return false
      if (filter === 'team' && !viaTeam) return false
      if (filter === 'alerts' && (entry.summary?.sessions.attention_count ?? 0) === 0) return false
      return true
    })
  }, [entries, search, filter])

  // Regroupement : partages directs d'un côté, une section par équipe de l'autre.
  const groups = useMemo(() => {
    const direct: CoachAthleteEntry[] = []
    const byTeam = new Map<string, CoachAthleteEntry[]>()
    for (const entry of filtered) {
      const grant = entry.row.grant
      if (grant && grant.grantee_type === 'team' && grant.grantee_team_id) {
        const list = byTeam.get(grant.grantee_team_id) ?? []
        list.push(entry)
        byTeam.set(grant.grantee_team_id, list)
      } else {
        direct.push(entry)
      }
    }
    return { direct, byTeam }
  }, [filtered])

  // Accepter/refuser une invitation : le partage passe `pending` → `active`
  // (ou disparaît), et la liste des sportifs autorisés change aussi.
  const invalidateShares = () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.grants.all })
    void queryClient.invalidateQueries({ queryKey: queryKeys.athletes.all })
  }
  const acceptMutation = useMutation({
    mutationFn: (grantId: string) => acceptGrant(grantId),
    onSuccess: () => {
      invalidateShares()
      toast.success(t('coachSpace.dashboard.acceptedToast'))
    },
    onError: () => toast.error(t('coachSpace.dashboard.actionError')),
  })
  const denyMutation = useMutation({
    mutationFn: (grantId: string) => denyGrant(grantId),
    onSuccess: () => {
      invalidateShares()
      toast.success(t('coachSpace.dashboard.deniedToast'))
    },
    onError: () => toast.error(t('coachSpace.dashboard.actionError')),
  })

  const columns = useMemo<LegacyColumnDef<CoachAthleteEntry, unknown>[]>(
    () => [
      {
        id: 'athlete',
        header: t('coachSpace.dashboard.colAthlete'),
        accessorFn: (entry) => athleteDisplayName(entry.row.athlete),
        cell: ({ row }) => {
          const { athlete } = row.original.row
          return (
            <div className="min-w-0">
              <span className="block truncate font-medium">{athleteDisplayName(athlete)}</span>
              {athlete.sport ? (
                <span className="block truncate text-xs text-muted-foreground">
                  {athlete.sport}
                </span>
              ) : null}
            </div>
          )
        },
      },
      {
        id: 'lastSession',
        header: t('coachSpace.dashboard.colLastSession'),
        accessorFn: (entry) => lastSessionDate(entry) ?? '',
        cell: ({ row }) => {
          const entry = row.original
          if (entry.summaryError) return <span className="text-muted-foreground">—</span>
          const session = entry.summary?.sessions.last_session
          if (!session)
            return (
              <span className="text-muted-foreground">
                {t('coachSpace.dashboard.noLastSession')}
              </span>
            )
          const date = formatDate(session.started_at ?? session.created_at)
          return (
            <div className="min-w-0">
              <span className="block tabular-nums">{date}</span>
              {session.exercise?.name ? (
                <span className="block truncate text-xs text-muted-foreground">
                  {session.exercise.name}
                </span>
              ) : null}
            </div>
          )
        },
      },
      {
        id: 'sessions',
        header: t('coachSpace.dashboard.colSessions'),
        accessorFn: (entry) => entry.summary?.sessions.count_30d ?? 0,
        cell: ({ row }) => {
          const sessions = row.original.summary?.sessions
          if (!sessions || row.original.summaryError)
            return <span className="text-muted-foreground">—</span>
          return (
            <span className="tabular-nums">
              {sessions.count_7d} / {sessions.count_30d} / {sessions.count_90d}
            </span>
          )
        },
      },
      {
        id: 'alerts',
        header: t('coachSpace.dashboard.colAlerts'),
        accessorFn: (entry) => entry.summary?.sessions.attention_count ?? 0,
        cell: ({ row }) => {
          const count = row.original.summary?.sessions.attention_count ?? 0
          if (row.original.summaryError || count === 0)
            return (
              <span className="text-muted-foreground">{t('coachSpace.dashboard.alertsNone')}</span>
            )
          // Teinte d'alerte sans jugement : le détail se consulte sur la fiche.
          return <Badge variant="warning">{t('coachSpace.dashboard.alertsCount', { count })}</Badge>
        },
      },
      {
        id: 'access',
        header: t('coachSpace.dashboard.colAccess'),
        cell: ({ row }) => {
          const grant = row.original.row.grant
          if (!grant) return <span className="text-muted-foreground">—</span>
          const teamName =
            grant.grantee_type === 'team' && grant.grantee_team_id
              ? (teamNames.data?.get(grant.grantee_team_id) ?? grant.grantee_team_id.slice(0, 8))
              : null
          return (
            <div className="flex max-w-xs flex-col gap-1.5">
              <GrantScopeChips scopes={grant.scopes} />
              <span className="text-xs text-muted-foreground">
                {teamName
                  ? t('coachSpace.dashboard.teamGrant', { name: teamName })
                  : t('coachSpace.dashboard.directGrant')}
                {' · '}
                {grant.expires_at
                  ? t('coachSpace.dashboard.expiresOn', { date: formatDate(grant.expires_at) })
                  : t('coachSpace.dashboard.expiryNever')}
              </span>
            </div>
          )
        },
      },
      {
        id: 'action',
        header: t('coachSpace.dashboard.viewDetails'),
        cell: ({ row }) => (
          <Link
            to={`/app/coach/athletes/${row.original.row.athlete.id}`}
            className="text-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            {t('coachSpace.dashboard.viewDetails')}
          </Link>
        ),
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `formatDate` est stable par langue.
    [t, teamNames.data],
  )

  const pending = pendingGrants.data?.results ?? []
  const busy = acceptMutation.isPending || denyMutation.isPending

  return (
    <div className="flex flex-col gap-8">
      {/* Barre d'outils : recherche + filtre par type d'accès. */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative w-full max-w-xs">
          <Search
            aria-hidden
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={t('coachSpace.dashboard.searchPlaceholder')}
            aria-label={t('coachSpace.dashboard.searchPlaceholder')}
            className="pl-9"
          />
        </div>
        <select
          value={filter}
          onChange={(event) => setFilter(event.target.value as AccessFilter)}
          aria-label={t('coachSpace.dashboard.filterLabel')}
          className="h-9 rounded-lg border border-border bg-transparent px-3 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <option value="all">{t('coachSpace.dashboard.filterAll')}</option>
          <option value="direct">{t('coachSpace.dashboard.filterDirect')}</option>
          <option value="team">{t('coachSpace.dashboard.filterTeam')}</option>
          <option value="alerts">{t('coachSpace.dashboard.filterAlerts')}</option>
        </select>
      </div>

      {/* Invitations en attente : action attendue du coach. */}
      {pending.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>{t('coachSpace.dashboard.pendingTitle')}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            {pending.map((grant) => (
              <div
                key={grant.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-3"
              >
                <div className="flex min-w-0 flex-col gap-1.5">
                  <span className="truncate text-sm font-medium">
                    {grant.athlete_display_name ?? '—'}
                  </span>
                  <GrantScopeChips scopes={grant.scopes} />
                </div>
                <div className="flex items-center gap-2">
                  <Button size="sm" disabled={busy} onClick={() => acceptMutation.mutate(grant.id)}>
                    {t('coachSpace.dashboard.accept')}
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={busy}
                    onClick={() => denyMutation.mutate(grant.id)}
                  >
                    {t('coachSpace.dashboard.deny')}
                  </Button>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}

      {error ? (
        <ErrorState onRetry={() => void refetch()} />
      ) : isPending ? (
        <div className="flex flex-col gap-3" aria-hidden>
          {[0, 1, 2].map((index) => (
            <Skeleton key={index} className="h-16 w-full rounded-lg" />
          ))}
        </div>
      ) : entries.length === 0 ? (
        <EmptyState
          title={t('coachSpace.dashboard.emptyTitle')}
          message={t('coachSpace.dashboard.emptyDescription')}
        />
      ) : filtered.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border px-6 py-10 text-center text-sm text-muted-foreground">
          {t('coachSpace.dashboard.noMatches')}
        </p>
      ) : (
        <div className="flex flex-col gap-8">
          {groups.direct.length > 0 ? (
            <section aria-label={t('coachSpace.dashboard.groupDirect')}>
              <h2 className="mb-3 text-base font-semibold">
                {t('coachSpace.dashboard.groupDirect')}
              </h2>
              <DataTable
                columns={columns}
                data={groups.direct}
                getRowId={(entry) => entry.row.athlete.id}
              />
            </section>
          ) : null}
          {[...groups.byTeam.entries()].map(([teamId, teamEntries]) => (
            <section
              key={teamId}
              aria-label={t('coachSpace.dashboard.groupTeam', {
                name: teamNames.data?.get(teamId) ?? teamId.slice(0, 8),
              })}
            >
              <h2 className="mb-3 text-base font-semibold">
                {t('coachSpace.dashboard.groupTeam', {
                  name: teamNames.data?.get(teamId) ?? teamId.slice(0, 8),
                })}
              </h2>
              <DataTable
                columns={columns}
                data={teamEntries}
                getRowId={(entry) => entry.row.athlete.id}
              />
            </section>
          ))}
        </div>
      )}
    </div>
  )
}
