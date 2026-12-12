/**
 * API du Coach IA génératif (feature 16 backend / F23 frontend).
 *
 * Tout passe par le client généré (`openapi-fetch`) : aucune requête écrite à
 * la main. Les travaux sont asynchrones (Celery) — `POST ask|debrief|plan|review`
 * répond 202 avec un `job`, dont on poll `GET jobs/{id}/` (voir `hooks.ts`).
 *
 * Le LLM est local (administrable via `AI_COACH_*`) ; les utilisateurs ne
 * configurent rien. Les erreurs portent un code stable (`ApiError.code`) :
 * `consent_required`, `busy`, `cap_reached`, `ai_not_configured`,
 * `owner_only`, `not_found`, …
 */

import { api, ApiError, toApiError } from '@/api/client'
import type { components } from '@/api/schema'

type Schemas = components['schemas']

/** Question libre (multi-tours) : `{conversation_id?, text, lang}`. */
export type AskInput = Schemas['CoachAiAskRequestRequest']
/** Débrief de séance : `{session_id?, lang}` (sans `session_id` : dernière séance). */
export type DebriefInput = Schemas['CoachAiDebriefRequestRequest']
/** Programme : intake OU refine d'une proposition existante. */
export type PlanInput = Schemas['CoachAiPlanRequestRequest']
/** Questionnaire d'objectifs (tâche `plan`). */
export type PlanIntake = Schemas['CoachAiIntakeRequest']
/** Affinage d'une proposition (`refine`) : texte + id de la proposition. */
export type PlanRefine = Schemas['CoachAiRefineRequest']
/** Revue de plan : note libre optionnelle. */
export type ReviewInput = Schemas['CoachAiReviewRequestRequest']
/** Langue de rédaction demandée au modèle. */
export type CoachAiLang = Schemas['LangEnum']
/** Niveau d'expérience du questionnaire. */
export type CoachAiExperience = Schemas['ExperienceEnum']

/** Réponse 202 d'une mise en file : travail + conversation rattachée. */
export type Enqueued = Schemas['CoachAiEnqueued']
/** Travail asynchrone (polling) : `{state, result, error, …}`. */
export type Job = Schemas['CoachAiJob']
/** Conversation (liste). */
export type Conversation = Schemas['CoachAiConversation']
/** Conversation + messages (détail). */
export type ConversationDetail = Schemas['CoachAiConversationDetail']
/** Message persisté (rôle `user`/`assistant`, `kind`, `meta`, `sources`). */
export type Message = Schemas['CoachAiMessage']
/** Proposition applicable (plan → workouts, review → changements). */
export type Proposal = Schemas['CoachAiProposal']
/** Statut du Coach IA : configuré, consentement, caps, travail en cours. */
export type CoachAiStatus = Schemas['CoachAiStatus']
/** Divulgation versionnée des données envoyées au LLM. */
export type Disclosure = Schemas['CoachAiDisclosure']

type ApiResult<TData> = { data?: TData; error?: unknown; response: Response }

async function call<TData>(fn: () => Promise<ApiResult<TData>>): Promise<TData> {
  let result: ApiResult<TData>
  try {
    result = await fn()
  } catch {
    throw ApiError.network()
  }
  if (!result.response.ok || result.data === undefined) {
    throw toApiError(result.response.status, result.error)
  }
  return result.data
}

/** Appelle un endpoint sans corps de réponse (204). */
async function callVoid(fn: () => Promise<ApiResult<unknown>>): Promise<void> {
  let result: ApiResult<unknown>
  try {
    result = await fn()
  } catch {
    throw ApiError.network()
  }
  if (!result.response.ok) {
    throw toApiError(result.response.status, result.error)
  }
}

/** Statut du Coach IA (configuré, consentement, caps, travail en cours). */
export function getStatus(): Promise<CoachAiStatus> {
  return call(() => api.GET('/api/v1/coach-ai/status/'))
}

/** Divulgation versionnée : catégories de données envoyées au LLM. */
export function getDisclosure(): Promise<Disclosure> {
  return call(() => api.GET('/api/v1/coach-ai/disclosure/'))
}

/** Enregistre le consentement versionné (201). */
export function recordConsent(version: string): Promise<void> {
  return callVoid(() => api.POST('/api/v1/coach-ai/consent/', { body: { version } }))
}

/** Conversations d'un sportif (filtre `?athlete=`). */
export function listConversations(athleteId: string): Promise<Conversation[]> {
  return call(() =>
    api.GET('/api/v1/coach-ai/conversations/', {
      params: { query: { athlete: athleteId } },
    }),
  )
}

/** Détail d'une conversation (messages ascendants bornés). */
export function getConversation(conversationId: string): Promise<ConversationDetail> {
  return call(() =>
    api.GET('/api/v1/coach-ai/conversations/{id}/', {
      params: { path: { id: conversationId } },
    }),
  )
}

/** Supprime une conversation (audit `coach_ai.conversation_deleted`). */
export function deleteConversation(conversationId: string): Promise<void> {
  return callVoid(() =>
    api.DELETE('/api/v1/coach-ai/conversations/{id}/', {
      params: { path: { id: conversationId } },
    }),
  )
}

/** Question libre (202) — le refus médical intervient AVANT tout appel LLM. */
export function ask(input: AskInput): Promise<Enqueued> {
  return call(() => api.POST('/api/v1/coach-ai/ask/', { body: input }))
}

/** Débrief de séance (202) ; sans `session_id` : dernière séance analysée. */
export function debrief(input: DebriefInput): Promise<Enqueued> {
  return call(() => api.POST('/api/v1/coach-ai/debrief/', { body: input }))
}

/** Programme (202) : `intake` (nouveau) OU `refine` (ajustement d'une proposition). */
export function plan(input: PlanInput): Promise<Enqueued> {
  return call(() => api.POST('/api/v1/coach-ai/plan/', { body: input }))
}

/** Revue de plan (202) — note libre optionnelle. */
export function review(input: ReviewInput): Promise<Enqueued> {
  return call(() => api.POST('/api/v1/coach-ai/review/', { body: input }))
}

/** Polling d'un travail (`queued`/`running` → `succeeded`/`failed`). */
export function getJob(jobId: string): Promise<Job> {
  return call(() => api.GET('/api/v1/coach-ai/jobs/{id}/', { params: { path: { id: jobId } } }))
}

/** Détail d'une proposition (péremètre paresseux inclus). */
export function getProposal(proposalId: string): Promise<Proposal> {
  return call(() =>
    api.GET('/api/v1/coach-ai/proposals/{id}/', { params: { path: { id: proposalId } } }),
  )
}

/** Application d'une proposition (propriétaire du profil uniquement). */
export function applyProposal(proposalId: string): Promise<Proposal> {
  return call(() =>
    api.POST('/api/v1/coach-ai/proposals/{id}/apply/', {
      params: { path: { id: proposalId } },
    }),
  )
}

/** Annulation d'une application (une seule par proposition). */
export function undoProposal(proposalId: string): Promise<Proposal> {
  return call(() =>
    api.POST('/api/v1/coach-ai/proposals/{id}/undo/', {
      params: { path: { id: proposalId } },
    }),
  )
}

/** Rejet d'une proposition en attente. */
export function dismissProposal(proposalId: string): Promise<Proposal> {
  return call(() =>
    api.POST('/api/v1/coach-ai/proposals/{id}/dismiss/', {
      params: { path: { id: proposalId } },
    }),
  )
}
