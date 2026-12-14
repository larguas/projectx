import { QueryClient } from '@tanstack/react-query';

import { ApiError } from './client';

/**
 * Client TanStack Query — mêmes défauts que le frontend :
 * - staleTime 30 s (les listes se rafraîchissent quand l'utilisateur revient) ;
 * - pas de réessai sur les erreurs 4xx (sauf 408/429) : ce sont des erreurs
 *   métier, pas des pannes transitoires ;
 * - 2 réessais maximum avec backoff exponentiel sur le reste.
 */
export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        gcTime: 5 * 60_000,
        retry: (failureCount, error) => {
          if (error instanceof ApiError) {
            if (error.status >= 400 && error.status < 500) {
              // 408 (timeout) et 429 (rate-limit) valent le coup d'un réessai.
              return error.status === 408 || error.status === 429
                ? failureCount < 2
                : false;
            }
          }
          return failureCount < 2;
        },
        refetchOnWindowFocus: false, // Pas de notion de focus en RN ; on se fie à staleTime.
      },
      mutations: {
        retry: false,
      },
    },
  });
}

/** Client partagé par l'application (fourni par `AppProviders`). */
export const queryClient = createQueryClient();