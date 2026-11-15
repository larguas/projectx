/**
 * Clés de requêtes TanStack Query, centralisées.
 * Convention : `all` pour invalider un domaine entier, puis des fabriques par ressource.
 */
export const queryKeys = {
  health: {
    all: ['health'] as const,
    detail: () => [...queryKeys.health.all, 'detail'] as const,
  },
  devStatus: {
    all: ['dev-status'] as const,
    /** Le rapport de sondage dépend du jeton fourni (endpoints protégés). */
    report: (token: string | null) =>
      [...queryKeys.devStatus.all, 'report', token ?? 'anonymous'] as const,
  },
} satisfies Record<string, unknown>
