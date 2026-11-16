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
  users: {
    all: ['users'] as const,
    /** Profil de l'utilisateur connecté (`GET /users/me/`). */
    me: () => [...queryKeys.users.all, 'me'] as const,
  },
  clients: {
    all: ['clients'] as const,
    /** Clients autorisés (module PC / mobile) : liste paginée. */
    list: (page: number) => [...queryKeys.clients.all, 'list', page] as const,
  },
} satisfies Record<string, unknown>
