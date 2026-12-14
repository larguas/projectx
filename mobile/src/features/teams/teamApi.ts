/**
 * Équipes (module « Compte ») — client API.
 *
 * Une équipe regroupe des utilisateurs (propriétaire, coachs, sportifs). Les
 * partages de données peuvent viser une équipe entière (voir le module
 * `sharing`). Membres : invitation par recherche d'utilisateur, acceptation
 * des adhésions en attente, retrait par le propriétaire.
 */

import { api, toApiError } from '@/api/client';
import type { components } from '@/api/schema';

type Schemas = components['schemas'];

/** Une équipe (vue par ses membres). */
export type Team = Schemas['Team'];
/** Une adhésion (membre) d'une équipe. */
export type TeamMembership = Schemas['TeamMembership'];
/** Résultat de recherche d'utilisateur (invitation). */
export type UserSearchResult = Schemas['UserSearchResult'];

/** Liste des équipes (paginée, première page). */
export async function listTeams(): Promise<Team[]> {
  const { data, error, response } = await api.GET('/api/v1/teams/', {
    params: { query: { page_size: 50 } },
  });
  if (error || !data) throw toApiError(response.status, error);
  return (data as Schemas['PaginatedTeamList']).results;
}

/** Crée une équipe (201). */
export async function createTeam(name: string): Promise<Team> {
  const { data, error, response } = await api.POST('/api/v1/teams/', {
    body: { name },
  });
  if (error || !data) throw toApiError(response.status, error);
  return data as Team;
}

/** Détail d'une équipe. */
export async function getTeam(id: string): Promise<Team> {
  const { data, error, response } = await api.GET('/api/v1/teams/{id}/', {
    params: { path: { id } },
  });
  if (error || !data) throw toApiError(response.status, error);
  return data as Team;
}

/** Supprime une équipe (propriétaire uniquement). */
export async function deleteTeam(id: string): Promise<void> {
  const { error, response } = await api.DELETE('/api/v1/teams/{id}/', {
    params: { path: { id } },
  });
  if (error) throw toApiError(response.status, error);
}

/** Membres d'une équipe (adhésions, tous statuts). */
export async function listTeamMembers(teamId: string): Promise<TeamMembership[]> {
  const { data, error, response } = await api.GET('/api/v1/teams/{team_id}/members/', {
    params: { path: { team_id: teamId }, query: { page_size: 50 } },
  });
  if (error || !data) throw toApiError(response.status, error);
  return (data as Schemas['PaginatedTeamMembershipList']).results;
}

/** Recherche d'utilisateurs par email/nom (invitation). */
export async function searchUsers(q: string): Promise<UserSearchResult[]> {
  const { data, error, response } = await api.GET('/api/v1/users/search/', {
    params: { query: { q } },
  });
  if (error || !data) throw toApiError(response.status, error);
  return data as UserSearchResult[];
}

/** Invite un utilisateur dans une équipe avec un rôle. */
export async function inviteMember(
  teamId: string,
  userId: string,
  role: Schemas['InviteMemberRoleEnum'],
): Promise<void> {
  const { error, response } = await api.POST('/api/v1/teams/{team_id}/members/', {
    params: { path: { team_id: teamId } },
    body: { user_id: userId, role },
  });
  if (error) throw toApiError(response.status, error);
}

/** Accepte l'adhésion en attente de l'utilisateur courant. */
export async function acceptMembership(teamId: string): Promise<void> {
  const { error, response } = await api.POST('/api/v1/teams/{team_id}/members/accept/', {
    params: { path: { team_id: teamId } },
  });
  if (error) throw toApiError(response.status, error);
}

/** Retire un membre d'une équipe (propriétaire uniquement). */
export async function removeMember(teamId: string, userId: string): Promise<void> {
  const { error, response } = await api.DELETE('/api/v1/teams/{team_id}/members/{user_id}/', {
    params: { path: { team_id: teamId, user_id: userId } },
  });
  if (error) throw toApiError(response.status, error);
}