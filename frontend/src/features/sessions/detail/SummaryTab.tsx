import { AlertTriangle, ArrowUpRight } from 'lucide-react'
import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import type { ReactNode } from 'react'

import { useMediaQuery } from '@/hooks/useMediaQuery'
import { athleteDisplayName } from '@/features/athletes/athleteDisplay'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'

import { formatDateTime } from '../format'
import type { SessionDetailData } from '../sessionApi'

/**
 * Onglet « Résumé » (F10) : métadonnées, avertissements, placement utilisé
 * (lien vers F09), appareils et rôles, canaux. Les valeurs proviennent du
 * backend — rien n'est recalculé ici.
 */
export function SummaryTab({ session }: { session: SessionDetailData }) {
  const { t, i18n } = useTranslation()
  const locale = i18n.resolvedLanguage ?? 'fr'

  return (
    <div className="space-y-4">
      {session.warnings.length > 0 ? (
        <Card className="border-warning/40 bg-warning/5">
          <CardContent className="space-y-2 pt-6">
            <p className="flex items-center gap-2 text-sm font-medium text-warning">
              <AlertTriangle className="size-4" aria-hidden />
              {t('sessions.summary.warningsTitle')}
            </p>
            <ul className="list-disc space-y-1 pl-6 text-sm text-muted-foreground">
              {session.warnings.map((warning) => (
                <li key={warning}>
                  {t(`sessions.summary.warnings.${warning}`, { defaultValue: warning })}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('sessions.summary.metadataTitle')}</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-3">
            <MetaItem label={t('sessions.summary.type')}>
              {t(`sessions.types.${session.session_type}`)}
            </MetaItem>
            <MetaItem label={t('sessions.summary.athlete')}>
              {athleteDisplayName(session.athlete)}
            </MetaItem>
            <MetaItem label={t('sessions.summary.source')}>
              {t(`sessions.summary.sources.${session.source}`)}
            </MetaItem>
            <MetaItem label={t('sessions.summary.protocolVersion')}>
              {t('sessions.version', { version: session.protocol_version })}
            </MetaItem>
            <MetaItem label={t('sessions.summary.startedAt')}>
              {session.started_at ? formatDateTime(session.started_at, locale) : '—'}
            </MetaItem>
            <MetaItem label={t('sessions.summary.endedAt')}>
              {session.ended_at ? formatDateTime(session.ended_at, locale) : '—'}
            </MetaItem>
            <MetaItem label={t('sessions.summary.createdAt')}>
              {formatDateTime(session.created_at, locale)}
            </MetaItem>
            {session.calibration_type ? (
              <MetaItem label={t('sessions.summary.calibrationTitle')}>
                {t(
                  session.calibration_type === 'mvc'
                    ? 'sessions.summary.calibrationMvc'
                    : 'sessions.summary.calibrationRest',
                )}
              </MetaItem>
            ) : null}
          </dl>
          <div className="mt-4 border-t border-border/60 pt-4">
            <p className="text-sm font-medium">{t('sessions.summary.notesTitle')}</p>
            <p className="mt-1 whitespace-pre-wrap text-sm text-muted-foreground">
              {session.notes ? session.notes : t('sessions.summary.noNotes')}
            </p>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('sessions.summary.setupTitle')}</CardTitle>
        </CardHeader>
        <CardContent>
          {session.setup_declared && session.setup ? (
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <span className="font-medium">
                {session.setup.name} · {t('sessions.version', { version: session.setup.version })}
              </span>
              <Link
                to={`/app/setups?setup=${session.setup.id}`}
                // `text-link` (et non `text-primary`) : AA en texte sur fonds sombres.
                className="inline-flex items-center gap-1 text-link underline-offset-4 hover:underline focus-visible:outline-2"
              >
                {t('sessions.summary.viewSetup')}
                <ArrowUpRight className="size-3.5" aria-hidden />
              </Link>
            </div>
          ) : (
            <div className="space-y-2">
              <Badge variant="warning">
                <AlertTriangle className="size-3" aria-hidden />
                {t('sessions.setupNotDeclared')}
              </Badge>
              <p className="text-sm text-muted-foreground">
                {t('sessions.summary.notDeclaredMessage')}
              </p>
            </div>
          )}
        </CardContent>
      </Card>

      <DeviceList session={session} />
      <ChannelTable session={session} />
    </div>
  )
}

function MetaItem({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="space-y-0.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="font-medium">{children}</dd>
    </div>
  )
}

/** Appareils de la séance : nom, modèle, rôle et décalage d'horloge (feature 07). */
function DeviceList({ session }: { session: SessionDetailData }) {
  const { t } = useTranslation()

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{t('sessions.summary.devicesTitle')}</CardTitle>
      </CardHeader>
      <CardContent>
        {session.devices.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('sessions.summary.noDevices')}</p>
        ) : (
          <ul className="space-y-3">
            {session.devices.map((sessionDevice) => (
              <li
                key={sessionDevice.id}
                className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm"
              >
                <span className="font-medium">{sessionDevice.device.name}</span>
                {sessionDevice.device.device_model?.name ? (
                  <span className="text-muted-foreground">
                    {sessionDevice.device.device_model.name}
                  </span>
                ) : null}
                <Badge variant={sessionDevice.role === 'primary' ? 'secondary' : 'outline'}>
                  {t(
                    sessionDevice.role === 'primary'
                      ? 'sessions.summary.rolePrimary'
                      : 'sessions.summary.roleSecondary',
                  )}
                </Badge>
                {sessionDevice.clock_offset_ms !== null ? (
                  <span className="text-xs text-muted-foreground">
                    {t('sessions.summary.clockOffset', { ms: sessionDevice.clock_offset_ms })}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}

/**
 * Canaux déclarés : muscle, côté, type de donnée, unités (valeurs backend).
 * Mobile : cartes empilées — le tableau 5 colonnes est illisible à 390 px.
 */
function ChannelTable({ session }: { session: SessionDetailData }) {
  const { t } = useTranslation()
  const isDesktop = useMediaQuery('(min-width: 640px)')

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{t('sessions.summary.channelsTitle')}</CardTitle>
      </CardHeader>
      <CardContent>
        {session.channels.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('sessions.summary.noChannels')}</p>
        ) : isDesktop ? (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm" data-testid="session-channels-table">
              <thead>
                <tr className="border-b border-border text-left text-muted-foreground">
                  <th scope="col" className="py-2 pr-4 font-medium">
                    {t('sessions.summary.channelDevice')}
                  </th>
                  <th scope="col" className="py-2 pr-4 font-medium">
                    {t('sessions.summary.muscle')}
                  </th>
                  <th scope="col" className="py-2 pr-4 font-medium">
                    {t('sessions.summary.side')}
                  </th>
                  <th scope="col" className="py-2 pr-4 font-medium">
                    {t('sessions.summary.dataType')}
                  </th>
                  <th scope="col" className="py-2 font-medium">
                    {t('sessions.summary.units')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {session.channels.map((channel) => (
                  <tr key={channel.id} className="border-b border-border/60 last:border-0">
                    <td className="py-2.5 pr-4">
                      {channel.device.name} —{' '}
                      {t('sessions.summary.channelNumber', { id: channel.channel_id })}
                    </td>
                    <td className="py-2.5 pr-4">{channel.muscle.name}</td>
                    <td className="py-2.5 pr-4">
                      {t(`setups.sides.${channel.side}`, { defaultValue: channel.side })}
                    </td>
                    <td className="py-2.5 pr-4">
                      {t(`sessions.summary.dataTypes.${channel.data_type}`, {
                        defaultValue: channel.data_type,
                      })}
                    </td>
                    <td className="py-2.5">{channel.units || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <ul className="space-y-3">
            {session.channels.map((channel) => (
              <li key={channel.id} className="rounded-lg border border-border/60 p-3">
                <p className="text-sm font-medium">
                  {channel.device.name} —{' '}
                  {t('sessions.summary.channelNumber', { id: channel.channel_id })}
                </p>
                <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
                  <dt className="text-muted-foreground">{t('sessions.summary.muscle')}</dt>
                  <dd>{channel.muscle.name}</dd>
                  <dt className="text-muted-foreground">{t('sessions.summary.side')}</dt>
                  <dd>{t(`setups.sides.${channel.side}`, { defaultValue: channel.side })}</dd>
                  <dt className="text-muted-foreground">{t('sessions.summary.dataType')}</dt>
                  <dd>
                    {t(`sessions.summary.dataTypes.${channel.data_type}`, {
                      defaultValue: channel.data_type,
                    })}
                  </dd>
                  <dt className="text-muted-foreground">{t('sessions.summary.units')}</dt>
                  <dd>{channel.units || '—'}</dd>
                </dl>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}
