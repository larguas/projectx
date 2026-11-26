import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router'
import { toast } from 'sonner'
import { useTranslation } from 'react-i18next'
import { Info, Users } from 'lucide-react'
import type { LegacyColumnDef } from '@tanstack/react-table/legacy'

import { ApiError } from '@/api/client'
import { queryKeys } from '@/api/queryKeys'
import { DataTable } from '@/components/ui/data-table'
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
import { ErrorState } from '@/components/ErrorState'
import { useAuth } from '@/features/authentication/useAuth'

import { listGrants, revokeGrant, type Grant } from '@/features/sharing/grantsApi'
import { GrantRecipientName, GrantScopeChips, GrantStatusBadge } from '@/features/sharing/GrantRow'

/**
 * « Qui peut voir mes données » (F20) : synthèse des partages encore en cours
 * (pending / active) accordés par le compte courant — même primitives que
 * « Mes autorisations » (F07), avec révocation immédiate confirmée. La création
 * d'un partage reste dans la section « Sportifs › Partages ».
 */
export function SharingSummaryPanel() {
  const { t, i18n } = useTranslation()
  const queryClient = useQueryClient()
  const { user, isEmailVerified } = useAuth()

  const [target, setTarget] = useState<Grant | null>(null)
  const [revoking, setRevoking] = useState(false)
  const [revokeError, setRevokeError] = useState<string | null>(null)

  const { data, isPending, isError, refetch } = useQuery({
    queryKey: queryKeys.grants.list(1),
    queryFn: () => listGrants(1),
  })

  // Seules les autorisations que J'AI accordées et qui restent en cours.
  const grants = useMemo(
    () =>
      (data?.results ?? []).filter(
        (grant) =>
          grant.granted_by_id === user?.id &&
          (grant.status === 'pending' || grant.status === 'active'),
      ),
    [data, user?.id],
  )

  const locale = i18n.resolvedLanguage ?? 'fr'
  const formatExpiry = (value: string | null) => {
    if (!value) return t('privacy.sharing.noExpiry')
    try {
      return new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(new Date(value))
    } catch {
      return value
    }
  }

  const columns = useMemo<LegacyColumnDef<Grant, unknown>[]>(
    () => [
      {
        id: 'grantee',
        header: t('privacy.sharing.columns.grantee'),
        cell: ({ row }) => <GrantRecipientName grant={row.original} />,
      },
      {
        id: 'scopes',
        header: t('privacy.sharing.columns.scopes'),
        cell: ({ row }) => <GrantScopeChips scopes={row.original.scopes} />,
      },
      {
        id: 'status',
        header: t('privacy.sharing.columns.status'),
        cell: ({ row }) => <GrantStatusBadge status={row.original.status} />,
      },
      {
        id: 'expiresAt',
        header: t('privacy.sharing.columns.expiresAt'),
        cell: ({ row }) => (
          <span className="text-muted-foreground">{formatExpiry(row.original.expires_at)}</span>
        ),
      },
      {
        id: 'actions',
        header: () => <span className="sr-only">{t('privacy.sharing.revokeButton')}</span>,
        cell: ({ row }) => (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="text-destructive hover:bg-destructive/10 hover:text-destructive"
            onClick={() => openConfirmation(row.original)}
          >
            {t('privacy.sharing.revokeButton')}
          </Button>
        ),
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps -- le formatage ne dépend pas d'état
    [t, locale],
  )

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
      toast(t('privacy.sharing.revoked'))
      setTarget(null)
      void queryClient.invalidateQueries({ queryKey: queryKeys.grants.all })
    } catch (error) {
      setRevokeError(
        error instanceof ApiError && error.status === 0
          ? t('auth.errors.network')
          : t('privacy.sharing.revokeError'),
      )
    } finally {
      setRevoking(false)
    }
  }

  return (
    <Card>
      <CardHeader className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1.5">
          <CardTitle>{t('privacy.sharing.title')}</CardTitle>
          <CardDescription>{t('privacy.sharing.description')}</CardDescription>
        </div>
        <Button asChild variant="secondary" className="shrink-0">
          <Link to="/app/athletes/sharing">{t('privacy.sharing.emptyAction')}</Link>
        </Button>
      </CardHeader>
      <CardContent className="space-y-4">
        {isEmailVerified ? null : (
          <div
            role="note"
            className="flex items-start gap-3 rounded-lg border border-border bg-muted/50 px-3 py-2.5 text-sm"
          >
            <Info aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
            <div>
              <p className="font-medium">{t('privacy.sharing.unverifiedTitle')}</p>
              <p className="text-muted-foreground">{t('privacy.sharing.unverifiedMessage')}</p>
            </div>
          </div>
        )}

        {isError ? (
          <ErrorState
            title={t('privacy.states.errorTitle')}
            message={t('privacy.states.errorMessage')}
            onRetry={() => void refetch()}
          />
        ) : isPending ? (
          <div aria-busy data-testid="sharing-loading" className="space-y-3">
            {[0, 1, 2].map((row) => (
              <Skeleton key={row} className="h-8 w-full" />
            ))}
          </div>
        ) : grants.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-10 text-center">
            <Users aria-hidden className="size-8 text-muted-foreground/60" />
            <p className="text-sm font-medium">{t('privacy.sharing.emptyTitle')}</p>
            <p className="max-w-sm text-sm text-muted-foreground">
              {t('privacy.sharing.emptyMessage')}
            </p>
            <Button asChild variant="secondary" size="sm" className="mt-2">
              <Link to="/app/athletes/sharing">{t('privacy.sharing.emptyAction')}</Link>
            </Button>
          </div>
        ) : (
          <DataTable columns={columns} data={grants} getRowId={(grant) => grant.id} />
        )}
      </CardContent>

      <Dialog open={target !== null} onOpenChange={(open) => !open && setTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('privacy.sharing.revokeConfirmTitle')}</DialogTitle>
            <DialogDescription>{t('privacy.sharing.revokeConfirmMessage')}</DialogDescription>
          </DialogHeader>
          {revokeError ? (
            <p role="alert" className="text-sm text-destructive">
              {revokeError}
            </p>
          ) : null}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setTarget(null)} disabled={revoking}>
              {t('privacy.delete.cancel')}
            </Button>
            <Button
              variant="destructive"
              onClick={() => void onConfirmRevoke()}
              disabled={revoking}
            >
              {revoking ? t('privacy.sharing.revoking') : t('privacy.sharing.revokeConfirmAction')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  )
}
