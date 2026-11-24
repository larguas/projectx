import * as React from 'react'
import { Download, Loader2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { api, ApiError, toApiError } from '@/api/client'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

/**
 * Bouton de téléchargement authentifié (F17) : le fichier est récupéré via le
 * client généré (`parseAs: 'blob'`), le jeton étant ajouté par le middleware —
 * jamais de lien direct vers l'API. Le nom de fichier provient de l'en-tête
 * `Content-Disposition`, avec repli sur la prop `filename`.
 */
interface AuthDownloadProps {
  /** Route API du téléchargement (ex. `/api/v1/imports/{id}/errors/`). */
  url: string
  /** Nom de fichier de repli si `Content-Disposition` est absent. */
  filename?: string
  /** Clé i18n du libellé (prioritaire sur `label`). */
  labelKey?: string
  /** Libellé littéral (si pas de `labelKey`). */
  label?: string
  className?: string
}

type AuthDownloadState =
  { status: 'idle' } | { status: 'loading' } | { status: 'error'; message: string }

/**
 * Nom de fichier depuis `Content-Disposition` : gère les formes
 * `filename*=UTF-8''nom.csv` et `filename="nom.csv"` ; repli sinon.
 */
function filenameFromResponse(disposition: string | null, fallback: string): string {
  if (disposition) {
    const utf8 = /filename\*\s*=\s*(?:UTF-8'')?([^;]+)/i.exec(disposition)
    if (utf8?.[1]) return decodeURIComponent(utf8[1].trim().replace(/^"|"$/g, ''))
    const plain = /filename\s*=\s*"?([^";]+)"?/i.exec(disposition)
    if (plain?.[1]) return plain[1].trim()
  }
  return fallback
}

/** Nom de fichier par défaut : dernier segment de la route, sinon libellé générique. */
function defaultFilename(url: string): string {
  const segment = url.split('/').filter(Boolean).pop() ?? ''
  return segment || 'telechargement'
}

/** Déclenche le téléchargement navigateur d'un blob (même schéma qu'`exportPng`). */
function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  URL.revokeObjectURL(url)
}

export function AuthDownload({ url, filename, labelKey, label, className }: AuthDownloadProps) {
  const { t } = useTranslation()
  const [state, setState] = React.useState<AuthDownloadState>({ status: 'idle' })

  const buttonLabel = labelKey ? t(labelKey) : (label ?? t('authDownload.defaultLabel'))

  async function handleDownload(): Promise<void> {
    setState({ status: 'loading' })
    try {
      // Route dynamique fournie par le backend (ex. `error_report_url`) : elle
      // n'appartient pas aux chemins littéraux du schéma généré, on rétrécit
      // donc la méthode GET à ce qu'on utilise — un GET blob dont le jeton est
      // ajouté par le middleware. Pas d'`any` : résultat typé explicitement.
      const getBlob = api.GET as unknown as (
        route: string,
        init?: { parseAs: 'blob' },
      ) => Promise<{ response: Response; data?: Blob; error?: unknown }>
      const result = await getBlob(url, { parseAs: 'blob' })
      if (!result.response.ok || result.data === undefined) {
        throw toApiError(result.response.status, result.error)
      }
      const disposition = result.response.headers.get('Content-Disposition')
      downloadBlob(result.data, filenameFromResponse(disposition, filename ?? defaultFilename(url)))
      setState({ status: 'idle' })
    } catch (error) {
      // Tout échec HTTP est déjà converti en `ApiError` avec un statut réel ;
      // toute autre exception (rejet de `fetch`) est une erreur réseau.
      const isNetwork = !(error instanceof ApiError) || error.status === 0
      setState({
        status: 'error',
        message: isNetwork ? t('authDownload.networkError') : t('authDownload.error'),
      })
    }
  }

  if (state.status === 'error') {
    return (
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <p role="alert" className="text-sm text-destructive">
          {state.message}
        </p>
        <Button type="button" variant="secondary" size="sm" onClick={() => void handleDownload()}>
          {t('common.retry')}
        </Button>
      </div>
    )
  }

  const loading = state.status === 'loading'

  return (
    <Button
      type="button"
      variant="secondary"
      className={cn(className)}
      disabled={loading}
      onClick={() => void handleDownload()}
    >
      {loading ? (
        <Loader2 aria-hidden="true" className="animate-spin" />
      ) : (
        <Download aria-hidden="true" />
      )}
      {buttonLabel}
    </Button>
  )
}
