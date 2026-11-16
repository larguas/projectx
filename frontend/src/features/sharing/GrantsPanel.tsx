import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Info, Share2 } from 'lucide-react'
import { toast } from 'sonner'
import { useTranslation } from 'react-i18next'

import { ApiError } from '@/api/client'
import { queryKeys } from '@/api/queryKeys'
import { ErrorState } from '@/components/ErrorState'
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
import { Skeleton } from '@/components/ui/skeleton'
import { findOwnProfile } from '@/features/athletes/athleteApi'
import { useAuthorizedAthletes } from '@/features/athletes/useAuthorizedAthletes'
import { useAuth } from '@/features/authentication/useAuth'
import { useMediaQuery } from '@/hooks/useMediaQuery'

import { GrantCreateDialog } from './GrantCreateDialog'
import {
  GrantRecipientName,
  GrantRow,
  GrantScopeChips,
  GrantStatusBadge,
  GrantTypeBadge,
} from './GrantRow'
import { listGrants, revokeGrant, type Grant } from './grantsApi'

/**
 * Section « Mes autorisations » (F07) : les partages que J'AI accordés
 * (coach ou équipe), avec création et révocation immédiate confirmée. La
 * liste du backend inclut aussi les partages qui me sont adressés (coach) —
 * ils appartiennent à « Invitations reçues » et sont filtrés ici. E-mail non
 * vérifié : pas de création, message clair.
 */
export function GrantsPanel() {
  const { t, i18n } = useTranslation()
  const queryClient = useQueryClient()
  const { user, isEmailVerified } = useAuth()
  // Le tableau ne tient pas sur un écran de 390 px : liste empilée sous le
  // breakpoint `sm` (640 px), tableau au-dessus.
  const isDesktop = useMediaQuery('(min-width: 640px)')

  // Le partage ne concerne que « moi » : il faut un propre profil sportif.
  const athletesQuery = useAuthorizedAthletes()
  const ownProfile = findOwnProfile(athletesQuery.data ?? [])

  const [page, setPage] = useState(1)
  const [createOpen, setCreateOpen] = useState(false)
  const [target, setTarget] = useState<Grant | null>(null)
  const [revoking, setRevoking] = useState(false)
  const [revokeError, setRevokeError] = useState<string | null>(null)

  const { data, isPending, isError, refetch } = useQuery({
    queryKey: queryKeys.grants.list(page),
    queryFn: () => listGrants(page),
  })

  // Seuls mes partages : `granted_by` = moi (le backend renvoie aussi les
  // partages adressés à mon profil coach, gérés côté « Invitations reçues »).
  const grants = (data?.results ?? []).filter((grant) => grant.granted_by_id === user?.id)

  const openConfirmation = (grant: Grant) => {
    setTarget(grant)
    setRevokeError(null)
  }

  const onConfirmRevoke = async () => {
    if (!target || revoking) return // Protection contre le double envoi.
    setRevoking(true)
    setRevokeError(null)
    try {
      await revokeGrant(target.id)
      toast(t('sharing.revoked'))
      setTarget(null)
      void queryClient.invalidateQueries({ queryKey: queryKeys.grants.all })
    } catch (error) {
      setRevokeError(
        error instanceof ApiError && error.status === 0
          ? t('auth.errors.network')
          : t('auth.errors.server'),
      )
    } finally {
      setRevoking(false)
    }
  }

  /** Date d'expiration (ou « sans limite ») ; le backend renvoie un date-time. */
  const formatExpiry = (value: string | null) => {
    if (!value) return t('sharing.noExpiry')
    try {
      return new Intl.DateTimeFormat(i18n.resolvedLanguage ?? 'fr', { dateStyle: 'medium' }).format(
        new Date(value),
      )
    } catch {
      return value
    }
  }

  const canCreate = isEmailVerified && ownProfile !== undefined

  return (
    <Card>
      <CardHeader className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1.5">
          <CardTitle>{t('sharing.title')}</CardTitle>
          <CardDescription>{t('sharing.description')}</CardDescription>
        </div>
        {canCreate ? (
          <Button onClick={() => setCreateOpen(true)} className="shrink-0">
            <Share2 aria-hidden />
            {t('sharing.createButton')}
          </Button>
        ) : null}
      </CardHeader>
      <CardContent className="space-y-4">
        {isEmailVerified ? null : (
          <div
            role="note"
            className="flex items-start gap-3 rounded-lg border border-border bg-muted/50 px-3 py-2.5 text-sm"
          >
            <Info aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
            <div>
              <p className="font-medium">{t('sharing.unverifiedTitle')}</p>
              <p className="text-muted-foreground">{t('sharing.unverifiedMessage')}</p>
            </div>
          </div>
        )}

        {isError ? (
          <ErrorState onRetry={() => void refetch()} />
        ) : isPending || athletesQuery.isPending ? (
          <div className="space-y-3" aria-busy data-testid="grants-loading">
            {[0, 1, 2].map((row) => (
              <div key={row} className="flex items-center gap-4">
                <Skeleton className="h-5 w-1/3" />
                <Skeleton className="hidden h-5 flex-1 sm:block" />
                <Skeleton className="h-5 w-1/6" />
              </div>
            ))}
          </div>
        ) : grants.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-10 text-center">
            <Share2 aria-hidden className="size-8 text-muted-foreground/60" />
            <p className="text-sm font-medium">{t('sharing.emptyTitle')}</p>
            <p className="max-w-sm text-sm text-muted-foreground">{t('sharing.emptyMessage')}</p>
          </div>
        ) : (
          <>
            {isDesktop ? (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-border text-left text-muted-foreground">
                      <th scope="col" className="py-2 pr-4 font-medium">
                        {t('sharing.columns.grantee')}
                      </th>
                      <th scope="col" className="py-2 pr-4 font-medium">
                        {t('sharing.columns.scopes')}
                      </th>
                      <th scope="col" className="py-2 pr-4 font-medium">
                        {t('sharing.columns.status')}
                      </th>
                      <th scope="col" className="py-2 pr-4 font-medium">
                        {t('sharing.columns.expiresAt')}
                      </th>
                      <th scope="col" className="py-2 text-right font-medium">
                        <span className="sr-only">{t('sharing.revokeButton')}</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {grants.map((grant) => (
                      <tr key={grant.id} className="border-b border-border/60 last:border-0">
                        <td className="py-3 pr-4">
                          <div className="flex items-center gap-2">
                            <GrantRecipientName grant={grant} />
                            <GrantTypeBadge granteeType={grant.grantee_type} />
                          </div>
                        </td>
                        <td className="py-3 pr-4">
                          <GrantScopeChips scopes={grant.scopes} />
                        </td>
                        <td className="py-3 pr-4">
                          <GrantStatusBadge status={grant.status} />
                        </td>
                        <td className="py-3 pr-4 text-muted-foreground">
                          {formatExpiry(grant.expires_at)}
                        </td>
                        <td className="py-3 text-right">
                          {isRevocable(grant) ? (
                            <Button
                              variant="ghost"
                              size="sm"
                              className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                              onClick={() => openConfirmation(grant)}
                            >
                              {t('sharing.revokeButton')}
                            </Button>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <ul className="divide-y divide-border/60 overflow-hidden rounded-xl border border-border/60">
                {grants.map((grant) => (
                  <GrantRow
                    key={grant.id}
                    grant={grant}
                    canRevoke={isRevocable(grant)}
                    expiresAtLabel={formatExpiry(grant.expires_at)}
                    onRevoke={openConfirmation}
                  />
                ))}
              </ul>
            )}

            <div className="flex items-center justify-between">
              <Button
                variant="ghost"
                size="sm"
                disabled={!data?.previous}
                onClick={() => setPage((current) => current - 1)}
              >
                {t('dataTable.previous')}
              </Button>
              <span className="sr-only">{t('dataTable.pagination')}</span>
              <Button
                variant="ghost"
                size="sm"
                disabled={!data?.next}
                onClick={() => setPage((current) => current + 1)}
              >
                {t('dataTable.next')}
              </Button>
            </div>
          </>
        )}
      </CardContent>

      {/* Confirmation de révocation (effet immédiate, définitive). */}
      <Dialog open={target !== null} onOpenChange={(open) => !open && setTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('sharing.revokeConfirmTitle')}</DialogTitle>
            <DialogDescription>{t('sharing.revokeConfirmMessage')}</DialogDescription>
          </DialogHeader>
          {revokeError ? (
            <p role="alert" className="text-sm text-destructive">
              {revokeError}
            </p>
          ) : null}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setTarget(null)} disabled={revoking}>
              {t('common.close')}
            </Button>
            <Button
              variant="destructive"
              onClick={() => void onConfirmRevoke()}
              disabled={revoking}
            >
              {revoking ? t('sharing.revoking') : t('sharing.revokeConfirmAction')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Création d'un partage (nécessite un propre profil sportif). */}
      {ownProfile ? (
        <GrantCreateDialog
          open={createOpen}
          onOpenChange={setCreateOpen}
          athleteId={ownProfile.id}
        />
      ) : null}
    </Card>
  )
}

/** Révocable tant que le partage n'est pas terminé (pending/active). */
function isRevocable(grant: Grant): boolean {
  return grant.status === 'pending' || grant.status === 'active'
}
