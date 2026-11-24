import { api, ApiError, toApiError } from '@/api/client'
import type { components } from '@/api/schema'

type Team = components['schemas']['Team']
type TeamMembership = components['schemas']['TeamMembership']
type PaginatedTeamList = components['schemas']['PaginatedTeamList']
type PaginatedTeamMembershipList = components['schemas']['PaginatedTeamMembershipList']
type MembershipRole = components['schemas']['TeamMembershipRoleEnum']
type MembershipStatus = components['schemas']['TeamMembershipStatusEnum']
type UserSearchResult = components['schemas']['UserSearchResult']
type InviteMemberRole = components['schemas']['InviteMemberRoleEnum']

/** Corps de création d'équipe (`CreateTeamSerializer` : `name`, min 2). */
export interface CreateTeamInput {
  name: string
}

/** Corps de mise à jour partielle (`PatchedTeamRequest`). */
export type UpdateTeamInput = components['schemas']['PatchedTeamRequest']

/** Corps d'invitation d'un membre (`InviteMemberRequest`, documenté dans le schéma généré). */
export type InviteMemberInput = components['schemas']['InviteMemberRequest']

type ApiResult<TData> = { data?: TData; error?: unknown; response: Response }

/** Appelle un endpoint et renvoie les données typées (même convention que `authApi`). */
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

/** Mes équipes (actives ou en attente) : liste paginée. */
export function listTeams(page = 1): Promise<PaginatedTeamList> {
  return call(() => api.GET('/api/v1/teams/', { params: { query: { page } } }))
}

/** Crée une équipe ; l'utilisateur courant devient propriétaire (201). Erreur stable : `validation` (400). */
export function createTeam(input: CreateTeamInput): Promise<Team> {
  return call(() => api.POST('/api/v1/teams/', { body: input }))
}

/** Détail d'une équipe (membre pour lire). Erreurs stables : `not_found` (404), `forbidden` (403). */
export function getTeam(id: string): Promise<Team> {
  return call(() => api.GET('/api/v1/teams/{id}/', { params: { path: { id } } }))
}

/** Renomme une équipe (propriétaire uniquement, PATCH). Erreurs stables : `forbidden` (403), `not_found` (404). */
export function updateTeam(id: string, input: UpdateTeamInput): Promise<Team> {
  return call(() => api.PATCH('/api/v1/teams/{id}/', { params: { path: { id } }, body: input }))
}

/** Supprime une équipe (propriétaire uniquement). Erreurs stables : `forbidden` (403), `not_found` (404). */
export function deleteTeam(id: string): Promise<void> {
  return callVoid(() => api.DELETE('/api/v1/teams/{id}/', { params: { path: { id } } }))
}

/** Membres d'une équipe : liste paginée, filtrable par rôle et statut. */
export function listTeamMembers(
  teamId: string,
  page = 1,
  filters?: { role?: MembershipRole; status?: MembershipStatus },
): Promise<PaginatedTeamMembershipList> {
  return call(() =>
    api.GET('/api/v1/teams/{team_id}/members/', {
      params: { path: { team_id: teamId }, query: { page, ...filters } },
    }),
  )
}

/**
 * Recherche d'utilisateurs pour les invitations (authentifié) : `q` minimum
 * 2 caractères, insensible à la casse sur prénom/nom/email. Liste plate
 * plafonnée à 20 ; l'e-mail n'est jamais renvoyé. Erreur stable : `invalid_query` (400).
 */
export function searchUsers(q: string): Promise<UserSearchResult[]> {
  return call(() => api.GET('/api/v1/users/search/', { params: { query: { q } } }))
}

/**
 * Invite un membre (propriétaire uniquement) : crée une adhésion `pending`.
 * Erreurs stables : `forbidden` (403), `conflict` (409, déjà membre).
 */
export function addTeamMember(teamId: string, input: InviteMemberInput): Promise<TeamMembership> {
  return call(() =>
    api.POST('/api/v1/teams/{team_id}/members/', {
      params: { path: { team_id: teamId } },
      body: input,
    }),
  )
}

/**
 * Le membre invité accepte son adhésion `pending` (F16 — route ajoutée au
 * backend). Erreurs stables : `forbidden` (403), `conflict` (409, déjà traité).
 */
export function acceptTeamMembership(teamId: string): Promise<TeamMembership> {
  return call(() =>
    api.POST('/api/v1/teams/{team_id}/members/accept/', { params: { path: { team_id: teamId } } }),
  )
}

/** Retire un membre (propriétaire de l'équipe ou le membre lui-même). Erreurs stables : `forbidden` (403), `not_found` (404). */
export function removeTeamMember(teamId: string, userId: string): Promise<void> {
  return callVoid(() =>
    api.DELETE('/api/v1/teams/{team_id}/members/{user_id}/', {
      params: { path: { team_id: teamId, user_id: userId } },
    }),
  )
}

export type {
  Team,
  TeamMembership,
  MembershipRole,
  MembershipStatus,
  UserSearchResult,
  InviteMemberRole,
}
