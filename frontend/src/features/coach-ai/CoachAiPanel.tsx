/**
 * F23 — Coach IA génératif : panneau principal.
 *
 * Coque de chat (fil de messages + saisie + actions rapides) autour du
 * pipeline asynchrone du backend :
 * - chaque action met un TRAVAIL en file (202) ; le panneau poll `jobs/{id}/`
 *   tant qu'il est `queued`/`running` ;
 * - le consentement versionné précède tout (divulgation des données envoyées
 *   au LLM local) ;
 * - les propositions (plan/revue) sont applicables depuis le fil (apply/undo/
 *   dismiss/refine) — le backend reste l'autorité.
 *
 * Ciblage : l'athlète actif du sélecteur (un coach peut questionner un sportif
 * autorisé) ; apply/undo restent réservés au propriétaire (403 `owner_only`).
 */

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import {
  CalendarPlus,
  ClipboardCheck,
  MessageSquarePlus,
  MessagesSquare,
  SendHorizonal,
  Sparkles,
  Trash2,
} from 'lucide-react'

import { queryKeys } from '@/api/queryKeys'
import { ApiError } from '@/api/client'
import { EmptyState } from '@/components/EmptyState'
import { ErrorState } from '@/components/ErrorState'
import { PageHeader } from '@/components/PageHeader'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { findOwnProfile } from '@/features/athletes/athleteApi'
import { useAuthorizedAthletes } from '@/features/athletes/useAuthorizedAthletes'
import { useActiveAthleteId } from '@/features/dashboard/hooks'

import { ConsentDialog } from './ConsentDialog'
import { DebriefDialog } from './DebriefDialog'
import { IntakeDialog } from './IntakeDialog'
import { JobFailure, MessageBubble, WorkingIndicator } from './MessageBubble'
import { NoteDialog } from './NoteDialog'
import { coachAiErrorMessage, jobFailureMessage } from './errors'
import {
  currentLang,
  useCoachAiStatus,
  useConversations,
  useConversation,
  useDeleteConversation,
  useEnqueueJob,
  useJob,
  type EnqueueInput,
} from './hooks'
import type { PlanIntake } from './coachAiApi'

/** Travail en cours : id + conversation rattachée (renseignée à la mise en file). */
interface ActiveJob {
  id: string
  conversationId: string | null
}

/** Résultat riche du dernier travail terminé (follow-ups d'une question). */
interface LatestResult {
  kind: string
  result: unknown
}

export function CoachAiPanel() {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const athleteId = useActiveAthleteId()

  const statusQuery = useCoachAiStatus()
  const status = statusQuery.data
  const athletesQuery = useAuthorizedAthletes()
  // Propriétaire du profil ciblé : apply/undo sont réservés au propriétaire.
  const isOwner = athleteId !== null && findOwnProfile(athletesQuery.data ?? [])?.id === athleteId

  const conversationsQuery = useConversations(athleteId)
  const [selectedConversationId, setSelectedConversationId] = useState<string | null>(null)
  const [newChat, setNewChat] = useState(false)
  const [activeJob, setActiveJob] = useState<ActiveJob | null>(null)
  const [latestResult, setLatestResult] = useState<LatestResult | null>(null)
  const [input, setInput] = useState('')

  const [debriefOpen, setDebriefOpen] = useState(false)
  const [intakeOpen, setIntakeOpen] = useState(false)
  const [reviewOpen, setReviewOpen] = useState(false)
  const [refineProposalId, setRefineProposalId] = useState<string | null>(null)
  const [consentOpen, setConsentOpen] = useState(false)
  const consentAutoShown = useRef(false)

  const conversationQuery = useConversation(selectedConversationId)
  const jobQuery = useJob(activeJob?.id ?? null)
  const deleteConversation = useDeleteConversation(athleteId)
  const enqueue = useEnqueueJob()

  // --- Consentement : boîtes de dialogue auto-ouverte une fois ---------------
  useEffect(() => {
    if (status?.consent_required && !consentAutoShown.current) {
      consentAutoShown.current = true
      setConsentOpen(true)
    }
  }, [status?.consent_required])

  // --- Reprise d'un travail en cours après rechargement ----------------------
  useEffect(() => {
    const running = status?.job
    if (
      running &&
      typeof running.id === 'string' &&
      (running.state === 'queued' || running.state === 'running') &&
      activeJob === null
    ) {
      setActiveJob({ id: running.id, conversationId: null })
    }
  }, [status?.job, activeJob])

  // --- Sélection automatique de la conversation la plus récente --------------
  useEffect(() => {
    if (newChat || selectedConversationId !== null) return
    const first = conversationsQuery.data?.[0]
    if (first) setSelectedConversationId(first.id)
  }, [conversationsQuery.data, selectedConversationId, newChat])

  // --- Finalisation du travail : résultat riche + invalidation ---------------
  const processedJobRef = useRef<string | null>(null)
  useEffect(() => {
    const job = jobQuery.data
    if (!job || processedJobRef.current === job.id) return
    if (job.state !== 'succeeded' && job.state !== 'failed') return
    processedJobRef.current = job.id
    if (job.state === 'succeeded') {
      setLatestResult({ kind: job.kind, result: job.result })
    }
    void queryClient.invalidateQueries({ queryKey: queryKeys.coachAi.all })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobQuery.data])

  // --- Mise en file (ask/debrief/plan/review) --------------------------------
  const startJob = async (input_: EnqueueInput) => {
    try {
      const enqueued = await enqueue.mutateAsync(input_)
      setActiveJob({ id: enqueued.job.id, conversationId: enqueued.conversation_id })
      setSelectedConversationId(enqueued.conversation_id)
      setNewChat(false)
      setLatestResult(null)
      setInput('')
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.coachAi.conversations(athleteId) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.coachAi.status() }),
      ])
    } catch (error) {
      if (error instanceof ApiError && error.code === 'consent_required') {
        setConsentOpen(true)
      }
      toast.error(coachAiErrorMessage(error, t))
    }
  }

  const jobBusy =
    jobQuery.data !== undefined &&
    (jobQuery.data.state === 'queued' || jobQuery.data.state === 'running')

  const sendQuestion = () => {
    const text = input.trim()
    if (!text || athleteId === null || jobBusy) return
    void startJob({
      kind: 'ask',
      body: {
        athlete: athleteId,
        conversation_id: selectedConversationId,
        text,
        lang: currentLang(),
      },
    })
  }

  const handleDeleteConversation = (conversationId: string) => {
    deleteConversation.mutate(conversationId, {
      onSuccess: () => {
        if (selectedConversationId === conversationId) {
          setSelectedConversationId(null)
          setNewChat(true)
        }
        setLatestResult(null)
      },
      onError: (error) => toast.error(coachAiErrorMessage(error, t)),
    })
  }

  const followUps =
    latestResult?.kind === 'ask' &&
    typeof latestResult.result === 'object' &&
    latestResult.result !== null &&
    Array.isArray((latestResult.result as { follow_ups?: unknown }).follow_ups)
      ? ((latestResult.result as { follow_ups: string[] }).follow_ups ?? [])
      : []

  // --- Gares ------------------------------------------------------------------
  let content: ReactNode
  if (statusQuery.isPending) {
    content = (
      <div className="grid gap-6 lg:grid-cols-[16rem_minmax(0,1fr)]" aria-busy>
        <Skeleton className="hidden h-96 w-full lg:block" />
        <Skeleton className="h-96 w-full" />
      </div>
    )
  } else if (statusQuery.isError) {
    content = <ErrorState onRetry={() => void statusQuery.refetch()} />
  } else if (!status?.configured) {
    content = (
      <EmptyState
        title={t('coachAi.gates.notConfiguredTitle')}
        message={t('coachAi.gates.notConfiguredMessage')}
        icon={Sparkles}
      />
    )
  } else if (athleteId === null) {
    content = (
      <EmptyState
        title={t('coachAi.gates.noProfileTitle')}
        message={t('coachAi.gates.noProfileMessage')}
        icon={Sparkles}
      />
    )
  } else {
    content = (
      <div className="grid gap-6 lg:grid-cols-[16rem_minmax(0,1fr)]">
        <ConversationSidebar
          conversations={conversationsQuery.data}
          isPending={conversationsQuery.isPending}
          isError={conversationsQuery.isError}
          onRetry={() => void conversationsQuery.refetch()}
          selectedId={newChat ? null : selectedConversationId}
          onSelect={(id) => {
            setNewChat(false)
            setSelectedConversationId(id)
            setLatestResult(null)
          }}
          onNewChat={() => {
            setNewChat(true)
            setSelectedConversationId(null)
            setLatestResult(null)
          }}
          onDelete={handleDeleteConversation}
          isDeleting={deleteConversation.isPending}
        />

        <section className="flex min-w-0 flex-col gap-4">
          {/* Conversations (mobile : le sélecteur remplace la barre latérale). */}
          <div className="lg:hidden">
            <Select
              value={newChat || selectedConversationId === null ? '__new' : selectedConversationId}
              onValueChange={(value) => {
                if (value === '__new') {
                  setNewChat(true)
                  setSelectedConversationId(null)
                } else {
                  setNewChat(false)
                  setSelectedConversationId(value)
                }
                setLatestResult(null)
              }}
            >
              <SelectTrigger aria-label={t('coachAi.conversations.label')}>
                <SelectValue placeholder={t('coachAi.conversations.new')} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__new">{t('coachAi.conversations.new')}</SelectItem>
                {(conversationsQuery.data ?? []).map((conversation) => (
                  <SelectItem key={conversation.id} value={conversation.id}>
                    {conversation.title}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {status.consent_required ? (
            <Card className="border-primary/40 bg-primary/5">
              <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
                <p className="text-sm">{t('coachAi.consent.banner')}</p>
                <Button size="sm" onClick={() => setConsentOpen(true)}>
                  {t('coachAi.consent.accept')}
                </Button>
              </CardContent>
            </Card>
          ) : null}

          {status.pending_proposal &&
          typeof status.pending_proposal.id === 'string' &&
          !newChat &&
          selectedConversationId !== status.pending_proposal.conversation_id ? (
            <Card>
              <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
                <p className="text-sm">{t('coachAi.gates.pendingProposal')}</p>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    if (typeof status.pending_proposal?.conversation_id === 'string') {
                      setNewChat(false)
                      setSelectedConversationId(status.pending_proposal.conversation_id)
                      setLatestResult(null)
                    }
                  }}
                >
                  {t('coachAi.gates.openConversation')}
                </Button>
              </CardContent>
            </Card>
          ) : null}

          <ChatCard
            status={status}
            messages={conversationQuery.data?.messages}
            messagesPending={selectedConversationId !== null && conversationQuery.isPending}
            messagesError={conversationQuery.isError}
            onRetryMessages={() => void conversationQuery.refetch()}
            hasConversation={selectedConversationId !== null}
            jobBusy={jobBusy}
            jobFailed={
              jobQuery.data?.state === 'failed'
                ? jobFailureMessage((jobQuery.data.error as { code?: string } | null)?.code, t)
                : null
            }
            jobFailureCode={
              jobQuery.data?.state === 'failed'
                ? ((jobQuery.data.error as { code?: string } | null)?.code ?? undefined)
                : undefined
            }
            followUps={followUps}
            onFollowUp={(question) => {
              if (athleteId === null || jobBusy) return
              setInput(question)
              void startJob({
                kind: 'ask',
                body: {
                  athlete: athleteId,
                  conversation_id: selectedConversationId,
                  text: question,
                  lang: currentLang(),
                },
              })
            }}
            isOwner={isOwner}
            onRefine={(proposalId) => setRefineProposalId(proposalId)}
            input={input}
            onInputChange={setInput}
            onSend={sendQuestion}
            sendDisabled={athleteId === null || jobBusy || input.trim().length === 0}
            maxMessageLen={status.max_message_len}
            disabled={status.consent_required}
            actionsBusy={jobBusy || enqueue.isPending}
            onDebrief={() => setDebriefOpen(true)}
            onPlan={() => setIntakeOpen(true)}
            onReview={() => setReviewOpen(true)}
          />
        </section>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow={t('appShell.nav.coachAi')}
        title={t('coachAi.title')}
        description={t('coachAi.description')}
      />
      {content}

      <ConsentDialog open={consentOpen} onOpenChange={setConsentOpen} />
      {athleteId !== null ? (
        <>
          <DebriefDialog
            open={debriefOpen}
            onOpenChange={setDebriefOpen}
            athleteId={athleteId}
            onSubmit={(sessionId) =>
              startJob({
                kind: 'debrief',
                body: { athlete: athleteId, session_id: sessionId, lang: currentLang() },
              })
            }
          />
          <IntakeDialog
            open={intakeOpen}
            onOpenChange={setIntakeOpen}
            onSubmit={(intake: PlanIntake) =>
              startJob({
                kind: 'plan',
                body: { athlete: athleteId, intake, lang: currentLang() },
              })
            }
          />
          <NoteDialog
            open={reviewOpen}
            onOpenChange={setReviewOpen}
            titleKey="coachAi.review.dialogTitle"
            descriptionKey="coachAi.review.dialogDescription"
            placeholderKey="coachAi.review.dialogPlaceholder"
            required={false}
            maxLength={status?.max_message_len ?? 2000}
            onSubmit={(note) =>
              startJob({
                kind: 'review',
                body: {
                  athlete: athleteId,
                  ...(note ? { note } : {}),
                  lang: currentLang(),
                },
              })
            }
          />
          <NoteDialog
            open={refineProposalId !== null}
            onOpenChange={(open) => {
              if (!open) setRefineProposalId(null)
            }}
            titleKey="coachAi.refine.dialogTitle"
            descriptionKey="coachAi.refine.dialogDescription"
            placeholderKey="coachAi.refine.dialogPlaceholder"
            required
            maxLength={status?.max_message_len ?? 2000}
            onSubmit={(text) =>
              refineProposalId === null
                ? Promise.resolve()
                : startJob({
                    kind: 'plan',
                    body: {
                      athlete: athleteId,
                      conversation_id: selectedConversationId,
                      refine: { proposal_id: refineProposalId, text },
                      lang: currentLang(),
                    },
                  })
            }
          />
        </>
      ) : null}
    </div>
  )
}

// --- Barre latérale : conversations ----------------------------------------------

interface ConversationSidebarProps {
  conversations: { id: string; title: string; updated_at: string }[] | undefined
  isPending: boolean
  isError: boolean
  onRetry: () => void
  selectedId: string | null
  onSelect: (id: string) => void
  onNewChat: () => void
  onDelete: (id: string) => void
  isDeleting: boolean
}

function ConversationSidebar(props: ConversationSidebarProps) {
  const { t, i18n } = useTranslation()
  const formatter = new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium' })

  const listBody = (
    <ul className="space-y-1">
      {props.conversations?.map((conversation) => (
        <li key={conversation.id} className="group relative">
          <button
            type="button"
            onClick={() => props.onSelect(conversation.id)}
            aria-current={props.selectedId === conversation.id ? 'true' : undefined}
            className={`w-full rounded-md px-3 py-2 pr-9 text-left transition-colors ${
              props.selectedId === conversation.id
                ? 'bg-primary/10 text-foreground'
                : 'hover:bg-muted'
            }`}
          >
            <span className="block truncate text-sm font-medium">{conversation.title}</span>
            <span className="block text-xs text-muted-foreground">
              {formatter.format(new Date(conversation.updated_at))}
            </span>
          </button>
          <button
            type="button"
            aria-label={t('coachAi.conversations.delete')}
            disabled={props.isDeleting}
            onClick={() => props.onDelete(conversation.id)}
            className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground opacity-0 transition-opacity hover:text-destructive focus-visible:opacity-100 group-hover:opacity-100"
          >
            <Trash2 aria-hidden className="size-4" />
          </button>
        </li>
      ))}
    </ul>
  )

  return (
    // aria-label : repère `complementary` distinct de celui de la coque
    // (sinon axe `landmark-unique` — deux aside sans nom).
    <aside className="hidden lg:block" aria-label={t('coachAi.conversations.label')}>
      <Card className="sticky top-6">
        <CardContent className="flex max-h-[calc(100vh-10rem)] flex-col gap-3 p-3">
          <Button variant="secondary" size="sm" onClick={props.onNewChat} className="w-full">
            <MessageSquarePlus aria-hidden className="size-4" />
            {t('coachAi.conversations.new')}
          </Button>
          {props.isPending ? (
            <div className="space-y-2" aria-busy>
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
            </div>
          ) : props.isError ? (
            <ErrorState onRetry={props.onRetry} className="p-4" />
          ) : (props.conversations?.length ?? 0) === 0 ? (
            <p className="px-1 py-2 text-sm text-muted-foreground">
              {t('coachAi.conversations.empty')}
            </p>
          ) : (
            <div className="min-h-0 flex-1 overflow-y-auto">{listBody}</div>
          )}
        </CardContent>
      </Card>
    </aside>
  )
}

// --- Carte de chat -----------------------------------------------------------------

interface ChatCardProps {
  status: NonNullable<ReturnType<typeof useCoachAiStatus>['data']>
  messages:
    | {
        id: string
        role: string
        kind: string
        content: string
        meta: Record<string, unknown>
        sources: string[]
        created_at: string
      }[]
    | undefined
  messagesPending: boolean
  messagesError: boolean
  onRetryMessages: () => void
  hasConversation: boolean
  jobBusy: boolean
  jobFailed: string | null
  jobFailureCode: string | undefined
  followUps: string[]
  onFollowUp: (question: string) => void
  isOwner: boolean
  onRefine: (proposalId: string) => void
  input: string
  onInputChange: (value: string) => void
  onSend: () => void
  sendDisabled: boolean
  maxMessageLen: number
  disabled: boolean
  actionsBusy: boolean
  onDebrief: () => void
  onPlan: () => void
  onReview: () => void
}

function ChatCard(props: ChatCardProps) {
  const { t } = useTranslation()
  const bottomRef = useRef<HTMLDivElement>(null)
  const messageCount = props.messages?.length ?? 0

  // Défilement bas de fil : nouveau message ou changement d'état du travail.
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: 'end' })
  }, [messageCount, props.jobBusy, props.jobFailed])

  const cap = props.status.cap as { used?: number; limit?: number } | undefined

  return (
    <Card className="flex min-h-[32rem] flex-col">
      <CardContent className="flex min-h-0 flex-1 flex-col gap-4 p-4 sm:p-5">
        {/* En-tête : compteur de demandes + mode fixture. */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-muted-foreground">
            {t('coachAi.cap.used', {
              used: cap?.used ?? 0,
              limit: cap?.limit ?? '—',
            })}
          </p>
          {props.status.fixture ? (
            <Badge variant="outline">{t('coachAi.fixtureBadge')}</Badge>
          ) : null}
        </div>

        {/* Fil de messages. */}
        <div
          className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pr-1"
          role="log"
          aria-live="polite"
          aria-label={t('coachAi.threadLabel')}
        >
          {props.messagesPending ? (
            <div className="space-y-3" aria-busy>
              <Skeleton className="h-16 w-2/3" />
              <Skeleton className="h-16 w-1/2 self-end" />
            </div>
          ) : props.messagesError ? (
            <ErrorState onRetry={props.onRetryMessages} />
          ) : !props.hasConversation || messageCount === 0 ? (
            <EmptyState
              title={t('coachAi.thread.emptyTitle')}
              message={t('coachAi.thread.emptyMessage')}
              icon={Sparkles}
              className="border-0 bg-transparent py-8"
            />
          ) : (
            props.messages?.map((message) => (
              <MessageBubble
                key={message.id}
                message={message}
                isOwner={props.isOwner}
                onRefine={props.onRefine}
              />
            ))
          )}

          {props.jobBusy ? <WorkingIndicator label={t('coachAi.working')} /> : null}
          {props.jobFailed ? (
            <JobFailure code={props.jobFailureCode} message={props.jobFailed} />
          ) : null}

          {/* Suggestions de suivi (question réussie). */}
          {props.followUps.length > 0 && !props.jobBusy ? (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {props.followUps.map((question) => (
                <button
                  key={question}
                  type="button"
                  onClick={() => props.onFollowUp(question)}
                  className="rounded-full border border-border bg-muted/40 px-3 py-1.5 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  {question}
                </button>
              ))}
            </div>
          ) : null}
          <div ref={bottomRef} />
        </div>

        {/* Saisie. */}
        <form
          className="flex items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            props.onSend()
          }}
        >
          <Textarea
            value={props.input}
            onChange={(event) => props.onInputChange(event.target.value)}
            maxLength={props.maxMessageLen}
            rows={2}
            disabled={props.disabled || props.jobBusy}
            placeholder={
              props.disabled
                ? t('coachAi.input.consentPlaceholder')
                : t('coachAi.input.placeholder')
            }
            aria-label={t('coachAi.input.label')}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault()
                props.onSend()
              }
            }}
            className="min-h-16 flex-1 resize-none"
          />
          <Button
            type="submit"
            size="icon"
            aria-label={t('coachAi.input.send')}
            disabled={props.sendDisabled || props.disabled}
          >
            <SendHorizonal aria-hidden className="size-4" />
          </Button>
        </form>

        {/* Actions rapides. */}
        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            size="sm"
            disabled={props.disabled || props.actionsBusy}
            onClick={props.onDebrief}
          >
            <MessagesSquare aria-hidden className="size-4" />
            {t('coachAi.actions.debrief')}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            disabled={props.disabled || props.actionsBusy}
            onClick={props.onPlan}
          >
            <CalendarPlus aria-hidden className="size-4" />
            {t('coachAi.actions.plan')}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            disabled={props.disabled || props.actionsBusy}
            onClick={props.onReview}
          >
            <ClipboardCheck aria-hidden className="size-4" />
            {t('coachAi.actions.review')}
          </Button>
        </div>

        {/* Avertissement permanent : pas d'avis médical. */}
        <p className="rounded-md border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
          {t('coachAi.disclaimer')}
        </p>
      </CardContent>
    </Card>
  )
}
