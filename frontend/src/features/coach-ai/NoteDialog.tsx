/**
 * F23 — Dialogue de note libre : revue de plan ET affinage de proposition.
 *
 * Deux usages, même mécanique (texte optionnel ou requis, borné par
 * `max_message_len` du statut) :
 * - `review` : « que souhaitez-vous changer ? » (optionnel) ;
 * - `refine` : « comment ajuster la proposition ? » (requis).
 */

import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'

interface NoteDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Clés i18n du titre / de la description / du placeholder. */
  titleKey: string
  descriptionKey: string
  placeholderKey: string
  /** Le texte est-il requis (refine) ou optionnel (review) ? */
  required: boolean
  /** Longueur maximale (statut `max_message_len`). */
  maxLength: number
  onSubmit: (text: string) => Promise<void>
}

export function NoteDialog({
  open,
  onOpenChange,
  titleKey,
  descriptionKey,
  placeholderKey,
  required,
  maxLength,
  onSubmit,
}: NoteDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <NoteBody
          titleKey={titleKey}
          descriptionKey={descriptionKey}
          placeholderKey={placeholderKey}
          required={required}
          maxLength={maxLength}
          onOpenChange={onOpenChange}
          onSubmit={onSubmit}
        />
      </DialogContent>
    </Dialog>
  )
}

function NoteBody({
  titleKey,
  descriptionKey,
  placeholderKey,
  required,
  maxLength,
  onOpenChange,
  onSubmit,
}: Omit<NoteDialogProps, 'open'>) {
  const { t } = useTranslation()
  const [text, setText] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const trimmed = text.trim()
  const canSubmit = !required || trimmed.length > 0

  const handleSubmit = async () => {
    if (submitting || !canSubmit) return
    setSubmitting(true)
    try {
      await onSubmit(trimmed)
      setText('')
      onOpenChange(false)
    } catch {
      // Le toast d'erreur porte le message du panneau.
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t(titleKey)}</DialogTitle>
        <DialogDescription>{t(descriptionKey)}</DialogDescription>
      </DialogHeader>

      <form
        onSubmit={(event) => {
          event.preventDefault()
          void handleSubmit()
        }}
        className="space-y-4"
      >
        <div className="space-y-1.5">
          <Label htmlFor="coach-note">{t('coachAi.note.label')}</Label>
          <Textarea
            id="coach-note"
            rows={4}
            value={text}
            maxLength={maxLength}
            placeholder={t(placeholderKey)}
            onChange={(event) => setText(event.target.value)}
          />
          <p className="text-right text-xs text-muted-foreground">
            {text.length} / {maxLength}
          </p>
        </div>

        <DialogFooter>
          <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
            {t('coachAi.intake.cancel')}
          </Button>
          <Button type="submit" disabled={submitting || !canSubmit}>
            {t('coachAi.note.submit')}
          </Button>
        </DialogFooter>
      </form>
    </>
  )
}
