/**
 * F23 — Rendu des messages du fil Coach IA.
 *
 * Messages persistés côté serveur (rôle `user`/`assistant`, `kind`, `meta`,
 * `sources`). Les propositions (plan/review) portent `meta.proposal_id` : la
 * carte est résolue par requête dédiée (statut à jour : apply/undo/péremètre).
 *
 * Le refus médical (`meta.refused`) est rendu sans appel au modèle : c'est le
 * garde-fou serveur qui a tranché avant toute génération.
 */

import { useTranslation } from 'react-i18next'
import { Bot, Stethoscope, User } from 'lucide-react'

import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'

import { ProposalCard, ProposalCardSkeleton } from './ProposalCard'
import { useProposal } from './hooks'
import type { Message } from './coachAiApi'

interface MessageBubbleProps {
  message: Message
  /** Propriétaire du profil : active apply/undo sur les propositions. */
  isOwner: boolean
  /** Affinage d'une proposition `plan` en attente (refine). */
  onRefine?: (proposalId: string) => void
}

export function MessageBubble({ message, isOwner, onRefine }: MessageBubbleProps) {
  const { t } = useTranslation()

  if (message.role === 'user') {
    // Message utilisateur SANS texte libre (intake de programme, débrief…) :
    // le backend persiste `content=""` (la demande est structurée) — on affiche
    // un libellé par kind plutôt qu'une bulle vide.
    const fallback =
      message.kind === 'debrief'
        ? t('coachAi.userKinds.debrief')
        : message.kind === 'plan'
          ? t('coachAi.userKinds.plan')
          : message.kind === 'review'
            ? t('coachAi.userKinds.review')
            : t('coachAi.userKinds.ask')
    return (
      <div className="flex justify-end">
        <div className="flex max-w-[85%] items-start gap-2 sm:max-w-[75%]">
          <div className="rounded-2xl rounded-br-sm bg-primary px-3.5 py-2.5 text-sm text-primary-foreground">
            <p className="whitespace-pre-wrap">{message.content || fallback}</p>
          </div>
          <span
            aria-hidden
            className="mt-1 flex size-7 shrink-0 items-center justify-center rounded-full bg-muted"
          >
            <User className="size-4 text-muted-foreground" />
          </span>
        </div>
      </div>
    )
  }

  // --- Message assistant -------------------------------------------------
  const meta = message.meta as Record<string, unknown>
  const refused = meta.refused === true

  return (
    <div className="flex justify-start">
      <div className="flex max-w-[92%] items-start gap-2 sm:max-w-[85%]">
        <span
          aria-hidden
          className="mt-1 flex size-7 shrink-0 items-center justify-center rounded-full bg-primary/10"
        >
          <Bot className="size-4 text-primary" />
        </span>
        <div className="min-w-0 space-y-2">
          <div className="rounded-2xl rounded-bl-sm border border-border bg-card px-3.5 py-2.5 text-sm">
            {refused ? (
              <div className="space-y-1.5">
                <p className="flex items-center gap-1.5 font-medium">
                  <Stethoscope aria-hidden className="size-4 text-destructive" />
                  {t('coachAi.refusal.title')}
                </p>
                <p className="text-muted-foreground">{t('coachAi.refusal.medical')}</p>
              </div>
            ) : (
              <p className="whitespace-pre-wrap">{message.content}</p>
            )}

            {message.kind === 'debrief' && !refused && typeof meta.score === 'number' ? (
              <p className="mt-2">
                <Badge variant="secondary">
                  {t('coachAi.debrief.score', { score: meta.score })}
                </Badge>
              </p>
            ) : null}
          </div>

          {/* Proposition applicable (plan/review) : carte résolue par id. */}
          {typeof meta.proposal_id === 'string' ? (
            <MessageProposal proposalId={meta.proposal_id} isOwner={isOwner} onRefine={onRefine} />
          ) : null}

          {message.sources.length > 0 ? (
            <p className="px-1 text-[0.65rem] text-muted-foreground">
              {t('coachAi.message.sources')}: {message.sources.join(', ')}
            </p>
          ) : null}
        </div>
      </div>
    </div>
  )
}

/** Proposition rattachée à un message : squelette puis carte (ou rien si
 *  la proposition a disparu — 404 silencieux, le fil reste lisible). */
function MessageProposal({
  proposalId,
  isOwner,
  onRefine,
}: {
  proposalId: string
  isOwner: boolean
  onRefine?: (proposalId: string) => void
}) {
  const proposalQuery = useProposal(proposalId)
  if (proposalQuery.isPending) return <ProposalCardSkeleton />
  if (!proposalQuery.data) return null
  return <ProposalCard proposal={proposalQuery.data} isOwner={isOwner} onRefine={onRefine} />
}

/** Indicateur « le modèle réfléchit » (travail en cours). */
export function WorkingIndicator({ label }: { label: string }) {
  return (
    <div className="flex justify-start" aria-live="polite" aria-busy>
      <div className="flex items-start gap-2">
        <span
          aria-hidden
          className="mt-1 flex size-7 shrink-0 items-center justify-center rounded-full bg-primary/10"
        >
          <Bot className="size-4 animate-pulse text-primary" />
        </span>
        <div
          className={cn(
            'rounded-2xl rounded-bl-sm border border-border bg-card px-3.5 py-2.5',
            'text-sm text-muted-foreground',
          )}
        >
          {label}
        </div>
      </div>
    </div>
  )
}

/** Échec d'un travail : message localisé par code + conseil. */
export function JobFailure({ code, message }: { code: string | undefined; message: string }) {
  const { t } = useTranslation()
  return (
    <div className="flex justify-start">
      <div className="max-w-[85%] space-y-1 rounded-2xl rounded-bl-sm border border-destructive/30 bg-destructive/10 px-3.5 py-2.5 text-sm text-destructive">
        <p className="font-medium">{t('coachAi.jobErrors.title')}</p>
        <p>{message}</p>
        <p className="text-xs opacity-80">
          {t('coachAi.jobErrors.retryHint', { code: code ?? '—' })}
        </p>
      </div>
    </div>
  )
}
