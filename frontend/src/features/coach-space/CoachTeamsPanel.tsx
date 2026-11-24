import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { useTranslation } from 'react-i18next'

import { queryKeys } from '@/api/queryKeys'
import { EmptyState } from '@/components/EmptyState'
import { ErrorState } from '@/components/ErrorState'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { useSessionStore } from '@/features/authentication/sessionStore'
import type { Grant } from '@/features/sharing/grantsApi'
import { GrantScopeChips } from '@/features/sharing/GrantRow'
import {
  acceptTeamMembership,
  listTeamMembers,
  listTeams,
  type Team,
  type TeamMembership,
} from '@/features/teams/teamApi'

import { useCoachActiveGrants } from './useCoachAthletes'

/** Clés des badges de rôle (valeurs issues du schéma généré). */
const ROLE_BADGE_KEYS: Record<TeamMembership['role'], string> = {
  owner: 'coachSpace.teams.roleOwner',
  coach: 'coachSpace.teams.roleCoach',
  athlete: 'coachSpace.teams.roleAthlete',
}

/** Libellés du statut d'adhésion (en attente / actif / retiré). */
const STATUS_LABEL_KEYS: Record<TeamMembership['status'], string> = {
  pending: 'coachSpace.teams.memberPending',
  active: 'coachSpace.teams.memberActive',
  removed: 'coachSpace.teams.memberRemoved',
}

/** Carte d'une équipe : propriétaire, membres (rôle + statut) et accès de l'équipe. */
function TeamCard({
  team,
  members,
  grants,
  myUserId,
  busy,
  onAccept,
}: {
  team: Team
  members: TeamMembership[]
  /** Partages actifs adressés à cette équipe (filtrés par `grantee_team_id`). */
  grants: Grant[]
  myUserId: string | null
  busy: boolean
  onAccept: (teamId: string) => void
}) {
  const { t } = useTranslation()

  // Ma propre adhésion en attente : c'est la seule action de l'écran.
  const myPending = members.find(
    (member) => member.user_id === myUserId && member.status === 'pending',
  )

  return (
    <Card>
      <CardHeader>
        <CardTitle>{team.name}</CardTitle>
        <CardDescription>
          {t('coachSpace.teams.owner', { email: team.owner_email })}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        {/* Membres : e-mail, badge de rôle et libellé de statut. */}
        <section aria-label={t('coachSpace.teams.membersTitle')}>
          <h3 className="mb-2 text-sm font-semibold">{t('coachSpace.teams.membersTitle')}</h3>
          {members.length === 0 ? (
            <p className="text-sm text-muted-foreground">—</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {members.map((member) => (
                <li
                  key={member.id}
                  className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-border px-3 py-2"
                >
                  <span className="min-w-0 flex-1 truncate text-sm">{member.email}</span>
                  <Badge variant="secondary" className="font-normal">
                    {t(ROLE_BADGE_KEYS[member.role])}
                  </Badge>
                  <span className="text-xs text-muted-foreground">
                    {t(STATUS_LABEL_KEYS[member.status])}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Acceptation de mon invitation en attente. */}
        {myPending ? (
          <Button size="sm" disabled={busy} onClick={() => onAccept(team.id)}>
            {t('coachSpace.teams.acceptInvitation')}
          </Button>
        ) : null}

        {/* Accès de l'équipe : partages actifs qui l'adressent. */}
        <section aria-label={t('coachSpace.teams.teamAccessTitle')}>
          <h3 className="mb-2 text-sm font-semibold">{t('coachSpace.teams.teamAccessTitle')}</h3>
          {grants.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('coachSpace.teams.teamAccessEmpty')}</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {grants.map((grant) => (
                <li
                  key={grant.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border px-3 py-2"
                >
                  <span className="min-w-0 truncate text-sm font-medium">
                    {grant.athlete_display_name ?? '—'}
                  </span>
                  <GrantScopeChips scopes={grant.scopes} />
                </li>
              ))}
            </ul>
          )}
        </section>
      </CardContent>
    </Card>
  )
}

/**
 * Équipes de l'espace coach (F16) : mes équipes, leurs membres et l'accès que
 * chaque équipe donne à ses données. L'acceptation d'une adhésion en attente
 * est la seule mutation de l'écran (le backend reste l'autorité).
 */
export function CoachTeamsPanel() {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const myUserId = useSessionStore((state) => state.user?.id ?? null)

  const teamsQuery = useQuery({
    queryKey: queryKeys.teams.list(1),
    queryFn: () => listTeams(1),
  })
  // Partages actifs (hook F07, cache partagé) : seuls ceux adressés à une équipe
  // intéressent cette vue ; le filtre par équipe se fait ci-dessous.
  const grantsQuery = useCoachActiveGrants()

  // Une requête de membres par équipe, sur la clé F07 (cache partagé).
  const memberResults = useQueries({
    queries: (teamsQuery.data?.results ?? []).map((team) => ({
      queryKey: queryKeys.teams.members(team.id),
      queryFn: () => listTeamMembers(team.id),
    })),
  })

  const acceptMutation = useMutation({
    mutationFn: (teamId: string) => acceptTeamMembership(teamId),
    onSuccess: () => {
      // L'adhésion a changé : on recharge les équipes et leurs membres.
      void queryClient.invalidateQueries({ queryKey: queryKeys.teams.all })
      toast.success(t('coachSpace.teams.acceptedToast'))
    },
    onError: () => toast.error(t('coachSpace.teams.actionError')),
  })

  const teams = teamsQuery.data?.results ?? []
  const isPending =
    teamsQuery.isPending ||
    grantsQuery.isPending ||
    memberResults.some((result) => result.isPending)
  const error = teamsQuery.error ?? grantsQuery.error

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1.5">
        <h2 className="text-base font-semibold">{t('coachSpace.teams.title')}</h2>
        <p className="max-w-prose text-sm text-muted-foreground">
          {t('coachSpace.teams.description')}
        </p>
      </header>

      {error ? (
        <ErrorState
          onRetry={() => void Promise.all([teamsQuery.refetch(), grantsQuery.refetch()])}
        />
      ) : isPending ? (
        <div className="flex flex-col gap-3" aria-hidden>
          {[0, 1].map((index) => (
            <Skeleton key={index} className="h-48 w-full rounded-lg" />
          ))}
        </div>
      ) : teams.length === 0 ? (
        <EmptyState
          title={t('coachSpace.teams.emptyTitle')}
          message={t('coachSpace.teams.emptyDescription')}
        />
      ) : (
        <div className="flex flex-col gap-6">
          {teams.map((team, index) => (
            <TeamCard
              key={team.id}
              team={team}
              members={memberResults[index]?.data?.results ?? []}
              grants={(grantsQuery.data ?? []).filter(
                (grant) => grant.grantee_type === 'team' && grant.grantee_team_id === team.id,
              )}
              myUserId={myUserId}
              busy={acceptMutation.isPending}
              onAccept={(teamId) => acceptMutation.mutate(teamId)}
            />
          ))}
        </div>
      )}
    </div>
  )
}
