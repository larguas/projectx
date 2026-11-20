import { useEffect, useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { TFunction } from 'i18next'
import { Plus, Users } from 'lucide-react'
import { toast } from 'sonner'
import { useTranslation } from 'react-i18next'

import { ApiError } from '@/api/client'
import { queryKeys } from '@/api/queryKeys'
import { ErrorState } from '@/components/ErrorState'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { Skeleton } from '@/components/ui/skeleton'
import { authErrorMessage } from '@/features/authentication/authErrors'
import { useAuth } from '@/features/authentication/useAuth'
import { cn } from '@/lib/utils'

import { TeamCreateDialog } from './TeamCreateDialog'
import {
  addTeamMember,
  listTeamMembers,
  listTeams,
  removeTeamMember,
  searchUsers,
  type InviteMemberRole,
  type Team,
  type TeamMembership,
  type UserSearchResult,
} from './teamApi'

/** Badge de statut d'adhésion (en attente / actif / retiré) ; variantes AA du badge partagé. */
function StatusBadge({ status }: { status: TeamMembership['status'] }) {
  const { t } = useTranslation()
  const variants: Record<TeamMembership['status'], 'success' | 'warning' | 'destructive'> = {
    active: 'success',
    pending: 'warning',
    removed: 'destructive',
  }
  return <Badge variant={variants[status]}>{t(`teams.detail.statuses.${status}`)}</Badge>
}

/** Codes d'erreurs stables du backend → messages dédiés (jamais de message brut). */
function removeErrorMessage(error: unknown, t: TFunction): string {
  if (error instanceof ApiError) {
    switch (error.code) {
      case 'forbidden':
        return t('teams.errors.forbidden')
      case 'not_found':
        return t('teams.errors.notFound')
    }
  }
  return authErrorMessage(error, {
    network: t('auth.errors.network'),
    fallback: t('auth.errors.server'),
  })
}

/** Erreurs stables de l'invitation : `forbidden` (403), `conflict` (409, déjà membre). */
function inviteErrorMessage(error: unknown, t: TFunction): string {
  if (error instanceof ApiError) {
    switch (error.code) {
      case 'forbidden':
        return t('teams.errors.forbidden')
      case 'conflict':
        return t('teams.detail.inviteConflict')
    }
  }
  return authErrorMessage(error, {
    network: t('auth.errors.network'),
    fallback: t('auth.errors.server'),
  })
}

/**
 * Ajout d'un membre par invitation (propriétaire uniquement) : recherche
 * d'utilisateurs (différée ~300 ms, `q` ≥ 2 caractères), sélection du compte,
 * choix du rôle puis invitation. L'état est remis à zéro à chaque changement
 * d'équipe (clé `team.id` côté parent).
 */
function AddMemberSection({ team }: { team: Team }) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()

  // Saisie brute + terme différé (~300 ms) pour ne pas inonder l'endpoint.
  const [searchInput, setSearchInput] = useState('')
  const [debouncedInput, setDebouncedInput] = useState('')
  useEffect(() => {
    const handle = setTimeout(() => setDebouncedInput(searchInput), 300)
    return () => clearTimeout(handle)
  }, [searchInput])

  // La requête ne part que si le terme trimmé fait au moins 2 caractères.
  const queryTerm = debouncedInput.trim()
  const searchQuery = useQuery({
    queryKey: queryKeys.users.search(queryTerm),
    enabled: queryTerm.length >= 2,
    queryFn: () => searchUsers(queryTerm),
  })
  const results = searchQuery.data ?? []

  // Compte sélectionné + rôle (défaut : sportif, le cas le plus fréquent).
  const [selectedUser, setSelectedUser] = useState<UserSearchResult | null>(null)
  const [role, setRole] = useState<InviteMemberRole>('athlete')
  const [inviting, setInviting] = useState(false)
  const [inviteError, setInviteError] = useState<string | null>(null)

  const onInvite = async () => {
    if (selectedUser === null || inviting) return // Un seul envoi à la fois.
    setInviting(true)
    setInviteError(null)
    try {
      await addTeamMember(team.id, { user_id: selectedUser.id, role })
      toast(
        t('teams.detail.invited', {
          name: selectedUser.display_name ?? t('teams.detail.unknownUser'),
        }),
      )
      setSelectedUser(null)
      void queryClient.invalidateQueries({ queryKey: queryKeys.teams.members(team.id) })
    } catch (error) {
      setInviteError(inviteErrorMessage(error, t))
    } finally {
      setInviting(false)
    }
  }

  return (
    <section
      aria-label={t('teams.detail.addMemberTitle')}
      className="space-y-3 rounded-xl border border-border/60 p-4"
    >
      <p className="text-sm font-medium">{t('teams.detail.addMemberTitle')}</p>
      <div className="space-y-1.5">
        <label htmlFor={`team-user-search-${team.id}`} className="text-sm text-muted-foreground">
          {t('teams.detail.searchLabel')}
        </label>
        <Input
          id={`team-user-search-${team.id}`}
          value={searchInput}
          placeholder={t('teams.detail.searchPlaceholder')}
          autoComplete="off"
          onChange={(event) => setSearchInput(event.target.value)}
        />
      </div>
      {queryTerm.length >= 2 ? (
        searchQuery.isPending ? (
          <p aria-busy className="text-sm text-muted-foreground">
            {t('teams.detail.searching')}
          </p>
        ) : searchQuery.isError ? (
          <div role="alert" className="flex items-center justify-between gap-3 text-sm">
            <span className="text-destructive">{t('teams.detail.searchError')}</span>
            <Button size="sm" variant="ghost" onClick={() => void searchQuery.refetch()}>
              {t('common.retry')}
            </Button>
          </div>
        ) : results.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('teams.detail.noResults')}</p>
        ) : (
          <ul className="max-h-60 space-y-1 overflow-y-auto">
            {results.map((result) => {
              const selected = selectedUser?.id === result.id
              return (
                <li key={result.id}>
                  <button
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setSelectedUser(result)}
                    className={cn(
                      'w-full rounded-lg px-3 py-2 text-left text-sm transition-colors duration-(--duration-fast)',
                      'focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring',
                      selected ? 'bg-accent text-accent-foreground' : 'hover:bg-muted/60',
                    )}
                  >
                    {result.display_name ?? t('teams.detail.unknownUser')}
                  </button>
                </li>
              )
            })}
          </ul>
        )
      ) : null}
      {selectedUser !== null ? (
        <div className="space-y-3">
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">{t('teams.detail.roleLabel')}</legend>
            <RadioGroup
              value={role}
              onValueChange={(value) => setRole(value as InviteMemberRole)}
              aria-label={t('teams.detail.roleLabel')}
            >
              {(['athlete', 'coach'] as const).map((value) => (
                <div key={value} className="flex items-center gap-2">
                  <RadioGroupItem value={value} id={`team-invite-role-${team.id}-${value}`} />
                  <label
                    htmlFor={`team-invite-role-${team.id}-${value}`}
                    className="cursor-pointer text-sm"
                  >
                    {t(`teams.detail.roles.${value}`)}
                  </label>
                </div>
              ))}
            </RadioGroup>
          </fieldset>
          <Button size="sm" disabled={inviting} onClick={() => void onInvite()}>
            {inviting ? t('teams.detail.inviting') : t('teams.detail.inviteButton')}
          </Button>
        </div>
      ) : null}
      {inviteError !== null ? (
        <p role="alert" className="text-sm text-destructive">
          {inviteError}
        </p>
      ) : null}
    </section>
  )
}

/**
 * Section « Équipes » (F07) : liste de mes équipes, création, détail d'une équipe
 * avec ses membres (rôle, statut), retrait et ajout par invitation (recherche
 * d'utilisateurs + rôle coach/sportif, réservé au propriétaire).
 */
export function TeamsPanel() {
  const { t } = useTranslation()
  const { user } = useAuth()
  const queryClient = useQueryClient()

  // Sélection explicite (clic ou création) ; à défaut, première équipe.
  // État dérivé (pas d'effet de synchronisation) : le premier rendu avec des
  // équipes est déjà cohérent, sans frame intermédiaire non sélectionnée.
  const [explicitTeamId, setExplicitTeamId] = useState<string | null>(null)
  const [createOpen, setCreateOpen] = useState(false)
  const [removal, setRemoval] = useState<{ team: Team; member: TeamMembership } | null>(null)
  const [removing, setRemoving] = useState(false)
  const [removalError, setRemovalError] = useState<string | null>(null)

  const teamsQuery = useQuery({
    queryKey: queryKeys.teams.list(1),
    queryFn: () => listTeams(1),
  })
  const teams = useMemo(() => teamsQuery.data?.results ?? [], [teamsQuery.data])
  const selectedTeam =
    teams.find((team) => team.id === explicitTeamId) ??
    (explicitTeamId === null ? teams[0] : undefined) ??
    null
  const selectedTeamId = selectedTeam?.id ?? null

  const membersQuery = useQuery({
    queryKey: queryKeys.teams.members(selectedTeamId ?? ''),
    enabled: selectedTeamId !== null,
    queryFn: () => listTeamMembers(selectedTeamId as string),
  })
  const members = membersQuery.data?.results ?? []

  // Retrait autorisé pour le propriétaire ou le membre lui-même (le backend
  // reste l'autorité : `forbidden` 403 sinon).
  const canRemoveMember = (member: TeamMembership) =>
    user !== null && (selectedTeam?.owner_id === user.id || member.user_id === user.id)

  // L'ajout par invitation est réservé au propriétaire (le backend reste l'autorité).
  const isOwner = user !== null && selectedTeam !== null && selectedTeam.owner_id === user.id

  const handleRemoveConfirm = async () => {
    if (!removal || removing) return
    setRemoving(true)
    setRemovalError(null)
    try {
      await removeTeamMember(removal.team.id, removal.member.user_id)
      toast(t('teams.detail.removed'))
      setRemoval(null)
      void queryClient.invalidateQueries({ queryKey: queryKeys.teams.members(removal.team.id) })
    } catch (error) {
      setRemovalError(removeErrorMessage(error, t))
    } finally {
      setRemoving(false)
    }
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1.5">
              <CardTitle>{t('teams.title')}</CardTitle>
              <CardDescription>{t('teams.description')}</CardDescription>
            </div>
            <Button size="sm" onClick={() => setCreateOpen(true)}>
              <Plus aria-hidden />
              {t('teams.createButton')}
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          {teamsQuery.isError ? (
            <ErrorState onRetry={() => void teamsQuery.refetch()} />
          ) : teamsQuery.isPending ? (
            <div className="space-y-3" aria-busy data-testid="teams-loading">
              {[0, 1].map((row) => (
                <Skeleton key={row} className="h-12 w-full" />
              ))}
            </div>
          ) : teams.length === 0 ? (
            <div className="flex flex-col items-center gap-2 py-10 text-center">
              <Users aria-hidden className="size-8 text-muted-foreground/60" />
              <p className="text-sm font-medium">{t('teams.emptyTitle')}</p>
              <p className="max-w-sm text-sm text-muted-foreground">{t('teams.emptyMessage')}</p>
            </div>
          ) : (
            <ul className="divide-y divide-border/60 overflow-hidden rounded-xl border border-border/60">
              {teams.map((team) => {
                const selected = team.id === selectedTeamId
                return (
                  <li key={team.id}>
                    <button
                      type="button"
                      aria-pressed={selected}
                      onClick={() => setExplicitTeamId(team.id)}
                      className={cn(
                        'flex w-full flex-col gap-1 px-4 py-3 text-left transition-colors duration-(--duration-fast)',
                        'focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring',
                        selected ? 'bg-accent' : 'hover:bg-muted/60',
                      )}
                    >
                      <span className="text-sm font-medium">{team.name}</span>
                      {/* Sur la surface accent, le texte utilise le token de premier plan dédié. */}
                      <span
                        className={cn(
                          'text-xs',
                          selected ? 'text-accent-foreground' : 'text-muted-foreground',
                        )}
                      >
                        {team.owner_email}
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </CardContent>
      </Card>

      {selectedTeam ? (
        <Card>
          <CardHeader>
            <CardTitle>{selectedTeam.name}</CardTitle>
            <CardDescription>{t('teams.detail.membersTitle')}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {membersQuery.isError ? (
              <ErrorState onRetry={() => void membersQuery.refetch()} />
            ) : membersQuery.isPending ? (
              <div className="space-y-3" aria-busy data-testid="team-members-loading">
                {[0, 1].map((row) => (
                  <Skeleton key={row} className="h-10 w-full" />
                ))}
              </div>
            ) : members.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">
                {t('teams.detail.emptyMembers')}
              </p>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-border/60">
                <table className="w-full min-w-[480px] text-sm">
                  <thead>
                    <tr className="border-b border-border bg-muted/40 text-left">
                      <th
                        scope="col"
                        className="px-4 py-2.5 text-xs font-medium text-muted-foreground"
                      >
                        {t('teams.detail.columns.member')}
                      </th>
                      <th
                        scope="col"
                        className="px-4 py-2.5 text-xs font-medium text-muted-foreground"
                      >
                        {t('teams.detail.columns.role')}
                      </th>
                      <th
                        scope="col"
                        className="px-4 py-2.5 text-xs font-medium text-muted-foreground"
                      >
                        {t('teams.detail.columns.status')}
                      </th>
                      <th scope="col" className="sr-only">
                        {t('teams.detail.removeButton')}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {members.map((member) => (
                      <tr key={member.id}>
                        <td className="px-4 py-3">{member.email}</td>
                        <td className="px-4 py-3 text-muted-foreground">
                          {t(`teams.detail.roles.${member.role}`)}
                        </td>
                        <td className="px-4 py-3">
                          <StatusBadge status={member.status} />
                        </td>
                        <td className="px-4 py-3 text-right">
                          {canRemoveMember(member) ? (
                            <Button
                              size="sm"
                              variant="ghost"
                              className="text-destructive hover:text-destructive"
                              onClick={() => setRemoval({ team: selectedTeam, member })}
                            >
                              {t('teams.detail.removeButton')}
                            </Button>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {isOwner ? (
              // Clé par équipe : l'état de recherche/invitations est remis à zéro
              // quand on change d'équipe.
              <AddMemberSection key={selectedTeam.id} team={selectedTeam} />
            ) : (
              <p className="text-xs text-muted-foreground">{t('teams.detail.inviteNote')}</p>
            )}
          </CardContent>
        </Card>
      ) : null}

      <TeamCreateDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        onCreated={(teamId) => setExplicitTeamId(teamId)}
      />

      <Dialog
        open={removal !== null}
        onOpenChange={(open) => {
          if (!open && !removing) {
            setRemoval(null)
            setRemovalError(null)
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('teams.detail.removeConfirmTitle')}</DialogTitle>
            <DialogDescription>
              {removal
                ? t('teams.detail.removeConfirmMessage', {
                    name: removal.member.email,
                    team: removal.team.name,
                  })
                : ''}
            </DialogDescription>
          </DialogHeader>
          {removalError ? (
            <p
              role="alert"
              className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
            >
              {removalError}
            </p>
          ) : null}
          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              disabled={removing}
              onClick={() => {
                setRemoval(null)
                setRemovalError(null)
              }}
            >
              {t('common.close')}
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={removing}
              onClick={() => void handleRemoveConfirm()}
            >
              {removing ? t('teams.detail.removing') : t('teams.detail.removeConfirmAction')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
