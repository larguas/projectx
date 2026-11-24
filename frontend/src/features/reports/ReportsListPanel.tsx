import { useQuery } from '@tanstack/react-query'
import { FileText } from 'lucide-react'
import { Link, useSearchParams } from 'react-router'
import { useTranslation } from 'react-i18next'

import { queryKeys } from '@/api/queryKeys'
import { AuthDownload } from '@/components/AuthDownload'
import { EmptyState } from '@/components/EmptyState'
import { ErrorState } from '@/components/ErrorState'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

import { formatDateTime } from '@/features/sessions/format'
import { useMediaQuery } from '@/hooks/useMediaQuery'

import { listReports, type ReportListItem } from './reportApi'
import { ReportStatusBadge } from './ReportStatusBadge'

type TFunction = ReturnType<typeof useTranslation>['t']

/**
 * Liste paginée des rapports d'un sportif (F17) : date (lien vers le détail),
 * séance + début, format et état. Le tri `created_at` décroissant est assuré par
 * le backend ; la page est synchronisée avec l'URL (convention F10). Un rapport
 * terminé se télécharge directement depuis sa ligne (`AuthDownload`).
 */
export function ReportsListPanel({ athleteId }: { athleteId: string }) {
  const { t, i18n } = useTranslation()
  const locale = i18n.resolvedLanguage ?? 'fr'
  const isDesktop = useMediaQuery('(min-width: 640px)')

  const [searchParams, setSearchParams] = useSearchParams()
  const page = Math.max(1, Number(searchParams.get('page') ?? '1') || 1)
  const setPage = (value: number) => {
    const params = new URLSearchParams(searchParams)
    if (value <= 1) params.delete('page')
    else params.set('page', String(value))
    setSearchParams(params)
  }

  const query = useQuery({
    queryKey: queryKeys.reports.list(athleteId, page),
    queryFn: () => listReports(athleteId, page),
  })

  const { data, isPending, isError, refetch } = query
  const reports = data?.results ?? []

  return (
    <Card>
      <CardContent className="space-y-4 pt-6">
        {isError ? (
          <ErrorState onRetry={() => void refetch()} />
        ) : isPending ? (
          <div className="space-y-3" aria-busy data-testid="reports-loading">
            {[0, 1, 2].map((row) => (
              <div key={row} className="flex items-center gap-4">
                <Skeleton className="h-5 w-1/4" />
                <Skeleton className="h-5 w-1/4" />
                <Skeleton className="hidden h-5 w-1/6 sm:block" />
                <Skeleton className="ml-auto h-5 w-1/5" />
              </div>
            ))}
          </div>
        ) : reports.length === 0 ? (
          <EmptyState
            icon={FileText}
            title={t('reports.list.emptyTitle')}
            message={t('reports.list.emptyMessage')}
          />
        ) : (
          <>
            {isDesktop ? (
              <ReportTable reports={reports} t={t} locale={locale} />
            ) : (
              <ul className="divide-y divide-border/60 overflow-hidden rounded-xl border border-border/60">
                {reports.map((report) => (
                  <MobileReportCard key={report.id} report={report} t={t} locale={locale} />
                ))}
              </ul>
            )}

            <div className="flex items-center justify-between">
              <Button
                variant="ghost"
                size="sm"
                disabled={!data?.previous}
                onClick={() => setPage(page - 1)}
              >
                {t('dataTable.previous')}
              </Button>
              <span className="text-sm text-muted-foreground" aria-live="polite">
                {t('sessions.pageInfo', { page })}
              </span>
              <Button
                variant="ghost"
                size="sm"
                disabled={!data?.next}
                onClick={() => setPage(page + 1)}
              >
                {t('dataTable.next')}
              </Button>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  )
}

/** Ligne de liste : le statut est optionnel dans le schéma (tiret sinon). */
function ReportRow({
  report,
  t,
  locale,
  formatHidden = false,
}: {
  report: ReportListItem
  t: TFunction
  locale: string
  /** Masque la colonne format sous `md` (tableau desktop). */
  formatHidden?: boolean
}) {
  return (
    <>
      <td className="py-3 pr-4">
        <Link
          to={`/app/reports/${report.id}`}
          className="font-medium underline-offset-4 hover:underline focus-visible:outline-2"
        >
          {formatDateTime(report.created_at, locale)}
        </Link>
      </td>
      <td className="py-3 pr-4 text-muted-foreground">
        <Link
          to={`/app/sessions/${report.session_id}`}
          className="underline-offset-4 hover:underline focus-visible:outline-2"
        >
          {t('reports.list.columns.session')}
        </Link>
        {report.session_started_at ? (
          <span className="block text-xs">{formatDateTime(report.session_started_at, locale)}</span>
        ) : null}
      </td>
      <td className={cn('py-3 pr-4 text-muted-foreground', formatHidden && 'hidden md:table-cell')}>
        {t(`reports.format.${report.format}`)}
      </td>
      <td className="py-3 pr-4">
        <ReportStatusBadge status={report.status} />
      </td>
      <td className="py-3">
        {report.status === 'completed' ? (
          <AuthDownload
            url={`/api/v1/reports/${report.id}/download/`}
            labelKey="reports.list.download"
            className="h-8"
          />
        ) : null}
      </td>
    </>
  )
}

/** Tableau desktop (convention F10) ; le téléchargement n'existe que si terminé. */
function ReportTable({
  reports,
  t,
  locale,
}: {
  reports: ReportListItem[]
  t: TFunction
  locale: string
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-sm" data-testid="reports-table">
        <thead>
          <tr className="border-b border-border text-left text-muted-foreground">
            <th scope="col" className="py-2 pr-4 font-medium">
              {t('reports.list.columns.date')}
            </th>
            <th scope="col" className="py-2 pr-4 font-medium">
              {t('reports.list.columns.session')}
            </th>
            <th scope="col" className="hidden py-2 pr-4 font-medium md:table-cell">
              {t('reports.list.columns.format')}
            </th>
            <th scope="col" className="py-2 pr-4 font-medium">
              {t('reports.list.columns.status')}
            </th>
            <th scope="col" className="py-2 text-right font-medium">
              {t('reports.list.download')}
            </th>
          </tr>
        </thead>
        <tbody>
          {reports.map((report) => (
            <tr key={report.id} className="border-b border-border/60 last:border-0">
              <ReportRow report={report} t={t} locale={locale} />
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** Carte mobile : même informations, empilées. */
function MobileReportCard({
  report,
  t,
  locale,
}: {
  report: ReportListItem
  t: TFunction
  locale: string
}) {
  return (
    <li className="space-y-2 p-4">
      <div className="flex items-center justify-between gap-3">
        <Link
          to={`/app/reports/${report.id}`}
          className="text-sm font-medium underline-offset-4 hover:underline focus-visible:outline-2"
        >
          {formatDateTime(report.created_at, locale)}
        </Link>
        <ReportStatusBadge status={report.status} />
      </div>
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
        <Link
          to={`/app/sessions/${report.session_id}`}
          className="underline-offset-4 hover:underline focus-visible:outline-2"
        >
          {t('reports.list.columns.session')}
        </Link>
        {report.session_started_at ? (
          <span>{formatDateTime(report.session_started_at, locale)}</span>
        ) : null}
        <span aria-hidden>·</span>
        <span>{t(`reports.format.${report.format}`)}</span>
      </p>
      {report.status === 'completed' ? (
        <AuthDownload
          url={`/api/v1/reports/${report.id}/download/`}
          labelKey="reports.list.download"
          className="h-8"
        />
      ) : null}
    </li>
  )
}
