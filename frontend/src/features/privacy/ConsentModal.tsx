import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { useTranslation } from 'react-i18next'
import { Loader2, ShieldCheck } from 'lucide-react'

import { ApiError } from '@/api/client'
import { queryKeys } from '@/api/queryKeys'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'

import { acceptConsent, getConsents, type PrivacyConsents } from './privacyApi'

/** Clés i18n des libellés de document (repli sur le titre backend si inconnu). */
const DOCUMENT_TITLE_KEY: Record<string, string> = {
  terms: 'privacy.consents.documentTitles.terms',
  privacy: 'privacy.consents.documentTitles.privacy',
}

/**
 * Session-scoped dismissal flag: the "Plus tard" dismissal is remembered by
 * `sessionStorage`, keyed by the missing-document signature so a NEW required
 * document (new version) still prompts the user. The dialog is dismissed —
 * once per missing-document set — per tab session (same tab, not across
 * sessions).
 */
const DISMISSED_KEY = 'emg.consent-modal.dismissed'

function getStoredDismissedSignature(): string | null {
  try {
    return window.sessionStorage.getItem(DISMISSED_KEY)
  } catch {
    return null
  }
}

function missingSignature(missing: Array<{ document: string; version: string }>): string {
  return missing.map((d) => `${d.document}@${d.version}`).join(',')
}

/**
 * Documents requis manquants (ceux qui ne sont pas encore acceptés).
 * « mine » ne contient que les documents déjà enregistrés — les absents sont
 * donc exactement les documents requis non acceptés.
 */
function missingDocuments(consents: PrivacyConsents | undefined) {
  if (!consents) return []
  const accepted = new Set(consents.mine.map((c) => c.document))
  return consents.required.filter((d) => !accepted.has(d.document))
}

/**
 * Modale globale « nouveau document à accepter » (F20) : s'affiche À LA FOIS
 * par session dès qu'au moins un document requis de la version courante n'est
 * pas encore accepté — jamais après fermeture, quel que soit l'écran visité.
 * Boîte de dialogue porté par l'application (`AppLayout`), pas par une page.
 */
export function ConsentModal() {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  /** Fermeture locale mémoïsée pour la signature courante (état réactivable). */
  const [dismissedInMemory, setDismissedInMemory] = useState<string | null>(null)
  const [isModalLoading, setIsModalLoading] = useState(false)
  const [modalError, setModalError] = useState<string | null>(null)

  const query = useQuery({
    queryKey: queryKeys.privacy.consents(),
    queryFn: getConsents,
  })

  const missing = useMemo(() => missingDocuments(query.data), [query.data])

  const signature = missingSignature(missing)
  const storedSignature = getStoredDismissedSignature()
  const modalOpen =
    signature.length > 0 && dismissedInMemory !== signature && storedSignature !== signature

  const dismiss = () => {
    try {
      // Fermeture réutilisable aux chargements suivants de la session (même tab).
      window.sessionStorage.setItem(DISMISSED_KEY, signature)
    } catch {
      // Mémoire indisponible : l'état local suffit à la session courante.
    }
    setDismissedInMemory(signature)
  }

  /** Acceptation de tous les documents manquants (modal / « Accepter l'ensemble »). */
  const acceptAllMutation = useMutation({
    mutationFn: async () => {
      // Un document manquant à la fois : tout échec arrête la chaîne.
      for (const doc of missing) {
        await acceptConsent(doc.document, doc.version)
      }
    },
    onSuccess: () => {
      try {
        window.sessionStorage.removeItem(DISMISSED_KEY)
      } catch {
        // Mémoire indisponible : on bascule quand même l'état local.
      }
      setDismissedInMemory(signature)
      void queryClient.invalidateQueries({ queryKey: queryKeys.privacy.consents() })
      toast(t('privacy.consents.modalSuccess'))
    },
    onError: (error) => {
      setModalError(
        error instanceof ApiError && error.status === 0
          ? t('auth.errors.network')
          : t('privacy.consents.modalError'),
      )
    },
    onSettled: () => {
      setIsModalLoading(false)
    },
  })

  const acceptAll = async () => {
    setIsModalLoading(true)
    setModalError(null)
    await acceptAllMutation.mutateAsync().catch(() => {
      // L'erreur est déjà exposée via `modalError` ; on ne laisse pas de rejet.
    })
  }

  const documentTitle = (doc: { document: string; title: string }) => {
    const key = DOCUMENT_TITLE_KEY[doc.document]
    return key ? t(key) : doc.title
  }

  return (
    <Dialog open={modalOpen} onOpenChange={(open) => !open && dismiss()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('privacy.consents.modalTitle')}</DialogTitle>
          <DialogDescription>{t('privacy.consents.modalMessage')}</DialogDescription>
        </DialogHeader>
        <ul className="space-y-2">
          {missing.map((doc) => (
            <li key={doc.document} className="flex items-center gap-2 rounded-lg bg-muted/40 p-3">
              <ShieldCheck aria-hidden className="size-4 shrink-0 text-muted-foreground" />
              <span className="text-sm font-medium">{documentTitle(doc)}</span>
              <Badge variant="secondary">
                {t('privacy.consents.versionSuffix', { version: doc.version })}
              </Badge>
            </li>
          ))}
        </ul>
        {modalError ? (
          <p role="alert" className="text-sm text-destructive">
            {modalError}
          </p>
        ) : null}
        <DialogFooter>
          <Button variant="ghost" onClick={dismiss} disabled={isModalLoading}>
            {t('privacy.consents.modalLater')}
          </Button>
          <Button onClick={() => void acceptAll()} disabled={isModalLoading}>
            {isModalLoading ? <Loader2 aria-hidden className="animate-spin" /> : null}
            {isModalLoading
              ? t('privacy.consents.modalAccepting')
              : t('privacy.consents.modalAcceptAll')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
