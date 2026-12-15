/**
 * F07 — sportifs autorisés : propre profil + partages actifs, agrégés sur
 * plusieurs pages (miroir du frontend `useAuthorizedAthletes`). Alimente le
 * sélecteur d'athlète actif, la bannière « vous consultez… » et la validation
 * de l'athlète persisté.
 */

import { useQuery } from '@tanstack/react-query';

import { api, toApiError } from '@/api/client';
import { queryKeys } from '@/api/queryKeys';
import type { components } from '@/api/schema';

type AthleteProfile = components['schemas']['AthleteProfile'];

/** Taille de page demandée au backend (max 200) : le nombre d'athlètes autorisés est petit. */
const PAGE_SIZE = 200;
/** Plafond de sécurité : ne pas suivre `next` indéfiniment si le backend répond mal. */
const MAX_PAGES = 5;

export function useAuthorizedAthletes() {
  return useQuery({
    queryKey: queryKeys.athletesAuthorized,
    queryFn: async (): Promise<AthleteProfile[]> => {
      const athletes: AthleteProfile[] = [];
      let page = 1;
      for (;;) {
        const { data, error, response } = await api.GET('/api/v1/athletes/', {
          params: { query: { page, page_size: PAGE_SIZE } },
        });
        if (error) throw toApiError(response.status, error);
        athletes.push(...((data?.results ?? []) as AthleteProfile[]));
        if (!data?.next || page >= MAX_PAGES) break;
        page += 1;
      }
      return athletes;
    },
  });
}

/**
 * Profil « à soi » dans la liste des autorisés : le seul dont l'email est
 * renseigné ET correspond au compte connecté (miroir de `useMyAthlete`).
 */
export function findOwnProfile(
  athletes: readonly AthleteProfile[],
  email: string | null | undefined,
): AthleteProfile | undefined {
  if (!email) return undefined;
  return athletes.find((athlete) => athlete.email === email);
}