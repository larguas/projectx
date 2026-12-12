/**
 * F23 — Hooks TanStack Query du Coach IA.
 *
 * Les travaux sont exécutés côté serveur (Celery) : `POST` répond 202 avec un
 * travail, que l'interface **poll** (`GET jobs/{id}/`) tant qu'il est
 * `queued`/`running`. Pas de SSE ni de websocket : le client généré suffit.
 *
 * Le frontend n'affiche que des résultats déjà validés côté backend (le
 * validateur est la frontière de sécurité) : il ne recalcule aucune règle.
 */

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { queryKeys } from '@/api/queryKeys'
import i18n from '@/i18n'

import {
  applyProposal,
  ask,
  debrief,
  deleteConversation,
  dismissProposal,
  getConversation,
  getDisclosure,
  getJob,
  getProposal,
  getStatus,
  listConversations,
  plan,
  recordConsent,
  review,
  undoProposal,
  type AskInput,
  type CoachAiLang,
  type DebriefInput,
  type Enqueued,
  type Job,
  type PlanInput,
  type ReviewInput,
} from './coachAiApi'

/** Intervalle de polling d'un travail en cours (ms). */
const JOB_POLL_INTERVAL_MS = 2500

/** États « encore en cours » d'un travail (le polling s'arrête ailleurs). */
function isJobPending(job: Job | undefined): boolean {
  return job !== undefined && (job.state === 'queued' || job.state === 'running')
}

/** Statut du Coach IA (configuré, consentement requis, caps, travail en cours). */
export function useCoachAiStatus() {
  return useQuery({
    queryKey: queryKeys.coachAi.status(),
    queryFn: getStatus,
  })
}

/** Divulgation versionnée (catégories de données envoyées au LLM). */
export function useCoachAiDisclosure() {
  return useQuery({
    queryKey: queryKeys.coachAi.disclosure(),
    queryFn: getDisclosure,
  })
}

/** Enregistrement du consentement versionné (invalide le statut). */
export function useRecordConsent() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (version: string) => recordConsent(version),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.coachAi.all }),
  })
}

/** Conversations d'un sportif (liste, plus récente en tête). */
export function useConversations(athleteId: string | null) {
  return useQuery({
    queryKey: queryKeys.coachAi.conversations(athleteId),
    queryFn: () => listConversations(athleteId as string),
    enabled: athleteId !== null,
  })
}

/** Détail d'une conversation (messages). */
export function useConversation(conversationId: string | null) {
  return useQuery({
    queryKey: queryKeys.coachAi.conversation(conversationId),
    queryFn: () => getConversation(conversationId as string),
    enabled: conversationId !== null,
  })
}

/** Suppression d'une conversation. */
export function useDeleteConversation(athleteId: string | null) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (conversationId: string) => deleteConversation(conversationId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.coachAi.conversations(athleteId) })
    },
  })
}

/**
 * Polling d'un travail : rafraîchit toutes les 2,5 s tant que l'état est
 * `queued`/`running`, puis s'arrête (`succeeded`/`failed`). `null` = inactif.
 */
export function useJob(jobId: string | null) {
  return useQuery({
    queryKey: queryKeys.coachAi.job(jobId),
    queryFn: () => getJob(jobId as string),
    enabled: jobId !== null,
    refetchInterval: (query) => (isJobPending(query.state.data) ? JOB_POLL_INTERVAL_MS : false),
  })
}

/**
 * Mise en file d'un travail (ask/debrief/plan/review). Renvoie l'`Enqueued`
 * (travail + conversation) ; l'appelant branche ensuite `useJob` sur l'id.
 */
export function useEnqueueJob() {
  return useMutation({
    mutationFn: async (input: EnqueueInput): Promise<Enqueued> => {
      switch (input.kind) {
        case 'ask':
          return ask(input.body)
        case 'debrief':
          return debrief(input.body)
        case 'plan':
          return plan(input.body)
        case 'review':
          return review(input.body)
      }
    },
  })
}

/** Corps d'une mise en file, discriminé par `kind`. */
export type EnqueueInput =
  | { kind: 'ask'; body: AskInput }
  | { kind: 'debrief'; body: DebriefInput }
  | { kind: 'plan'; body: PlanInput }
  | { kind: 'review'; body: ReviewInput }

/** Détail d'une proposition (payload applicable). */
export function useProposal(proposalId: string | null) {
  return useQuery({
    queryKey: queryKeys.coachAi.proposal(proposalId),
    queryFn: () => getProposal(proposalId as string),
    enabled: proposalId !== null,
  })
}

/** Invalidation du domaine Coach IA (statut + conversations + propositions). */
function useInvalidateCoachAi() {
  const queryClient = useQueryClient()
  return () => queryClient.invalidateQueries({ queryKey: queryKeys.coachAi.all })
}

/** Application d'une proposition (propriétaire du profil uniquement — 403 sinon). */
export function useApplyProposal() {
  const invalidate = useInvalidateCoachAi()
  return useMutation({
    mutationFn: (proposalId: string) => applyProposal(proposalId),
    onSuccess: invalidate,
  })
}

/** Annulation d'une application (une seule fois par proposition). */
export function useUndoProposal() {
  const invalidate = useInvalidateCoachAi()
  return useMutation({
    mutationFn: (proposalId: string) => undoProposal(proposalId),
    onSuccess: invalidate,
  })
}

/** Rejet d'une proposition en attente. */
export function useDismissProposal() {
  const invalidate = useInvalidateCoachAi()
  return useMutation({
    mutationFn: (proposalId: string) => dismissProposal(proposalId),
    onSuccess: invalidate,
  })
}

/** Langue de rédaction : celle de l'interface (fr/en), bornée par le backend. */
export function currentLang(): CoachAiLang {
  return i18n.language.startsWith('en') ? 'en' : 'fr'
}
