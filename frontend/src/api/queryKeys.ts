/**
 * Clés de requêtes TanStack Query, centralisées.
 * Convention : `all` pour invalider un domaine entier, puis des fabriques par ressource.
 */
export const queryKeys = {
  health: {
    all: ['health'] as const,
    detail: () => [...queryKeys.health.all, 'detail'] as const,
  },
} satisfies Record<string, unknown>
