import { FileJson, FileSpreadsheet, FileText, Loader2 } from 'lucide-react'
import type { TFunction } from 'i18next'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { ApiError } from '@/api/client'
import { queryKeys } from '@/api/queryKeys'
import { AuthDownload } from '@/components/AuthDownload'
import { Button } from '@/components/ui/button'

import { createSessionReport, type ReportFormat } from './reportApi'
import { ReportStatusBadge } from './ReportStatusBadge'
import { useReport } from './useReport'

/** Formats générables, dans l'ordre d'affichage (icônes fines lucide). */
const FORMATS: ReadonlyArray<{ format: ReportFormat; icon: typeof FileJson }> = [
  { format: 'json', icon: FileJson },
  { format: 'csv', icon: FileSpreadsheet },
  { format: 'pdf', icon: FileText },
]

/** Message lisible pour un échec de génération (400 `no_analysis` → message dédié). */
export function reportGenerationErrorMessage(error: unknown, t: TFunction): string {
  if (error instanceof ApiError && error.status === 400 && error.code === 'no_analysis') {
    return t('reports.actions.noAnalysis')
  }
  if (error instanceof ApiError && error.status === 403) {
    return t('reports.actions.forbidden')
  }
  return t('reports.actions.error')
}

/**
 * Rapports & exports d'une séance (F17), réutilisés dans le détail de séance et
 * l'espace coach : génération JSON/CSV/PDF (mutation + message d'erreur lisible,
 * dont « séance sans analyse » pour `no_analysis`), suivi du dernier rapport
 * demandé (statut + téléchargement authentifié une fois terminé) et exports CSV
 * indicateurs/signaux. Le suivi s'arrête naturellement au démontage.
 */
export function SessionReportActions({ sessionId }: { sessionId: string }) {
  const { t } = useTranslation()
  const queryClient = useQueryClient()

  /** Dernier rapport demandé : son détail est sondé tant qu'il est en cours. */
  const [trackedId, setTrackedId] = useState<string | null>(null)
  const report = useReport(trackedId)

  const generate = useMutation({
    mutationFn: (format: ReportFormat) => createSessionReport(sessionId, format),
    onSuccess: (accepted) => {
      setTrackedId(accepted.id)
      // Un rapport vient d'être créé : la liste de l'athlète devient obsolète.
      void queryClient.invalidateQueries({ queryKey: queryKeys.reports.all })
    },
  })

  // À la fin du traitement, la liste (statut + téléchargement) est rafraîchie.
  useEffect(() => {
    if (report.data?.status === 'completed') {
      void queryClient.invalidateQueries({ queryKey: queryKeys.reports.all })
    }
  }, [report.data?.status, queryClient])

  const inFlightFormat = generate.isPending ? (generate.variables ?? null) : null

  return (
    <div className="space-y-5">
      {/* Génération : un rapport à la fois ; l'erreur s'affiche sous les boutons. */}
      <div>
        <h3 className="text-sm font-semibold">{t('reports.actions.generate')}</h3>
        <div
          role="group"
          aria-label={t('reports.actions.generate')}
          className="mt-2 flex flex-wrap gap-2"
        >
          {FORMATS.map(({ format, icon: Icon }) => (
            <Button
              key={format}
              type="button"
              variant="secondary"
              size="sm"
              disabled={generate.isPending}
              onClick={() => generate.mutate(format)}
            >
              {inFlightFormat === format ? (
                <Loader2 aria-hidden className="size-4 animate-spin" />
              ) : (
                <Icon aria-hidden className="size-4" />
              )}
              {inFlightFormat === format
                ? t('reports.actions.generating')
                : t(`reports.format.${format}`)}
            </Button>
          ))}
        </div>
        {generate.isError ? (
          <p role="alert" className="mt-2 text-sm text-destructive">
            {reportGenerationErrorMessage(generate.error, t)}
          </p>
        ) : null}
      </div>

      {/* Suivi du dernier rapport demandé (le polling s'arrête de lui-même). */}
      {trackedId !== null ? (
        <div
          data-testid="report-tracking"
          className="space-y-3 rounded-lg border border-border bg-card p-4"
        >
          <p className="text-sm font-medium">{t('reports.actions.trackingTitle')}</p>
          {report.error !== null ? (
            <p role="alert" className="text-sm text-destructive">
              {t('reports.actions.error')}
            </p>
          ) : report.isProcessing ? (
            <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 aria-hidden className="size-4 animate-spin" />
              {report.data ? t(`reports.status.${report.data.status}`) : t('common.loading')}
            </p>
          ) : report.data ? (
            <div className="space-y-3">
              <ReportStatusBadge status={report.data.status} />
              {report.data.status === 'failed' && report.data.error ? (
                <p role="alert" className="text-sm text-destructive">
                  {report.data.error}
                </p>
              ) : null}
              {report.data.status === 'completed' ? (
                <AuthDownload
                  url={`/api/v1/reports/${trackedId}/download/`}
                  labelKey="reports.actions.download"
                />
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Exports CSV de la séance (téléchargements authentifiés par blob). */}
      <div className="space-y-2">
        <h3 className="text-sm font-semibold">{t('reports.actions.exportsTitle')}</h3>
        <div className="flex flex-wrap gap-2">
          <AuthDownload
            url={`/api/v1/sessions/${sessionId}/exports/metrics.csv/`}
            labelKey="reports.actions.exportMetrics"
          />
          <AuthDownload
            url={`/api/v1/sessions/${sessionId}/exports/signals.csv/`}
            labelKey="reports.actions.exportSignals"
          />
        </div>
        <p className="text-xs text-muted-foreground">{t('reports.actions.exportsNote')}</p>
      </div>
    </div>
  )
}
