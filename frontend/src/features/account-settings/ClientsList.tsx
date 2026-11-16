import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { MonitorSmartphone, Smartphone } from 'lucide-react'
import { toast } from 'sonner'
import { useTranslation } from 'react-i18next'

import { ApiError } from '@/api/client'
import { queryKeys } from '@/api/queryKeys'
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
import { Skeleton } from '@/components/ui/skeleton'
import { useMediaQuery } from '@/hooks/useMediaQuery'

import { listClients, revokeClient, type DeviceAuthorization } from './accountApi'

/** Libellé du type de client (les valeurs viennent du schéma généré). */
function typeLabel(t: (key: string) => string, clientType: DeviceAuthorization['client_type']) {
  return clientType === 'pc_agent'
    ? t('settings.clients.typePcAgent')
    : t('settings.clients.typeMobile')
}

/** Badge du type de client (module PC ou mobile), avec icône. */
function TypeBadge({ clientType }: { clientType: DeviceAuthorization['client_type'] }) {
  const { t } = useTranslation()
  return (
    <Badge variant="secondary">
      {clientType === 'pc_agent' ? (
        <MonitorSmartphone className="size-3.5" aria-hidden />
      ) : (
        <Smartphone className="size-3.5" aria-hidden />
      )}
      {typeLabel(t, clientType)}
    </Badge>
  )
}

/** Badge d'état : seul « en attente » est signalé (les autres statuts sont normaux). */
function StatusBadge({ status }: { status: DeviceAuthorization['status'] }) {
  const { t } = useTranslation()
  if (status !== 'pending') return null
  return <Badge variant="warning">{t('settings.clients.statusPending')}</Badge>
}

/**
 * Applications connectées (F06) : clients autorisés (module PC, mobile) avec
 * révocation confirmée. La liste est paginée côté backend ; les boutons de
 * page suivent `previous`/`next` de la réponse. Après révocation, le module
 * devra demander un nouveau code d'activation (le message l'explique).
 */
export function ClientsList() {
  const { t, i18n } = useTranslation()
  const queryClient = useQueryClient()
  // Le tableau ne tient pas sur un écran de 390 px : liste empilée sous le
  // breakpoint `sm` (640 px), tableau au-dessus.
  const isDesktop = useMediaQuery('(min-width: 640px)')

  const [page, setPage] = useState(1)
  const [target, setTarget] = useState<DeviceAuthorization | null>(null)
  const [revoking, setRevoking] = useState(false)
  const [revokeError, setRevokeError] = useState<string | null>(null)

  const { data, isPending, isError, refetch } = useQuery({
    queryKey: queryKeys.clients.list(page),
    queryFn: () => listClients(page),
  })

  const openConfirmation = (client: DeviceAuthorization) => {
    setTarget(client)
    setRevokeError(null)
  }

  const onConfirmRevoke = async () => {
    if (!target || revoking) return // Protection contre le double envoi.
    setRevoking(true)
    setRevokeError(null)
    try {
      await revokeClient(target.id)
      toast(t('settings.clients.revokedToast'))
      setTarget(null)
      void queryClient.invalidateQueries({ queryKey: queryKeys.clients.all })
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

  const formatActivity = (value: string | null) => {
    if (!value) return t('settings.clients.neverActive')
    try {
      return new Intl.DateTimeFormat(i18n.resolvedLanguage ?? 'fr', {
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(new Date(value))
    } catch {
      return value
    }
  }

  const clients = data?.results ?? []

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('settings.clients.title')}</CardTitle>
        <CardDescription>{t('settings.clients.description')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {isError ? (
          <div role="alert" className="flex flex-col items-center gap-3 py-10 text-center">
            <p className="text-sm font-medium">{t('errorState.defaultTitle')}</p>
            <p className="max-w-sm text-sm text-muted-foreground">
              {t('errorState.defaultMessage')}
            </p>
            <Button variant="secondary" size="sm" onClick={() => void refetch()}>
              {t('common.retry')}
            </Button>
          </div>
        ) : isPending ? (
          <div className="space-y-3" aria-busy data-testid="clients-loading">
            {[0, 1, 2].map((row) => (
              <div key={row} className="flex items-center gap-4">
                <Skeleton className="h-5 w-1/3" />
                <Skeleton className="h-5 w-1/5" />
                <Skeleton className="hidden h-5 w-1/6 sm:block" />
                <Skeleton className="ml-auto h-5 w-1/4" />
              </div>
            ))}
          </div>
        ) : clients.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-10 text-center">
            <MonitorSmartphone className="size-8 text-muted-foreground/60" aria-hidden />
            <p className="text-sm font-medium">{t('settings.clients.emptyTitle')}</p>
            <p className="max-w-sm text-sm text-muted-foreground">
              {t('settings.clients.emptyMessage')}
            </p>
          </div>
        ) : (
          <>
            {isDesktop ? (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-border text-left text-muted-foreground">
                      <th scope="col" className="py-2 pr-4 font-medium">
                        {t('settings.clients.appColumn')}
                      </th>
                      <th scope="col" className="py-2 pr-4 font-medium">
                        {t('settings.clients.typeColumn')}
                      </th>
                      <th scope="col" className="py-2 pr-4 font-medium">
                        {t('settings.clients.versionColumn')}
                      </th>
                      <th scope="col" className="py-2 pr-4 font-medium">
                        {t('settings.clients.lastActivityColumn')}
                      </th>
                      <th scope="col" className="py-2 text-right font-medium">
                        <span className="sr-only">{t('settings.clients.revoke')}</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {clients.map((client) => (
                      <tr key={client.id} className="border-b border-border/60 last:border-0">
                        <td className="py-3 pr-4">
                          <div className="flex items-center gap-2">
                            <span className="font-medium">{client.client_name}</span>
                            <StatusBadge status={client.status} />
                          </div>
                        </td>
                        <td className="py-3 pr-4">
                          <TypeBadge clientType={client.client_type} />
                        </td>
                        <td className="py-3 pr-4 text-muted-foreground">
                          {client.client_version || '—'}
                        </td>
                        <td className="py-3 pr-4 text-muted-foreground">
                          {formatActivity(client.last_polled_at)}
                        </td>
                        <td className="py-3 text-right">
                          <Button
                            variant="ghost"
                            size="sm"
                            className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                            onClick={() => openConfirmation(client)}
                          >
                            {t('settings.clients.revoke')}
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <ul className="divide-y divide-border/60 overflow-hidden rounded-xl border border-border/60">
                {clients.map((client) => (
                  <li key={client.id} className="space-y-3 p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 space-y-2">
                        <p className="truncate text-sm font-medium">{client.client_name}</p>
                        <div className="flex flex-wrap items-center gap-2">
                          <StatusBadge status={client.status} />
                          <TypeBadge clientType={client.client_type} />
                        </div>
                      </div>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="shrink-0 text-destructive hover:bg-destructive/10 hover:text-destructive"
                        onClick={() => openConfirmation(client)}
                      >
                        {t('settings.clients.revoke')}
                      </Button>
                    </div>
                    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
                      {client.client_version ? (
                        <>
                          <dt className="text-muted-foreground">
                            {t('settings.clients.versionColumn')}
                          </dt>
                          <dd>{client.client_version}</dd>
                        </>
                      ) : null}
                      <dt className="text-muted-foreground">
                        {t('settings.clients.lastActivityColumn')}
                      </dt>
                      <dd>{formatActivity(client.last_polled_at)}</dd>
                    </dl>
                  </li>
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
              <span className="text-sm text-muted-foreground" aria-live="polite">
                {t('settings.clients.pageInfo', { page })}
              </span>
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

      {/* Confirmation de révocation. */}
      <Dialog open={target !== null} onOpenChange={(open) => !open && setTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('settings.clients.revokeTitle')}</DialogTitle>
            <DialogDescription>
              {target ? t('settings.clients.revokeDescription', { name: target.client_name }) : ''}
            </DialogDescription>
          </DialogHeader>
          {revokeError ? (
            <p role="alert" className="text-sm text-destructive">
              {revokeError}
            </p>
          ) : null}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setTarget(null)} disabled={revoking}>
              {t('settings.clients.cancel')}
            </Button>
            <Button
              variant="destructive"
              onClick={() => void onConfirmRevoke()}
              disabled={revoking}
            >
              {revoking ? t('settings.clients.revoking') : t('settings.clients.confirmRevoke')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  )
}
