import { api, ApiError, toApiError } from '@/api/client'
import type { components } from '@/api/schema'

type Team = components['schemas']['Team']
type TeamMembership = components['schemas']['TeamMembership']
type PaginatedTeamList = components['schemas']['PaginatedTeamList']
type PaginatedTeamMembershipList = components['schemas']['PaginatedTeamMembershipList']
type MembershipRole = components['schemas']['TeamMembershipRoleEnum']
type MembershipStatus = components['schemas']['TeamMembershipStatusEnum']

/** Corps de création d'équipe (`CreateTeamSerializer` : `name`, min 2). */
export interface CreateTeamInput {
  name: string
}

/** Corps de mise à jour partielle (`PatchedTeamRequest`). */
export type UpdateTeamInput = components['schemas']['PatchedTeamRequest']

/**
 * Invitation d'un membre par le propriétaire. Le client généré n'expose pas ce
 * sérialiseur (`requestBody?: never` — à corriger côté backend) ; la forme est
 * celle de `InviteMemberSerializer`. `user_id` doit désigner un utilisateur
 * existant (aucun endpoint de recherche d'utilisateur côté API).
 */
export interface InviteMemberInput {
  user_id: string
  role: Exclude<MembershipRole, 'owner'>
}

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
 * Invite un membre (propriétaire uniquement) : crée une adhésion `pending`.
 * Erreurs stables : `forbidden` (403), `conflict` (409, déjà membre).
 */
export function addTeamMember(teamId: string, input: InviteMemberInput): Promise<TeamMembership> {
  return call(() =>
    // Le client généré déclare `requestBody?: never` pour cette opération
    // (à corriger côté backend) : on caste pour transmettre le corps typé.
    api.POST('/api/v1/teams/{team_id}/members/', {
      params: { path: { team_id: teamId } },
      body: input as never,
    }),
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

export type { Team, TeamMembership, MembershipRole, MembershipStatus }
