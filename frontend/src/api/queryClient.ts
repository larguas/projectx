import { QueryClient } from '@tanstack/react-query'
import { ApiError } from './client'

/** Fabrique du QueryClient de l'application. */
export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        retry: (failureCount, error) => {
          // Pas de réessai sur les 4xx : une erreur client ne se corrige pas d'elle-même.
          if (error instanceof ApiError && error.status >= 400 && error.status < 500) return false
          return failureCount < 2
        },
      },
    },
  })
}
