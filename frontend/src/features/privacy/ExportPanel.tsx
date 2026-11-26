import { useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Download, Loader2 } from 'lucide-react'

import { ApiError } from '@/api/client'
import { queryKeys } from '@/api/queryKeys'
import { AuthDownload } from '@/components/AuthDownload'
import { Badge, type BadgeProps } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import {
  createExportJob,
  exportDownloadUrl,
  getExportJob,
  type PrivacyExportData,
} from './privacyApi'

/** Intervalle de sondage tant que le job est en cours. */
const POLL_INTERVAL_MS = 3000

/** Statuts « en cours » : le polling continue (intervalle `0` sinon). */
const ACTIVE_STATUSES: ReadonlyArray<PrivacyExportData['status']> = ['pending', 'processing']

/** Variante sémantique par statut d'export (couleurs via tokens). */
function statusVariant(status: PrivacyExportData['status']): NonNullable<BadgeProps['variant']> {
  const variants: Record<PrivacyExportData['status'], NonNullable<BadgeProps['variant']>> = {
    pending: 'secondary',
    processing: 'warning',
    completed: 'success',
    failed: 'destructive',
  }
  return variants[status]
}

/**
 * « Exporter mes données » (F20) : demande un export (202), suit la génération
 * (sondage toutes les 3 s tant que le statut est pending/processing), puis
 * propose un téléchargement authentifié de l'archive complète. La trace
 * d'audit est optionnelle (case cochée par défaut).
 */
export function ExportPanel() {
  const { t } = useTranslation()
  const [includeAudit, setIncludeAudit] = useState(true)
  const [jobId, setJobId] = useState<string | null>(null)

  const createMutation = useMutation({
    mutationFn: () => createExportJob(includeAudit),
    onSuccess: (accepted) => {
      setJobId(accepted.id)
      toast(t('privacy.export.successToast'))
    },
    onError: (error) => {
      toast.error(
        error instanceof ApiError && error.status === 0
          ? t('auth.errors.network')
          : t('privacy.export.errorMessage'),
      )
    },
  })

  const jobQuery = useQuery({
    queryKey: queryKeys.privacy.export.detail(jobId ?? 'none'),
    queryFn: () => getExportJob(jobId as string),
    enabled: jobId !== null,
    refetchInterval: (current) => {
      const status = current.state.data?.status
      return status && ACTIVE_STATUSES.includes(status) ? POLL_INTERVAL_MS : 0
    },
    // On ne re-sonde rien après un échec permanent : un état failed est un état terminal.
    retry: false,
  })

  const job = jobQuery.data
  // Job suivi en cours : création en vol ou suivi sans statut terminal. Quand
  // aucun job n'est encore demandé, le bouton reste actif.
  const isProcessing =
    createMutation.isPending ||
    (jobId !== null &&
      (jobQuery.isPending || (job !== undefined && ACTIVE_STATUSES.includes(job.status))))

  function startExport() {
    setJobId(null)
    createMutation.mutate()
  }

  return (
    <Card>
      <CardHeader className="space-y-1.5">
        <CardTitle>{t('privacy.export.title')}</CardTitle>
        <CardDescription>{t('privacy.export.description')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {/* Demande d'export */}
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <label className="flex cursor-pointer items-center gap-2.5 text-sm">
            <Checkbox
              checked={includeAudit}
              onCheckedChange={(checked) => setIncludeAudit(checked === true)}
              id="privacy-export-include-audit"
            />
            <Label htmlFor="privacy-export-include-audit" className="font-normal">
              {t('privacy.export.includeAuditLabel')}
            </Label>
          </label>
          <Button onClick={startExport} disabled={isProcessing}>
            {createMutation.isPending ? (
              <Loader2 aria-hidden className="animate-spin" />
            ) : (
              <Download aria-hidden />
            )}
            {createMutation.isPending
              ? t('privacy.export.requesting')
              : t('privacy.export.requestButton')}
          </Button>
        </div>

        {/* Suivi du job */}
        {jobId !== null ? (
          <div className="space-y-3 rounded-lg border border-border bg-muted/40 p-4">
            <div className="flex items-center justify-between gap-3">
              <p className="text-sm font-medium">{t('privacy.export.trackingTitle')}</p>
              {job ? (
                <Badge variant={statusVariant(job.status)}>
                  {t(`privacy.export.status.${job.status}`)}
                </Badge>
              ) : (
                <Skeleton className="h-6 w-24" />
              )}
            </div>

            {createMutation.isError || jobQuery.isError ? (
              <p role="alert" className="text-sm text-destructive">
                {t('privacy.export.pollError')}
              </p>
            ) : isProcessing ? (
              <p aria-busy className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 aria-hidden className="size-4 animate-spin" />
                {job ? t(`privacy.export.status.${job.status}`) : t('privacy.export.requesting')}
              </p>
            ) : job?.status === 'completed' ? (
              <div className="flex flex-col gap-3">
                <AuthDownload
                  url={exportDownloadUrl(job.id)}
                  filename="export-donnees.zip"
                  labelKey="privacy.export.downloadLabel"
                />
                <p className="text-xs text-muted-foreground">{t('privacy.export.note')}</p>
              </div>
            ) : job?.status === 'failed' ? (
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-sm text-destructive">{t('privacy.export.errorMessage')}</p>
                <Button variant="secondary" size="sm" onClick={startExport}>
                  {t('privacy.export.retryButton')}
                </Button>
              </div>
            ) : null}
          </div>
        ) : null}

        {/* Note d'information */}
        <p className="text-xs leading-relaxed text-muted-foreground">
          {t('privacy.export.metadataNote')}
        </p>
      </CardContent>
    </Card>
  )
}
