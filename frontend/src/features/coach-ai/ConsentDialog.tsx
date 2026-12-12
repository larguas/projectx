/**
 * F23 — Écran de consentement du Coach IA.
 *
 * Avant tout appel au LLM, l'utilisateur découvre EXACTEMENT quelles données
 * sont envoyées au modèle (divulgation versionnée, même allowlist que le
 * payload serveur). Le consentement est stocké côté serveur et versionné :
 * une nouvelle version de divulgation redemande le consentement.
 *
 * Aucune donnée santé ne quitte l'instance sans acceptation explicite ; le
 * backend refuse tout travail sans consentement (`consent_required`, 403).
 */

import { useTranslation } from 'react-i18next'
import { ShieldCheck } from 'lucide-react'

import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'

import { useCoachAiDisclosure, useRecordConsent } from './hooks'
import type { Disclosure } from './coachAiApi'

interface ConsentDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function ConsentDialog({ open, onOpenChange }: ConsentDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <ConsentBody onDone={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  )
}

function ConsentBody({ onDone }: { onDone: () => void }) {
  const { t } = useTranslation()
  const disclosureQuery = useCoachAiDisclosure()
  const consent = useRecordConsent()

  const disclosure: Disclosure | undefined = disclosureQuery.data

  const handleAccept = async () => {
    if (!disclosure) return
    try {
      await consent.mutateAsync(disclosure.version)
      onDone()
    } catch {
      // Le statut est invalidé en cas de succès ; en cas d'échec, le message
      // global du panneau (consent_required) reste la vérité.
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2">
          <ShieldCheck aria-hidden className="size-5 text-primary" />
          {t('coachAi.consent.title')}
        </DialogTitle>
        <DialogDescription>{t('coachAi.consent.description')}</DialogDescription>
      </DialogHeader>

      <div className="space-y-4">
        {disclosureQuery.isPending ? (
          <Skeleton className="h-40 w-full" />
        ) : disclosure ? (
          <>
            <p className="text-sm text-muted-foreground">
              {t('coachAi.consent.provider', { provider: disclosure.provider.label ?? '' })}
            </p>
            <div>
              <p className="mb-2 text-sm font-medium">{t('coachAi.consent.categoriesTitle')}</p>
              <ul className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                {disclosure.categories.map((category) => {
                  const id = String(category.id ?? '')
                  return (
                    <li
                      key={id}
                      className="rounded-md border border-border bg-muted/50 px-2.5 py-1.5 text-xs"
                    >
                      {t(`coachAi.disclosure.categories.${id}`)}
                    </li>
                  )
                })}
              </ul>
            </div>
            <p className="text-xs text-muted-foreground">
              {t('coachAi.consent.versionNote', { version: disclosure.version })}
            </p>
          </>
        ) : null}

        <p className="rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
          {t('coachAi.consent.disclaimer')}
        </p>
      </div>

      <DialogFooter>
        <Button onClick={() => void handleAccept()} disabled={!disclosure || consent.isPending}>
          {t('coachAi.consent.accept')}
        </Button>
      </DialogFooter>
    </>
  )
}
