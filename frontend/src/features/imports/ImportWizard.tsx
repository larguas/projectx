import * as React from 'react'
import { useQuery } from '@tanstack/react-query'
import { Check, Copy, FileUp } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { queryKeys } from '@/api/queryKeys'
import { ErrorState } from '@/components/ErrorState'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'

import { getImportFormat } from './importApi'
import { formatBytes, parseHeader, readFilePreview, type ParsedHeader } from './csvPreview'
import { MappingStep, type ImportFormValues } from './MappingStep'
import { TrackingPanel } from './TrackingPanel'

/** Nombre de lignes affichées dans l'aperçu local. */
const PREVIEW_LINES = 5

type Step = 1 | 2 | 3

/** Fichier validé + aperçu local (premières lignes) + en-tête analysé. */
interface FileState {
  file: File
  previewLines: string[]
  header: ParsedHeader
}

/**
 * Assistant d'import CSV (F17) : 3 étapes — fichier, correspondance, envoi &
 * suivi. Les étapes sont des sections `aria-labelledby` navigables au clavier
 * (pas de piège à focus) ; la progression est linéaire avec « Retour ».
 */
export function ImportWizard() {
  const { t } = useTranslation()

  const [step, setStep] = React.useState<Step>(1)
  const [fileState, setFileState] = React.useState<FileState | null>(null)
  const [fileError, setFileError] = React.useState<string | null>(null)
  /** Charge validée à l'étape 2 ; alimente l'envoi de l'étape 3. */
  const [payload, setPayload] = React.useState<{ file: File; values: ImportFormValues } | null>(
    null,
  )

  // Spécification du format (source unique des règles : extension, taille max…).
  const formatQuery = useQuery({
    queryKey: queryKeys.imports.format(),
    queryFn: getImportFormat,
  })
  const format = formatQuery.data

  /** Valide le fichier (extension/taille depuis le format) et lit l'aperçu local. */
  async function handleFileSelected(candidate: File): Promise<void> {
    if (!format) return
    setFileError(null)
    if (!candidate.name.toLowerCase().endsWith(format.file_extension.toLowerCase())) {
      setFileError(t('imports.file.extensionError', { ext: format.file_extension }))
      return
    }
    if (candidate.size > format.max_file_bytes) {
      setFileError(t('imports.file.tooLarge', { max: formatBytes(format.max_file_bytes) }))
      return
    }
    try {
      const previewText = await readFilePreview(candidate)
      const header = parseHeader(previewText, format)
      if (!header) {
        setFileError(t('imports.mapping.noTimestamp'))
        return
      }
      const lines = previewText
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
        .slice(0, PREVIEW_LINES)
      setFileState({ file: candidate, previewLines: lines, header })
    } catch {
      setFileError(t('imports.errors.server'))
    }
  }

  function resetWizard(): void {
    setStep(1)
    setFileState(null)
    setFileError(null)
    setPayload(null)
  }

  const stepLabels = [
    t('imports.steps.file'),
    t('imports.steps.mapping'),
    t('imports.steps.submit'),
  ]

  if (formatQuery.isError) {
    return (
      <ErrorState
        title={t('imports.file.formatErrorTitle')}
        onRetry={() => void formatQuery.refetch()}
      />
    )
  }

  return (
    <div className="space-y-6">
      {/* Indicateur d'étape. */}
      <ol
        aria-label={t('imports.stepIndicator', { current: step, total: 3 })}
        className="flex flex-wrap gap-x-4 gap-y-1 text-sm"
      >
        {stepLabels.map((label, index) => (
          <li
            key={label}
            aria-current={index + 1 === step ? 'step' : undefined}
            className={index + 1 === step ? 'font-medium text-foreground' : 'text-muted-foreground'}
          >
            {index + 1}. {label}
          </li>
        ))}
      </ol>

      {/* Étape 1 — Fichier. */}
      {step === 1 ? (
        <section aria-labelledby="import-step-file">
          <h2 id="import-step-file" className="text-lg font-semibold tracking-tight">
            {t('imports.steps.file')}
          </h2>
          {!format ? (
            <div className="mt-4 space-y-3">
              <Skeleton className="h-40 w-full rounded-lg" />
              <Skeleton className="h-9 w-32" />
            </div>
          ) : (
            <FileStep
              format={format}
              fileState={fileState}
              error={fileError}
              onSelect={(file) => void handleFileSelected(file)}
              onNext={() => setStep(2)}
            />
          )}
        </section>
      ) : null}

      {/* Étape 2 — Correspondance (clé = fichier courant : changer de fichier remet la forme à zéro). */}
      {step === 2 && format && fileState ? (
        <section aria-labelledby="import-step-mapping">
          <h2 id="import-step-mapping" className="mb-4 text-lg font-semibold tracking-tight">
            {t('imports.steps.mapping')}
          </h2>
          <MappingStep
            key={`${fileState.file.name}-${fileState.file.size}`}
            format={format}
            header={fileState.header}
            onBack={() => setStep(1)}
            onNext={(values) => {
              setPayload({ file: fileState.file, values })
              setStep(3)
            }}
          />
        </section>
      ) : null}

      {/* Étape 3 — Envoi & suivi. */}
      {step === 3 && payload ? (
        <section aria-labelledby="import-step-submit">
          <h2 id="import-step-submit" className="mb-4 text-lg font-semibold tracking-tight">
            {t('imports.steps.submit')}
          </h2>
          <TrackingPanel
            file={payload.file}
            values={payload.values}
            onBack={() => setStep(2)}
            onReset={resetWizard}
          />
        </section>
      ) : null}
    </div>
  )
}

interface FileStepProps {
  format: NonNullable<Awaited<ReturnType<typeof getImportFormat>>>
  fileState: FileState | null
  error: string | null
  onSelect: (file: File) => void
  onNext: () => void
}

/** Étape 1 « Fichier » : glisser-déposer + sélecteur, aperçu local, format attendu. */
function FileStep({ format, fileState, error, onSelect, onNext }: FileStepProps) {
  const { t } = useTranslation()
  const inputRef = React.useRef<HTMLInputElement>(null)
  const [formatOpen, setFormatOpen] = React.useState(false)
  const [copied, setCopied] = React.useState(false)

  async function copyExample(): Promise<void> {
    try {
      await navigator.clipboard.writeText(format.example)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // Presse-papiers indisponible : l'exemple reste sélectionnable à la main.
    }
  }

  return (
    <div className="mt-4 space-y-4">
      {/* Zone de dépôt ; le bouton « Choisir » est la voie clavier équivalente. */}
      <div
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault()
          const dropped = event.dataTransfer.files?.[0]
          if (dropped) onSelect(dropped)
        }}
        className="flex flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed border-border bg-card/50 px-6 py-10 text-center"
      >
        <span className="flex size-12 items-center justify-center rounded-full bg-accent">
          <FileUp aria-hidden="true" className="size-6 text-muted-foreground" />
        </span>
        <p className="text-sm font-medium">{t('imports.file.dropTitle')}</p>
        <p className="text-xs text-muted-foreground">{t('imports.file.or')}</p>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() => inputRef.current?.click()}
        >
          {t('imports.file.browse')}
        </Button>
        <input
          ref={inputRef}
          type="file"
          accept={format.file_extension}
          aria-label={t('imports.file.inputLabel')}
          className="sr-only"
          onChange={(event) => {
            const selected = event.target.files?.[0]
            if (selected) onSelect(selected)
            event.target.value = ''
          }}
        />
      </div>

      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}

      {/* Fichier sélectionné : récapitulatif + aperçu local. */}
      {fileState ? (
        <Card>
          <CardContent className="space-y-3 pt-6">
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <p className="font-medium">
                {t('imports.file.selectedName', { name: fileState.file.name })}
              </p>
              <p className="text-muted-foreground">
                {t('imports.file.sizeLabel')} : {formatBytes(fileState.file.size)}
              </p>
            </div>
            <div className="space-y-1">
              <h3 className="text-xs font-medium text-muted-foreground">
                {t('imports.file.previewTitle')}
              </h3>
              {fileState.previewLines.length > 0 ? (
                <pre className="overflow-x-auto rounded-lg bg-muted/50 p-3 font-mono text-xs leading-relaxed">
                  {fileState.previewLines.join('\n')}
                </pre>
              ) : (
                <p className="text-sm text-muted-foreground">{t('imports.file.previewEmpty')}</p>
              )}
            </div>
          </CardContent>
        </Card>
      ) : null}

      {/* Format attendu : règles + exemple copiable. */}
      <div>
        <Button type="button" variant="ghost" size="sm" onClick={() => setFormatOpen(true)}>
          {t('imports.file.formatLink')}
        </Button>
        <Dialog open={formatOpen} onOpenChange={setFormatOpen}>
          <DialogContent className="max-w-lg">
            <DialogHeader>
              <DialogTitle>
                {t('imports.file.formatTitle', { version: format.version })}
              </DialogTitle>
              <DialogDescription>
                {format.encoding} — {format.separators.join(' / ')}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4">
              <div className="space-y-1.5">
                <h3 className="text-sm font-medium">{t('imports.file.rulesLabel')}</h3>
                <ul className="list-disc space-y-1 pl-4 text-sm text-muted-foreground">
                  {format.rules.map((rule) => (
                    <li key={rule}>{rule}</li>
                  ))}
                </ul>
              </div>
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-medium">{t('imports.file.exampleLabel')}</h3>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => void copyExample()}
                  >
                    {copied ? (
                      <>
                        <Check aria-hidden="true" />
                        {t('imports.file.copied')}
                      </>
                    ) : (
                      <>
                        <Copy aria-hidden="true" />
                        {t('imports.file.copy')}
                      </>
                    )}
                  </Button>
                </div>
                <pre className="overflow-x-auto rounded-lg bg-muted/50 p-3 font-mono text-xs leading-relaxed">
                  {format.example}
                </pre>
              </div>
            </div>
          </DialogContent>
        </Dialog>
      </div>

      <div className="flex justify-end">
        <Button type="button" onClick={onNext} disabled={!fileState}>
          {t('imports.next')}
        </Button>
      </div>
    </div>
  )
}
