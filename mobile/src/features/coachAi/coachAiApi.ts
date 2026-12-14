/**
 * Coach IA génératif (backend F16 / frontend F23) — client API et hooks.
 *
 * Tout passe par le client généré (`openapi-fetch`) : aucune requête écrite à
 * la main. Les travaux sont asynchrones (Celery) — `POST ask|debrief|plan|review`
 * répond 202 avec un `job`, dont on poll `GET jobs/{id}/` (statuts
 * `queued`/`running` → `succeeded`/`failed`).
 *
 * Le LLM est local (administrable via `AI_COACH_*`) ; les utilisateurs ne
 * configurent rien. Les erreurs portent un code stable (`ApiError.code`) :
 * `consent_required`, `busy`, `cap_reached`, `ai_not_configured`,
 * `owner_only`, `not_found`, …
 */

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { api, toApiError } from '@/api/client';
import { queryKeys } from '@/api/queryKeys';
import type { components } from '@/api/schema';

type Schemas = components['schemas'];

/** Question libre (multi-tours) : `{athlete, conversation_id?, text, lang}`. */
export type AskInput = Schemas['CoachAiAskRequestRequest'];
/** Débrief de séance : `{athlete, session_id?, lang}` (sans `session_id` : dernière séance). */
export type DebriefInput = Schemas['CoachAiDebriefRequestRequest'];
/** Programme : intake OU refine d'une proposition existante. */
export type PlanInput = Schemas['CoachAiPlanRequestRequest'];
/** Questionnaire d'objectifs (tâche `plan`). */
export type PlanIntake = Schemas['CoachAiIntakeRequest'];
/** Affinage d'une proposition (`refine`) : texte + id de la proposition. */
export type PlanRefine = Schemas['CoachAiRefineRequest'];
/** Revue de plan : note libre optionnelle. */
export type ReviewInput = Schemas['CoachAiReviewRequestRequest'];
/** Langue de rédaction demandée au modèle. */
export type CoachAiLang = Schemas['LangEnum'];
/** Niveau d'expérience du questionnaire. */
export type CoachAiExperience = Schemas['ExperienceEnum'];

/** Réponse 202 d'une mise en file : travail + conversation rattachée. */
export type Enqueued = Schemas['CoachAiEnqueued'];
/** Travail asynchrone (polling) : `{state, result, error, …}`. */
export type Job = Schemas['CoachAiJob'];
/** Conversation (liste). */
export type Conversation = Schemas['CoachAiConversation'];
/** Conversation + messages (détail). */
export type ConversationDetail = Schemas['CoachAiConversationDetail'];
/** Message persisté (rôle `user`/`assistant`, `kind`, `meta`, `sources`). */
export type Message = Schemas['CoachAiMessage'];
/** Proposition applicable (plan → workouts, review → changements). */
export type Proposal = Schemas['CoachAiProposal'];
/** Statut du Coach IA : configuré, consentement, caps, travail en cours. */
export type CoachAiStatus = Schemas['CoachAiStatus'];
/** Divulgation versionnée des données envoyées au LLM. */
export type Disclosure = Schemas['CoachAiDisclosure'];

/** Types d'action mis en file. */
export type JobKind = 'ask' | 'debrief' | 'plan' | 'review';

/** Statuts « en cours » d'un travail : le polling continue. */
const ACTIVE_JOB_STATES: readonly string[] = ['queued', 'running'];
/** Intervalle de sondage d'un travail en cours. */
const JOB_POLL_INTERVAL_MS = 2500;

/** `true` si le travail est encore en file/execution. */
export function isJobPending(job: Job | undefined): boolean {
  return job != null && ACTIVE_JOB_STATES.includes(job.state);
}

// --- Lectures -----------------------------------------------------------------

/** Statut du Coach IA (configuré, consentement, caps, travail en cours). */
export async function getStatus(): Promise<CoachAiStatus> {
  const { data, error, response } = await api.GET('/api/v1/coach-ai/status/');
  if (error || !data) throw toApiError(response.status, error);
  return data as CoachAiStatus;
}

/** Divulgation versionnée : catégories de données envoyées au LLM. */
export async function getDisclosure(): Promise<Disclosure> {
  const { data, error, response } = await api.GET('/api/v1/coach-ai/disclosure/');
  if (error || !data) throw toApiError(response.status, error);
  return data as Disclosure;
}

/** Conversations d'un sportif (tableau simple, non paginé). */
export async function listConversations(athleteId: string): Promise<Conversation[]> {
  const { data, error, response } = await api.GET('/api/v1/coach-ai/conversations/', {
    params: { query: { athlete: athleteId } },
  });
  if (error || !data) throw toApiError(response.status, error);
  return data as Conversation[];
}

/** Détail d'une conversation (messages bornés). */
export async function getConversation(conversationId: string): Promise<ConversationDetail> {
  const { data, error, response } = await api.GET('/api/v1/coach-ai/conversations/{id}/', {
    params: { path: { id: conversationId } },
  });
  if (error || !data) throw toApiError(response.status, error);
  return data as ConversationDetail;
}

/** Polling d'un travail (`queued`/`running` → `succeeded`/`failed`). */
export async function getJob(jobId: string): Promise<Job> {
  const { data, error, response } = await api.GET('/api/v1/coach-ai/jobs/{id}/', {
    params: { path: { id: jobId } },
  });
  if (error || !data) throw toApiError(response.status, error);
  return data as Job;
}

/** Détail d'une proposition (péremètre paresseux inclus). */
export async function getProposal(proposalId: string): Promise<Proposal> {
  const { data, error, response } = await api.GET('/api/v1/coach-ai/proposals/{id}/', {
    params: { path: { id: proposalId } },
  });
  if (error || !data) throw toApiError(response.status, error);
  return data as Proposal;
}

// --- Hooks --------------------------------------------------------------------

/** Statut du Coach IA (rafraîchi après chaque mise en file). */
export function useCoachAiStatus() {
  return useQuery({
    queryKey: queryKeys.coachAiStatus,
    queryFn: getStatus,
  });
}

/** Divulgation versionnée (chargée paresseusement par l'écran consentement). */
export function useCoachAiDisclosure(enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.coachAiDisclosure,
    queryFn: getDisclosure,
    enabled,
  });
}

/** Conversations d'un sportif (liste légère). */
export function useConversations(athleteId: string | null) {
  return useQuery({
    queryKey: [...queryKeys.coachAiConversations, athleteId ?? 'none'],
    enabled: athleteId !== null,
    queryFn: () => listConversations(athleteId as string),
  });
}

/** Détail d'une conversation (fil de messages). */
export function useConversation(conversationId: string | null) {
  return useQuery({
    queryKey: queryKeys.coachAiConversation(conversationId ?? 'none'),
    enabled: conversationId !== null,
    queryFn: () => getConversation(conversationId as string),
  });
}

/** Détail d'une proposition (portée par un message : `meta.proposal_id`). */
export function useProposal(proposalId: string | null) {
  return useQuery({
    queryKey: queryKeys.coachAiProposal(proposalId ?? 'none'),
    enabled: proposalId !== null,
    queryFn: () => getProposal(proposalId as string),
  });
}

/** Suit un travail : polling actif tant que `queued`/`running`. */
export function useJob(jobId: string | null) {
  return useQuery({
    queryKey: queryKeys.coachAiJob(jobId ?? 'none'),
    enabled: jobId !== null,
    queryFn: () => getJob(jobId as string),
    refetchInterval: (query) => (isJobPending(query.state.data) ? JOB_POLL_INTERVAL_MS : false),
  });
}

/** Entrée de mise en file unifiée (ask/debrief/plan/review). */
export type EnqueueInput =
  | { kind: 'ask'; body: AskInput }
  | { kind: 'debrief'; body: DebriefInput }
  | { kind: 'plan'; body: PlanInput }
  | { kind: 'review'; body: ReviewInput };

/**
 * Mise en file d'un travail : renvoie l'`Enqueued` (travail + conversation) ;
 * l'appelant branche ensuite `useJob` sur l'id. Invalide le statut et les
 * conversations (le travail en cours change le statut).
 */
export function useEnqueueJob(athleteId: string | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: EnqueueInput): Promise<Enqueued> => {
      if (input.kind === 'ask') {
        const { data, error, response } = await api.POST('/api/v1/coach-ai/ask/', {
          body: input.body,
        });
        if (error || !data) throw toApiError(response.status, error);
        return data as Enqueued;
      }
      if (input.kind === 'debrief') {
        const { data, error, response } = await api.POST('/api/v1/coach-ai/debrief/', {
          body: input.body,
        });
        if (error || !data) throw toApiError(response.status, error);
        return data as Enqueued;
      }
      if (input.kind === 'plan') {
        const { data, error, response } = await api.POST('/api/v1/coach-ai/plan/', {
          body: input.body,
        });
        if (error || !data) throw toApiError(response.status, error);
        return data as Enqueued;
      }
      const { data, error, response } = await api.POST('/api/v1/coach-ai/review/', {
        body: input.body,
      });
      if (error || !data) throw toApiError(response.status, error);
      return data as Enqueued;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.coachAiStatus });
      void queryClient.invalidateQueries({
        queryKey: [...queryKeys.coachAiConversations, athleteId ?? 'none'],
      });
    },
  });
}

// --- Consentement et propositions ----------------------------------------------

/** Enregistre le consentement versionné (201). */
export function useRecordConsent() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (version: string): Promise<void> => {
      const { error, response } = await api.POST('/api/v1/coach-ai/consent/', {
        body: { version },
      });
      if (error) throw toApiError(response.status, error);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.coachAiStatus });
    },
  });
}

/** Applique une proposition (propriétaire du profil uniquement). */
export function useApplyProposal() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (proposalId: string): Promise<Proposal> => {
      const { data, error, response } = await api.POST(
        '/api/v1/coach-ai/proposals/{id}/apply/',
        { params: { path: { id: proposalId } } },
      );
      if (error || !data) throw toApiError(response.status, error);
      return data as Proposal;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['coach-ai'] });
    },
  });
}

/** Annule une application (une seule par proposition). */
export function useUndoProposal() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (proposalId: string): Promise<Proposal> => {
      const { data, error, response } = await api.POST('/api/v1/coach-ai/proposals/{id}/undo/', {
        params: { path: { id: proposalId } },
      });
      if (error || !data) throw toApiError(response.status, error);
      return data as Proposal;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['coach-ai'] });
    },
  });
}

/** Rejette une proposition en attente. */
export function useDismissProposal() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (proposalId: string): Promise<Proposal> => {
      const { data, error, response } = await api.POST(
        '/api/v1/coach-ai/proposals/{id}/dismiss/',
        { params: { path: { id: proposalId } } },
      );
      if (error || !data) throw toApiError(response.status, error);
      return data as Proposal;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['coach-ai'] });
    },
  });
}

/** Supprime une conversation (audit `coach_ai.conversation_deleted`). */
export function useDeleteConversation(athleteId: string | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (conversationId: string): Promise<void> => {
      const { error, response } = await api.DELETE('/api/v1/coach-ai/conversations/{id}/', {
        params: { path: { id: conversationId } },
      });
      if (error) throw toApiError(response.status, error);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: [...queryKeys.coachAiConversations, athleteId ?? 'none'],
      });
    },
  });
}