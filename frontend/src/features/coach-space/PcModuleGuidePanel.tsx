import { useQuery } from '@tanstack/react-query'
import { MonitorSmartphone, Smartphone } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { queryKeys } from '@/api/queryKeys'
import { ErrorState } from '@/components/ErrorState'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { listClients, type DeviceAuthorization } from '@/features/account-settings/accountApi'
import { useAuthorizedAthletes } from '@/features/athletes/useAuthorizedAthletes'
import { useActiveAthleteId, useAthleteSummary } from '@/features/dashboard/hooks'
import type { SessionListRow } from '@/features/sessions/sessionApi'

/** Clés des étapes du guide (libellés i18n, dans l'ordre). */
const STEP_KEYS = ['step1', 'step2', 'step3', 'step4', 'step5', 'step6'] as const

/** Variantes de badge par statut de séance (les statuts en cours sont neutres). */
const SESSION_STATUS_VARIANTS: Record<
  SessionListRow['status'],
  'success' | 'warning' | 'secondary' | 'destructive'
> = {
  completed: 'success',
  recording: 'warning',
  created: 'secondary',
  cancelled: 'destructive',
  failed: 'destructive',
}

/** Badge du type de client (module PC ou mobile), avec icône — même convention que F06. */
function ClientTypeBadge({ clientType }: { clientType: DeviceAuthorization['client_type'] }) {
  const { t } = useTranslation()
  return (
    <Badge variant="secondary" className="gap-1.5 font-normal">
      {clientType === 'pc_agent' ? (
        <MonitorSmartphone aria-hidden className="size-3.5" />
      ) : (
        <Smartphone aria-hidden className="size-3.5" />
      )}
      {t(
        clientType === 'pc_agent' ? 'settings.clients.typePcAgent' : 'settings.clients.typeMobile',
      )}
    </Badge>
  )
}

/** Ligne compacte d'une application connectée : nom, version, dernier contact, type. */
function ClientRow({ client }: { client: DeviceAuthorization }) {
  const { t, i18n } = useTranslation()
  const locale = i18n.resolvedLanguage ?? 'fr'
  const lastPolled = client.last_polled_at
    ? new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(
        new Date(client.last_polled_at),
      )
    : t('coachSpace.module.neverPolled')

  return (
    <li className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border px-3 py-2">
      <div className="min-w-0 space-y-1">
        <p className="truncate text-sm font-medium">{client.client_name}</p>
        <p className="text-xs text-muted-foreground">
          <span className="tabular-nums">v{client.client_version}</span> ·{' '}
          {t('coachSpace.module.clientLastPolled')} : {lastPolled}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {/* Seul « en attente » est signalé (les autres statuts sont normaux). */}
        {client.status === 'pending' ? (
          <Badge variant="warning">{t('settings.clients.statusPending')}</Badge>
        ) : null}
        <ClientTypeBadge clientType={client.client_type} />
      </div>
    </li>
  )
}

/** Carte « Applications connectées » : liste, état vide et état erreur (réessayer). */
function ClientsCard() {
  const { t } = useTranslation()
  const clientsQuery = useQuery({
    queryKey: queryKeys.clients.list(1),
    queryFn: () => listClients(1),
  })
  const clients = clientsQuery.data?.results ?? []

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('coachSpace.module.clientsTitle')}</CardTitle>
      </CardHeader>
      <CardContent>
        {clientsQuery.isError ? (
          <ErrorState onRetry={() => void clientsQuery.refetch()} />
        ) : clientsQuery.isPending ? (
          <div className="flex flex-col gap-2" aria-hidden>
            <Skeleton className="h-14 w-full rounded-lg" />
          </div>
        ) : clients.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('coachSpace.module.clientsEmpty')}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {clients.map((client) => (
              <ClientRow key={client.id} client={client} />
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}

/** Carte « Dernière séance reçue » : bloc `sessions` de la synthèse F13. */
function LastSessionCard() {
  const { t, i18n } = useTranslation()
  const athletesQuery = useAuthorizedAthletes()
  const athleteId = useActiveAthleteId()
  // Synthèse par défaut (month/rms) : le bloc `sessions` est indépendant de la
  // période et de l'indicateur — cache F13 partagé avec le tableau de bord.
  const summaryQuery = useAthleteSummary(athleteId)

  // Même règle d'attente que l'onboarding F13 : sans profil visible, la synthèse
  // reste désactivée et ne doit pas bloquer la carte indéfiniment.
  const isLoading = athletesQuery.isPending || (athleteId !== null && summaryQuery.isPending)
  const session = summaryQuery.data?.sessions.last_session ?? null

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('coachSpace.module.lastSessionTitle')}</CardTitle>
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <div className="flex flex-col gap-2" aria-hidden>
            <Skeleton className="h-14 w-full rounded-lg" />
          </div>
        ) : session === null ? (
          <p className="text-sm text-muted-foreground">{t('coachSpace.module.lastSessionNone')}</p>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border px-3 py-2">
            <div className="min-w-0 space-y-1">
              {session.exercise?.name ? (
                <p className="truncate text-sm font-medium">{session.exercise.name}</p>
              ) : null}
              <p className="text-xs tabular-nums text-muted-foreground">
                {new Intl.DateTimeFormat(i18n.resolvedLanguage ?? 'fr', {
                  dateStyle: 'medium',
                }).format(new Date(session.started_at ?? session.created_at))}
              </p>
            </div>
            <Badge variant={SESSION_STATUS_VARIANTS[session.status]} className="shrink-0">
              {t(`sessionStatus.${session.status}`)}
            </Badge>
          </div>
        )}
      </CardContent>
    </Card>
  )
}

/**
 * Guide du module PC (F16) : pas à pas, téléchargement (paquet P14 en attente)
 * et état des applications connectées + dernière séance reçue. Deux colonnes
 * sur desktop (guide à gauche, état à droite), empilé sur mobile.
 */
export function PcModuleGuidePanel() {
  const { t } = useTranslation()

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1.5">
        <h2 className="text-base font-semibold">{t('coachSpace.module.title')}</h2>
        <p className="max-w-prose text-sm text-muted-foreground">
          {t('coachSpace.module.description')}
        </p>
      </header>

      {/* `minmax(0,1fr)` : évite le débordement des cartes (même règle que F07). */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        {/* Guide : pas à pas + téléchargement. */}
        <div className="flex flex-col gap-6">
          <Card>
            <CardHeader>
              <CardTitle>{t('coachSpace.module.stepsTitle')}</CardTitle>
            </CardHeader>
            <CardContent>
              <ol className="flex flex-col gap-3">
                {STEP_KEYS.map((key, index) => (
                  <li key={key} className="flex items-start gap-3">
                    <span
                      aria-hidden
                      className="grid size-6 shrink-0 place-items-center rounded-full bg-primary text-xs font-medium text-primary-foreground"
                    >
                      {index + 1}
                    </span>
                    <span className="pt-0.5 text-sm">{t(`coachSpace.module.${key}`)}</span>
                  </li>
                ))}
              </ol>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>{t('coachSpace.module.downloadTitle')}</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              {/* Le paquet d'installation n'existe pas encore (P14) : bouton inactif. */}
              <Button disabled>{t('coachSpace.module.downloadCta')}</Button>
              <p className="text-xs text-muted-foreground">{t('coachSpace.module.downloadNote')}</p>
            </CardContent>
          </Card>
        </div>

        {/* État : applications connectées + dernière séance reçue. */}
        <div className="flex flex-col gap-6">
          <ClientsCard />
          <LastSessionCard />
        </div>
      </div>
    </div>
  )
}
