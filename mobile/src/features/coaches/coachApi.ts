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

/** Libellé d'affichage d'un athlète : `display_name` fourni par le backend, sinon ID tronqué. */
export function athleteDisplayName(athlete: {
  display_name?: string | null;
  id: string;
}): string {
  const displayName = athlete.display_name?.trim();
  if (displayName) return displayName;
  return athlete.id.slice(0, 8);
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
    queryFn: async () => {
      const { data, error, response } = await api.GET('/api/v1/athletes/');
      if (error) throw toApiError(response.status, error);
      return (data?.results ?? []) as AthleteProfile[];
    },
  });

  const grantsQuery = useQuery({
    queryKey: [...queryKeys.accessGrants(), 'coach-active', myCoachId ?? 'anonymous'],
    enabled: myCoachId !== null,
    queryFn: async () => {
      const grants = await listGrants();
      return grants.filter(
        (grant) =>
          grant.status === 'active' &&
          (grant.grantee_type === 'team' || grant.grantee_coach_id === myCoachId),
      );
    },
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