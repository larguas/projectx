import * as React from 'react'
import { AlertTriangle, CheckCircle2, Loader2, XCircle } from 'lucide-react'
import type { TFunction } from 'i18next'
import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'

import { ApiError } from '@/api/client'
import { AuthDownload } from '@/components/AuthDownload'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'

import { createImport, type ImportDataType, type ImportJobData } from './importApi'
import { formatBytes } from './csvPreview'
import type { ImportFormValues } from './MappingStep'
import { useImportJob } from './useImportJob'

/** Compteur de stats du pipeline : lu défensif (clé `{[key: string]: unknown}`). */
function statNumber(stats: ImportJobData['stats'] | undefined, key: string): number | null {
  const value = stats?.[key]
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

/** Message lisible pour une erreur d'envoi (codes stables du backend). */
function importErrorMessage(error: unknown, t: TFunction): string {
  if (error instanceof ApiError) {
    switch (error.code) {
      case 'mapping_mismatch':
        return t('imports.errors.mappingMismatch')
      case 'unknown_channel':
        return t('imports.errors.unknownChannel')
      case 'unsupported_data_type':
        return t('imports.errors.unsupportedDataType')
      case 'validation_error':
      case 'validation':
        return t('imports.errors.validation')
      case 'forbidden':
        return t('imports.errors.forbidden')
    }
    if (error.status === 0) return t('imports.errors.network')
  }
  return t('imports.errors.server')
}

interface TrackingPanelProps {
  file: File
  values: ImportFormValues
  onBack: () => void
  /** Réinitialise tout l'assistant (« Nouvel import »). */
  onReset: () => void
}

/**
 * Étape 3 « Envoi & suivi » (F17) : envoi multipart, puis suivi du job via
 * `useImportJob` (sondage actif tant que le traitement est en cours).
 */
export function TrackingPanel({ file, values, onBack, onReset }: TrackingPanelProps) {
  const { t } = useTranslation()

  const [submitting, setSubmitting] = React.useState(false)
  const [submitError, setSubmitError] = React.useState<string | null>(null)
  /** Identifiant du job créé (202) ; `null` tant que l'envoi n'a pas abouti. */
  const [jobId, setJobId] = React.useState<string | null>(null)

  const { data: job, isProcessing, error: jobError } = useImportJob(jobId)

  async function handleSubmit(): Promise<void> {
    if (submitting) return // Protection contre le double envoi.
    setSubmitting(true)
    setSubmitError(null)
    try {
      const accepted = await createImport({
        file,
        athleteId: values.athlete,
        deviceId: values.device || null,
        setupId: values.setup || null,
        sampleRate: values.sampleRate,
        // Le schéma de l'étape 2 garantit une valeur de `format.data_types` (enum protocole).
        dataType: values.dataType as ImportDataType,
        units: values.units,
        channelMapping: values.channels.map((row) => ({
          column: row.name,
          channelId: row.channelId,
        })),
      })
      setJobId(accepted.id)
    } catch (error) {
      setSubmitError(importErrorMessage(error, t))
    } finally {
      setSubmitting(false)
    }
  }

  // ---- Avant l'envoi : récapitulatif + bouton d'envoi. ----
  if (jobId === null) {
    return (
      <div className="space-y-4">
        <Card>
          <CardContent className="space-y-1 pt-6 text-sm">
            <p>{t('imports.file.selectedName', { name: file.name })}</p>
            <p className="text-muted-foreground">
              {t('imports.file.sizeLabel')} : {formatBytes(file.size)}
            </p>
          </CardContent>
        </Card>

        {submitError ? (
          <p
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
          >
            <AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            {submitError}
          </p>
        ) : null}

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-between">
          <Button type="button" variant="secondary" onClick={onBack} disabled={submitting}>
            {t('imports.back')}
          </Button>
          <Button type="button" onClick={() => void handleSubmit()} disabled={submitting}>
            {submitting ? (
              <>
                <Loader2 aria-hidden="true" className="animate-spin" />
                {t('imports.submit.sending')}
              </>
            ) : (
              t('imports.submit.send')
            )}
          </Button>
        </div>
      </div>
    )
  }

  // ---- Après l'envoi : suivi du job. ----
  const status = job?.status
  const totalLines = statNumber(job?.stats, 'total_lines')
  const validSamples = statNumber(job?.stats, 'valid_samples')
  const lineErrors = statNumber(job?.stats, 'line_errors')
  // Accès défensifs : le détail peut être absent (premier fetch) ou en erreur.
  const errorReportUrl = job?.error_report_url ?? null
  const sessionId = job?.session_id ?? null
  const jobMessage = job?.message ?? ''

  return (
    <div className="space-y-4">
      {jobError ? (
        <p
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          <AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {t('imports.errors.server')}
        </p>
      ) : null}

      <Card>
        <CardContent className="space-y-4 pt-6">
          {/* Statut lisible du job. */}
          <div className="flex flex-wrap items-center gap-2" aria-live="polite">
            {status === 'pending' ? (
              <Badge variant="secondary">{t('imports.submit.statusPending')}</Badge>
            ) : status === 'processing' ? (
              <Badge variant="primary" className="gap-1.5">
                <Loader2 aria-hidden="true" className="size-3.5 animate-spin" />
                {t('imports.submit.statusProcessing')}
              </Badge>
            ) : status === 'completed' ? (
              <Badge variant="success" className="gap-1.5">
                <CheckCircle2 aria-hidden="true" className="size-3.5" />
                {t('imports.submit.statusCompleted')}
              </Badge>
            ) : status === 'failed' ? (
              <Badge variant="destructive" className="gap-1.5">
                <XCircle aria-hidden="true" className="size-3.5" />
                {t('imports.submit.statusFailed')}
              </Badge>
            ) : null}
          </div>

          {/* Compteurs du pipeline (défensifs : absents avant traitement). */}
          {isProcessing || job === undefined ? (
            <div className="grid gap-2 sm:grid-cols-3" aria-hidden="true">
              <Skeleton className="h-14" />
              <Skeleton className="h-14" />
              <Skeleton className="h-14" />
            </div>
          ) : (
            <dl className="grid gap-2 sm:grid-cols-3">
              <div className="rounded-lg border border-border/60 bg-muted/30 px-3 py-2">
                <dt className="text-xs text-muted-foreground">
                  {t('imports.submit.statsTotalLines')}
                </dt>
                <dd className="text-lg font-semibold tabular-nums">{totalLines ?? '—'}</dd>
              </div>
              <div className="rounded-lg border border-border/60 bg-muted/30 px-3 py-2">
                <dt className="text-xs text-muted-foreground">
                  {t('imports.submit.statsValidSamples')}
                </dt>
                <dd className="text-lg font-semibold tabular-nums">{validSamples ?? '—'}</dd>
              </div>
              <div className="rounded-lg border border-border/60 bg-muted/30 px-3 py-2">
                <dt className="text-xs text-muted-foreground">
                  {t('imports.submit.statsLineErrors')}
                </dt>
                <dd className="text-lg font-semibold tabular-nums">{lineErrors ?? '—'}</dd>
              </div>
            </dl>
          )}

          {/* Rapport d'erreurs par ligne, téléchargeable s'il existe. */}
          {lineErrors !== null && lineErrors > 0 && errorReportUrl ? (
            <AuthDownload
              url={errorReportUrl}
              filename="rapport-erreurs-import.csv"
              labelKey="imports.submit.errorReportLabel"
            />
          ) : null}

          {/* Échec du traitement : message lisible fourni par le job. */}
          {status === 'failed' ? (
            <div
              role="alert"
              className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2"
            >
              <p className="text-sm font-medium text-destructive">
                {t('imports.submit.failedTitle')}
              </p>
              {jobMessage ? <p className="mt-1 text-sm text-destructive">{jobMessage}</p> : null}
            </div>
          ) : null}

          {/* Lien vers la séance créée dès qu'elle existe. */}
          {sessionId ? (
            <Link
              to={`/app/sessions/${sessionId}`}
              className="text-sm font-medium text-primary underline underline-offset-4"
            >
              {t('imports.submit.sessionLink')}
            </Link>
          ) : null}
        </CardContent>
      </Card>

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button type="button" variant="secondary" onClick={onReset}>
          {t('imports.submit.startOver')}
        </Button>
      </div>
    </div>
  )
}
