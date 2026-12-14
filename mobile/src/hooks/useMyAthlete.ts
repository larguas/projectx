import { useQuery } from '@tanstack/react-query';

import { api, toApiError } from '@/api/client';
import { queryKeys } from '@/api/queryKeys';
import { useSessionStore } from '@/auth/sessionStore';
import type { components } from '@/api/schema';

type AthleteProfile = components['schemas']['AthleteProfile'];

/**
 * Résout le profil sportif « à soi » : le premier athlète autorisé dont
 * l'email correspond au compte connecté. factorise la logique utilisée par
 * le dashboard, la progression, l'acquisition live et les écrans de suivi.
 */
export function useMyAthlete() {
  const user = useSessionStore((s) => s.user);

  const query = useQuery({
    queryKey: queryKeys.athletes,
    queryFn: async () => {
      const { data, error, response } = await api.GET('/api/v1/athletes/');
      if (error) throw toApiError(response.status, error);
      return (data?.results ?? []) as AthleteProfile[];
    },
  });

  const athlete = query.data?.find((a) => a.email === user?.email);

  return {
    athlete,
    isLoading: query.isPending,
    isError: query.isError,
    error: query.error,
    refetch: query.refetch,
  };
}