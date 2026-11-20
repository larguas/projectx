import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Inbox } from 'lucide-react'
import type { TFunction } from 'i18next'
import { toast } from 'sonner'
import { useTranslation } from 'react-i18next'

import { ApiError } from '@/api/client'
import { queryKeys } from '@/api/queryKeys'
import { ErrorState } from '@/components/ErrorState'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'

import { useAuth } from '@/features/authentication/useAuth'

import { GrantScopeChips } from './GrantRow'
import { acceptGrant, denyGrant, listGrants, type Grant } from './grantsApi'

/**
 * Section « Invitations reçues » (F07) : partages `pending` adressés à mon
 * profil coach. L'identité du sportif qui invite est imbriquée dans le grant
 * (`athlete_display_name`) : tant que l'invitation est pending,
 * `GET /athletes/{id}/` renvoie 404 par conception, c'est ce champ qui dit QUI.
 */
export function InvitationsPanel() {
  const { t, i18n } = useTranslation()
  const queryClient = useQueryClient()
  const { user } = useAuth()

  // Un seul envoi à la fois (acceptation ou refus), pour une invitation donnée.
  const [busy, setBusy] = useState<{ id: string; action: 'accept' | 'deny' } | null>(null)
  const [failure, setFailure] = useState<{ id: string; message: string } | null>(null)

  const { data, isPending, isError, refetch } = useQuery({
    queryKey: queryKeys.grants.list(1),
    queryFn: () => listGrants(1),
  })

  // Invitations reçues : partages `pending` adressés à mon profil coach. La
  // liste du backend inclut aussi mes propres partages (granted_by = moi) —
  // ils appartiennent à « Mes autorisations ».
  const invitations = (data?.results ?? []).filter(
    (grant) =>
      grant.status === 'pending' &&
      grant.grantee_type === 'coach' &&
      grant.granted_by_id !== user?.id,
  )

  /** `expires_at` est inclusif côté backend (`<= now`) : on suit la même règle. */
  const isExpired = (grant: Grant) =>
    grant.expires_at !== null && new Date(grant.expires_at).getTime() <= Date.now()

  const onAccept = async (grant: Grant) => {
    if (busy !== null) return // Un seul envoi à la fois.
    setBusy({ id: grant.id, action: 'accept' })
    setFailure(null)
    try {
      await acceptGrant(grant.id)
      toast(t('invitations.accepted'))
      // L'athlète devient visible dans « Mes sportifs » et le sélecteur actif.
      void queryClient.invalidateQueries({ queryKey: queryKeys.grants.all })
      void queryClient.invalidateQueries({ queryKey: queryKeys.athletes.all })
    } catch (error) {
      setFailure({ id: grant.id, message: mapError(error, t) })
    } finally {
      setBusy(null)
    }
  }

  const onDeny = async (grant: Grant) => {
    if (busy !== null) return // Un seul envoi à la fois.
    setBusy({ id: grant.id, action: 'deny' })
    setFailure(null)
    try {
      await denyGrant(grant.id)
      toast(t('invitations.denied'))
      void queryClient.invalidateQueries({ queryKey: queryKeys.grants.all })
      void queryClient.invalidateQueries({ queryKey: queryKeys.athletes.all })
    } catch (error) {
      setFailure({ id: grant.id, message: mapError(error, t) })
    } finally {
      setBusy(null)
    }
  }

  /** Nom du sportif qui invite ; repli neutre s'il n'est pas renseigné. */
  const invitationTitle = (grant: Grant) =>
    grant.athlete_display_name
      ? t('invitations.from', { name: grant.athlete_display_name })
      : t('invitations.fromUnknown')

  /** Date d'expiration (ou « sans limite ») ; le backend renvoie un date-time. */
  const formatDate = (value: string | null) => {
    if (!value) return t('invitations.noExpiry')
    try {
      return new Intl.DateTimeFormat(i18n.resolvedLanguage ?? 'fr', { dateStyle: 'medium' }).format(
        new Date(value),
      )
    } catch {
      return value
    }
  }

  return (
    <Card>
      <CardHeader className="space-y-1.5">
        <CardTitle>{t('invitations.title')}</CardTitle>
        <CardDescription>{t('invitations.description')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {isError ? (
          <ErrorState onRetry={() => void refetch()} />
        ) : isPending ? (
          <div className="space-y-3" aria-busy data-testid="invitations-loading">
            {[0, 1].map((row) => (
              <div key={row} className="flex items-center gap-4">
                <Skeleton className="h-5 flex-1" />
                <Skeleton className="h-5 w-24" />
              </div>
            ))}
          </div>
        ) : invitations.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-10 text-center">
            <Inbox aria-hidden className="size-8 text-muted-foreground/60" />
            <p className="text-sm font-medium">{t('invitations.emptyTitle')}</p>
            <p className="max-w-sm text-sm text-muted-foreground">
              {t('invitations.emptyMessage')}
            </p>
          </div>
        ) : (
          <ul className="space-y-3">
            {invitations.map((grant) => {
              const expired = isExpired(grant)
              return (
                <li key={grant.id} className="rounded-xl border border-border/60 p-4">
                  <p className="text-sm font-medium">{invitationTitle(grant)}</p>
                  <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
                    <GrantScopeChips scopes={grant.scopes} />
                    <span className="text-sm text-muted-foreground">
                      {t('invitations.columns.expiresAt')} : {formatDate(grant.expires_at)}
                    </span>
                  </div>
                  <div className="mt-3 flex items-center justify-end gap-3">
                    {expired ? (
                      <p className="text-sm text-muted-foreground">
                        {t('invitations.expiredNote')}
                      </p>
                    ) : (
                      <>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => void onDeny(grant)}
                          disabled={busy !== null}
                        >
                          {busy?.id === grant.id && busy.action === 'deny'
                            ? t('invitations.denying')
                            : t('invitations.denyButton')}
                        </Button>
                        <Button
                          size="sm"
                          onClick={() => void onAccept(grant)}
                          disabled={busy !== null}
                        >
                          {busy?.id === grant.id && busy.action === 'accept'
                            ? t('invitations.accepting')
                            : t('invitations.acceptButton')}
                        </Button>
                      </>
                    )}
                  </div>
                  {failure?.id === grant.id ? (
                    <p role="alert" className="mt-2 text-sm text-destructive">
                      {failure.message}
                    </p>
                  ) : null}
                </li>
              )
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}

/** Messages stables par code d'erreur ; jamais le message brut du serveur. */
function mapError(error: unknown, t: TFunction): string {
  if (error instanceof ApiError && error.status === 0) return t('auth.errors.network')
  switch (error instanceof ApiError ? error.code : null) {
    case 'grant_expired':
      return t('invitations.errors.grantExpired')
    case 'conflict':
      return t('invitations.errors.conflict')
    case 'not_found':
      return t('invitations.errors.notFound')
    case 'forbidden':
      return t('invitations.errors.forbidden')
    default:
      return t('auth.errors.server')
  }
}
