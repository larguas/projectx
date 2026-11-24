import { useQuery } from '@tanstack/react-query'
import { ArrowLeft } from 'lucide-react'
import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import type { ReactNode } from 'react'

import { ApiError } from '@/api/client'
import { queryKeys } from '@/api/queryKeys'
import { AuthDownload } from '@/components/AuthDownload'
import { EmptyState } from '@/components/EmptyState'
import { ErrorState } from '@/components/ErrorState'
import { PageLoading } from '@/components/PageLoading'

import { formatDateTime } from '@/features/sessions/format'
import { getSession } from '@/features/sessions/sessionApi'

import { ReportStatusBadge } from './ReportStatusBadge'
import { useReport } from './useReport'

/**
 * Détail d'un rapport de séance (F17) : métadonnées complètes, statut suivi en
 * direct (le polling s'arrête de lui-même une fois le traitement fini) et
 * téléchargement authentifié. 404/403 → même état lisible, sans distinction —
 * le backend ne différencie pas « inconnu » et « invisible ».
 */
export function ReportDetailPanel({ reportId }: { reportId: string | null }) {
  const { t, i18n } = useTranslation()
  const locale = i18n.resolvedLanguage ?? 'fr'
  const report = useReport(reportId)
  // La séance n'est pas embarquée dans le schéma du rapport : on la charge pour
  // afficher son début à côté du lien (même clé de cache que la page séance).
  const sessionId = report.data?.session_id ?? null
  const session = useQuery({
    queryKey: queryKeys.sessions.detail(sessionId ?? ''),
    queryFn: () => getSession(sessionId as string),
    enabled: sessionId !== null,
  })

  if (report.error !== null) {
    const inaccessible =
      report.error instanceof ApiError &&
      (report.error.status === 404 || report.error.status === 403)
    return (
      <div className="space-y-6">
        <BackLink />
        {inaccessible ? (
          <EmptyState
            title={t('reports.detail.notFoundTitle')}
            message={t('reports.detail.notFoundMessage')}
            actionLabel={t('reports.detail.back')}
            onAction={() => {
              window.history.back()
            }}
          />
        ) : (
          <ErrorState onRetry={() => report.refetch()} />
        )}
      </div>
    )
  }

  const data = report.data
  if (!data) return <PageLoading />

  return (
    <div className="space-y-6">
      <BackLink />

      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
          {t('reports.detail.title')}
        </h1>
        <ReportStatusBadge status={data.status} />
      </div>

      {data.status === 'failed' && data.error ? (
        <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 p-4">
          <p className="text-sm font-medium text-destructive">{t('reports.detail.errorTitle')}</p>
          <p className="mt-1 text-sm text-muted-foreground">{data.error}</p>
        </div>
      ) : null}

      <dl className="grid grid-cols-1 gap-x-8 gap-y-4 sm:grid-cols-2">
        <MetaItem label={t('reports.detail.session')}>
          <Link
            to={`/app/sessions/${data.session_id}`}
            className="font-medium underline-offset-4 hover:underline focus-visible:outline-2"
          >
            {session.data?.started_at
              ? formatDateTime(session.data.started_at, locale)
              : t('reports.list.columns.session')}
          </Link>
        </MetaItem>
        <MetaItem label={t('reports.detail.format')}>{t(`reports.format.${data.format}`)}</MetaItem>
        <MetaItem label={t('reports.detail.createdAt')}>
          {formatDateTime(data.created_at, locale)}
        </MetaItem>
        {data.started_at ? (
          <MetaItem label={t('reports.detail.startedAt')}>
            {formatDateTime(data.started_at, locale)}
          </MetaItem>
        ) : null}
        {data.finished_at ? (
          <MetaItem label={t('reports.detail.finishedAt')}>
            {formatDateTime(data.finished_at, locale)}
          </MetaItem>
        ) : null}
      </dl>

      {data.status === 'completed' ? (
        <AuthDownload
          url={`/api/v1/reports/${data.id}/download/`}
          labelKey="reports.detail.download"
        />
      ) : null}
    </div>
  )
}

/** Paire libellé/valeur des métadonnées (libellé discret, valeur pleine). */
function MetaItem({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="space-y-1">
      <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</dt>
      <dd className="text-sm">{children}</dd>
    </div>
  )
}

function BackLink() {
  const { t } = useTranslation()
  return (
    <Link
      to="/app/reports"
      className="inline-flex items-center gap-1.5 text-sm text-muted-foreground underline-offset-4 hover:underline hover:text-foreground focus-visible:outline-2"
    >
      <ArrowLeft className="size-4" aria-hidden />
      {t('reports.detail.back')}
    </Link>
  )
}
