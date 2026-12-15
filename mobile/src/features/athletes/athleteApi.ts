/**
 * Profils sportifs — client API individuel (miroir du `athleteApi` frontend).
 *
 * La liste des sportifs autorisés vit dans `useAuthorizedAthletes` (cache
 * partagé) ; ce module ne sert que la lecture d'UN profil (`GET
 * /athletes/{pk}/`), consommée par la fiche athlète du coach (F16).
 */

import { useQuery } from '@tanstack/react-query';

import { api, toApiError } from '@/api/client';
import { queryKeys } from '@/api/queryKeys';
import type { components } from '@/api/schema';

type Schemas = components['schemas'];

/** Profil sportif. */
export type AthleteProfile = Schemas['AthleteProfile'];

/** Un profil sportif (`GET /athletes/{pk}/`) ; 404 si accès révoqué/inconnu. */
export async function getAthlete(athleteId: string): Promise<AthleteProfile> {
  const { data, error, response } = await api.GET('/api/v1/athletes/{id}/', {
    params: { path: { id: athleteId } },
  });
  if (error || !data) throw toApiError(response.status, error);
  return data as AthleteProfile;
}

/**
 * Le profil d'un sportif (état serveur partagé, clé `queryKeys.athlete(id)`).
 * `athleteId` null : requête désactivée (chargement de la route).
 */
export function useAthleteProfile(athleteId: string | null) {
  return useQuery({
    queryKey: queryKeys.athlete(athleteId ?? ''),
    queryFn: () => getAthlete(athleteId as string),
    enabled: athleteId != null,
  });
}