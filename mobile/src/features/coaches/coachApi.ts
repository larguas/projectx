/**
 * Espace coach (F16) — client API et hooks.
 *
 * Pas d'endpoint d'agrégat croisé côté backend : on compose les données déjà
 * servies (annuaire des sportifs autorisés, partages actifs, synthèse mensuelle
 * par sportif) sur un petit volume — la règle F16 « agrégations client sur de
 * petits volumes ». Les clés de requête sont partagées avec le reste de l'app
 * (partages, athlètes) : aucune donnée dupliquée dans Zustand.
 */

import { useQueries, useQuery } from '@tanstack/react-query';

import { ApiError, api, toApiError } from '@/api/client';
import { queryKeys } from '@/api/queryKeys';
import { useSessionStore } from '@/auth/sessionStore';
import { listGrants, type Grant } from '@/features/sharing/sharingApi';
import { listTeams } from '@/features/teams/teamApi';
import type { components } from '@/api/schema';

type Schemas = components['schemas'];

/** Profil coach de l'utilisateur connecté. */
export type CoachProfile = Schemas['CoachProfile'];
/** Profil sportif (annuaire des sportifs autorisés). */
export type AthleteProfile = Schemas['AthleteProfile'];
/** Synthèse mensuelle d'un sportif (`GET /athletes/{id}/summary/`). */
export type AthleteSummary = Schemas['AthleteSummary'];

/**
 * Le propre profil coach : `GET /coaches/me/` est la seule source fiable du
 * rôle « coach ». Le backend renvoie :
 * - 404 (`not_found`) si le profil n'est pas encore activé ;
 * - 403 (`subscription_required`) s'il n'a pas un abonnement Coach actif.
 * Ce sont deux états stables : pas de retry sur les 4xx.
 */
export async function getMyCoachProfile(): Promise<CoachProfile> {
  const { data, error, response } = await api.GET('/api/v1/coaches/me/');
  if (error || !data) throw toApiError(response.status, error);
  return data as CoachProfile;
}

/** Le propre profil coach (état serveur partagé avec l'écran Espace coach). */
export function useMyCoachProfile() {
  return useQuery({
    queryKey: queryKeys.myCoachProfile,
    queryFn: getMyCoachProfile,
    retry: false,
  });
}

/** Corps d'activation/édition du profil coach (`CoachProfileRequest`). */
export type CoachProfileRequest = Schemas['CoachProfileRequest'];

/**
 * Activation du propre profil coach (`POST /coaches/`, corps optionnel).
 * Réponses stables : 409 `conflict` (déjà activé), 403 `subscription_required`
 * (abonnement Coach requis).
 */
export async function createCoachProfile(
  payload: CoachProfileRequest,
): Promise<CoachProfile> {
  const { data, error, response } = await api.POST('/api/v1/coaches/', { body: payload });
  if (error || !data) throw toApiError(response.status, error);
  return data as CoachProfile;
}

/**
 * Édition du profil coach par son propriétaire (`PATCH /coaches/{id}/`).
 * 404 : le profil n'existe plus → retour au mode activation.
 */
export async function updateCoachProfile(
  id: string,
  payload: CoachProfileRequest,
): Promise<CoachProfile> {
  const { data, error, response } = await api.PATCH('/api/v1/coaches/{id}/', {
    params: { path: { id } },
    body: payload,
  });
  if (error || !data) throw toApiError(response.status, error);
  return data as CoachProfile;
}

/**
 * `true` si l'utilisateur a un profil coach utilisable (état de chargement :
 * `false`). Les 404 / 403 `subscription_required` sont des états stables, pas
 * des erreurs à réessayer.
 */
export function useIsCoach(): boolean {
  const { data, error } = useMyCoachProfile();
  if (
    error instanceof ApiError &&
    (error.status === 404 || (error.status === 403 && error.code === 'subscription_required'))
  ) {
    return false;
  }
  return data !== undefined;
}

/** Une ligne du tableau de bord coach : sportif + le partage actif qui m'accorde l'accès. */
export interface FollowedAthleteRow {
  athlete: AthleteProfile;
  /** Partage actif (direct ou via équipe), jamais `null` : les lignes sans partage sont exclues. */
  grant: Grant;
}

/** Ligne + synthèse mensuelle (rms) : état de chargement/erreur par sportif. */
export interface CoachAthleteEntry {
  row: FollowedAthleteRow;
  summary: AthleteSummary | undefined;
  /** Erreur de la synthèse (l'erreur d'un sportif ne casse pas la liste). */
  summaryError: Error | null;
}

/** Synthèse mensuelle d'un sportif (metric `rms`, défauts backend). */
async function getAthleteSummary(athleteId: string): Promise<AthleteSummary> {
  const { data, error, response } = await api.GET('/api/v1/athletes/{athlete_pk}/summary/', {
    params: { path: { athlete_pk: athleteId }, query: { period: 'month', metric: 'rms' } },
  });
  if (error || !data) throw toApiError(response.status, error);
  return data as AthleteSummary;
}

/** Liste des sportifs autorisés (cache partagé avec `useMyAthlete`). */
async function fetchAuthorizedAthletes(): Promise<AthleteProfile[]> {
  const { data, error, response } = await api.GET('/api/v1/athletes/');
  if (error) throw toApiError(response.status, error);
  return (data?.results ?? []) as AthleteProfile[];
}

/**
 * Partages actifs qui m'adressent l'accès en tant que coach : bénéficiaire =
 * mon profil coach (`grantee_coach_id`) ou une de mes équipes
 * (`grantee_type === 'team'` — le backend ne retourne déjà que les partages
 * d'équipes dont je suis membre).
 */
async function fetchCoachActiveGrants(myCoachId: string): Promise<Grant[]> {
  const grants = await listGrants();
  return grants.filter(
    (grant) =>
      grant.status === 'active' &&
      (grant.grantee_type === 'team' || grant.grantee_coach_id === myCoachId),
  );
}

/**
 * Sportifs suivis par le coach : profils partagés actifs + partage associé.
 * Le propre profil est exclu : l'espace coach suit les AUTRES utilisateurs.
 *
 * Les partages « qui m'adressent l'accès » : bénéficiaire = mon profil coach
 * (`grantee_coach_id`) ou une de mes équipes (`grantee_type === 'team'` — le
 * backend ne retourne déjà que les partages d'équipes dont je suis membre).
 */
export function useCoachAthletes() {
  const user = useSessionStore((s) => s.user);
  const coachProfile = useMyCoachProfile();
  const myCoachId = coachProfile.data?.id ?? null;

  const athletesQuery = useQuery({
    queryKey: queryKeys.athletes,
    queryFn: fetchAuthorizedAthletes,
  });

  const grantsQuery = useQuery({
    queryKey: [...queryKeys.accessGrants(), 'coach-active', myCoachId ?? 'anonymous'],
    enabled: myCoachId !== null,
    queryFn: () => fetchCoachActiveGrants(myCoachId as string),
  });

  // Lignes = sportifs autorisés (hors mon profil) dont un partage actif
  // m'adresse l'accès.
  const rows: FollowedAthleteRow[] = (athletesQuery.data ?? [])
    .filter((athlete) => athlete.email !== user?.email)
    .flatMap((athlete) => {
      const grant = (grantsQuery.data ?? []).find((g) => g.athlete_id === athlete.id);
      return grant ? [{ athlete, grant }] : [];
    });

  // Synthèse mensuelle par sportif (petit volume : un coach suit peu
  // d'athlètes). Une erreur isolée ne casse pas la liste.
  const summaries = useQueries({
    queries: rows.map((row) => ({
      queryKey: ['athlete-summary', row.athlete.id, 'month', 'rms'] as const,
      queryFn: () => getAthleteSummary(row.athlete.id),
      retry: 1,
    })),
  });

  const entries: CoachAthleteEntry[] = rows.map((row, index) => {
    const query = summaries[index];
    return {
      row,
      summary: query?.data,
      summaryError: query?.error ?? null,
    };
  });

  const isLoading = athletesQuery.isPending || (myCoachId === null && coachProfile.isPending);
  const error = athletesQuery.error ?? coachProfile.error ?? grantsQuery.error ?? null;

  return { entries, isLoading, error, refetch: athletesQuery.refetch };
}

/**
 * Noms des équipes par id (regroupement du tableau de bord coach, F16).
 * Petit volume — première page uniquement, comme `listTeams` (règle F16 :
 * agrégations client sur de petits volumes).
 */
export function useTeamNames() {
  return useQuery({
    queryKey: [...queryKeys.teams, 'names'] as const,
    queryFn: async () => {
      const teams = await listTeams();
      const names = new Map<string, string>();
      for (const team of teams) names.set(team.id, team.name);
      return names;
    },
    staleTime: 5 * 60 * 1000,
  });
}

/**
 * Invitations en attente m'adressées en tant que coach (même filtre que
 * l'écran Partage : `pending` + bénéficiaire coach + pas les miens).
 */
export function useCoachPendingGrants() {
  const user = useSessionStore((s) => s.user);
  return useQuery({
    queryKey: [...queryKeys.accessGrants(), 'coach-pending'],
    queryFn: async () => {
      const grants = await listGrants();
      return grants.filter(
        (grant) =>
          grant.status === 'pending' &&
          grant.grantee_type === 'coach' &&
          grant.granted_by_id !== user?.id,
      );
    },
  });
}

/**
 * Le partage actif qui m'accorde l'accès à UN sportif (fiche athlète coach,
 * F16). Mêmes requêtes que `useCoachAthletes` (clés partagées) : aucun
 * fetch supplémentaire quand on vient du tableau de bord coach.
 */
export function useCoachGrantForAthlete(athleteId: string | null) {
  const coachProfile = useMyCoachProfile();
  const myCoachId = coachProfile.data?.id ?? null;

  const athletesQuery = useQuery({
    queryKey: queryKeys.athletes,
    queryFn: fetchAuthorizedAthletes,
  });
  const grantsQuery = useQuery({
    queryKey: [...queryKeys.accessGrants(), 'coach-active', myCoachId ?? 'anonymous'],
    enabled: myCoachId !== null,
    queryFn: () => fetchCoachActiveGrants(myCoachId as string),
  });

  const grant = (grantsQuery.data ?? []).find((g) => g.athlete_id === athleteId) ?? null;
  return {
    grant,
    isLoading: athletesQuery.isPending || (myCoachId === null && coachProfile.isPending),
    error: athletesQuery.error ?? coachProfile.error ?? grantsQuery.error ?? null,
  };
}

/** Séance terminée (ligne de liste `GET /sessions/`). */
export type SessionListItem = components['schemas']['SessionList'];

/**
 * Dernière séance terminée d'un sportif (fiche athlète coach, F16) : une
 * seule page, tri côté serveur — comme le frontend.
 */
async function fetchLatestCompletedSession(athleteId: string): Promise<SessionListItem | null> {
  const { data, error, response } = await api.GET('/api/v1/sessions/', {
    params: {
      query: {
        athlete: athleteId,
        status: 'completed',
        sort_by: 'started_at',
        order: 'desc',
        page: 1,
        page_size: 1,
      },
    },
  });
  if (error) throw toApiError(response.status, error);
  return data?.results[0] ?? null;
}

/** La dernière séance terminée d'un sportif (`null` si aucune). */
export function useLatestCompletedSession(athleteId: string | null) {
  return useQuery({
    queryKey: queryKeys.sessions({
      athlete: athleteId ?? '',
      status: 'completed',
      sort_by: 'started_at',
      order: 'desc',
      page: 1,
      page_size: 1,
    }),
    enabled: athleteId !== null,
    queryFn: () => fetchLatestCompletedSession(athleteId as string),
  });
}