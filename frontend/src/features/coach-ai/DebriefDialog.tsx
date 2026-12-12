/**
 * F23 — Débrief de séance : choix de la séance à passer en revue.
 *
 * Par défaut, la DERNIÈRE séance (le backend tranche : `session_id` absent).
 * La liste propose les séances les plus récentes du sportif (même sélecteur
 * que la page Séances → cache partagé). Sans séance, le backend répond
 * `no_session` (404) — message dédié. La mise en file appartient au panneau
 * (même convention que l'intake de plan).
 */

import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'

import { queryKeys } from '@/api/queryKeys'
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
import { listSessions } from '@/features/sessions/sessionApi'
import { formatDateTime } from '@/features/sessions/format'

const RECENT_SESSIONS = 10

interface DebriefDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  athleteId: string
  /** Soumission : mise en file du débrief (le polling prend le relais). */
  onSubmit: (sessionId: string | null) => Promise<void>
}

export function DebriefDialog({ open, onOpenChange, athleteId, onSubmit }: DebriefDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DebriefBody athleteId={athleteId} onOpenChange={onOpenChange} onSubmit={onSubmit} />
      </DialogContent>
    </Dialog>
  )
}

function DebriefBody({
  athleteId,
  onOpenChange,
  onSubmit,
}: {
  athleteId: string
  onOpenChange: (open: boolean) => void
  onSubmit: (sessionId: string | null) => Promise<void>
}) {
  const { t, i18n } = useTranslation()
  const [selected, setSelected] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  // Clé partagée avec la page Séances (même filtre → même cache).
  const sessionsQuery = useQuery({
    queryKey: queryKeys.sessions.list(1, {
      athlete: athleteId,
      page_size: RECENT_SESSIONS,
      sort_by: 'started_at',
      order: 'desc',
    }),
    queryFn: () =>
      listSessions(1, {
        athlete: athleteId,
        page_size: RECENT_SESSIONS,
        sort_by: 'started_at',
        order: 'desc',
      }),
  })

  const handleSubmit = async () => {
    if (submitting) return
    setSubmitting(true)
    try {
      await onSubmit(selected)
      onOpenChange(false)
    } catch {
      // Le toast d'erreur porte le message du panneau ; le dialogue reste
      // ouvert pour laisser choisir une autre séance.
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t('coachAi.debrief.title')}</DialogTitle>
        <DialogDescription>{t('coachAi.debrief.description')}</DialogDescription>
      </DialogHeader>

      <div className="space-y-2">
        <p className="text-sm font-medium">{t('coachAi.debrief.sessionLabel')}</p>
        {sessionsQuery.isPending ? (
          <Skeleton className="h-24 w-full" />
        ) : sessionsQuery.isError ? (
          <p role="alert" className="text-sm text-destructive">
            {t('coachAi.errors.generic')}
          </p>
        ) : (
          <ul className="max-h-56 space-y-1.5 overflow-y-auto pr-1">
            <li>
              <button
                type="button"
                onClick={() => setSelected(null)}
                aria-pressed={selected === null}
                className={`w-full rounded-md border px-3 py-2 text-left text-sm transition-colors ${
                  selected === null
                    ? 'border-primary bg-primary/10 text-foreground'
                    : 'border-border hover:bg-muted'
                }`}
              >
                {t('coachAi.debrief.lastSession')}
              </button>
            </li>
            {(sessionsQuery.data?.results ?? []).map((session) => (
              <li key={session.id}>
                <button
                  type="button"
                  onClick={() => setSelected(session.id)}
                  aria-pressed={selected === session.id}
                  className={`w-full rounded-md border px-3 py-2 text-left text-sm transition-colors ${
                    selected === session.id
                      ? 'border-primary bg-primary/10 text-foreground'
                      : 'border-border hover:bg-muted'
                  }`}
                >
                  <span className="block font-medium">
                    {formatDateTime(session.started_at ?? session.created_at, i18n.language)}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {t(`sessions.types.${session.session_type}`)}
                    {session.workout ? ` — ${session.workout.name}` : ''}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <DialogFooter>
        <Button variant="secondary" onClick={() => onOpenChange(false)}>
          {t('coachAi.intake.cancel')}
        </Button>
        <Button onClick={() => void handleSubmit()} disabled={submitting}>
          {t('coachAi.debrief.submit')}
        </Button>
      </DialogFooter>
    </>
  )
}
