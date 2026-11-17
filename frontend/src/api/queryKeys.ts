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
  athletes: {
    all: ['athletes'] as const,
    /** Sportifs visibles (propre profil + partages actifs) : liste paginée. */
    list: (page: number) => [...queryKeys.athletes.all, 'list', page] as const,
    /** Tous les sportifs autorisés, agrégés sur plusieurs pages (sélecteur, bannière). */
    authorized: () => [...queryKeys.athletes.all, 'authorized'] as const,
    /** Détail d'un profil sportif (`GET /athletes/{id}/`). */
    detail: (id: string) => [...queryKeys.athletes.all, 'detail', id] as const,
  },
  coaches: {
    all: ['coaches'] as const,
    /** Annuaire des coachs : liste paginée. */
    list: (page: number) => [...queryKeys.coaches.all, 'list', page] as const,
    /** Profil d'un coach (`GET /coaches/{id}/`). */
    detail: (id: string) => [...queryKeys.coaches.all, 'detail', id] as const,
    /** Recherche dans l'annuaire (`GET /coaches/?organization_name=…`). */
    search: (q: string) => [...queryKeys.coaches.all, 'search', q] as const,
  },
  teams: {
    all: ['teams'] as const,
    /** Équipes auxquelles je participe : liste paginée. */
    list: (page: number) => [...queryKeys.teams.all, 'list', page] as const,
    /** Détail d'une équipe (`GET /teams/{id}/`). */
    detail: (id: string) => [...queryKeys.teams.all, 'detail', id] as const,
    /** Membres d'une équipe (`GET /teams/{team_id}/members/`). */
    members: (teamId: string) => [...queryKeys.teams.all, teamId, 'members'] as const,
  },
  grants: {
    all: ['grants'] as const,
    /** Partages accordés + partages qui me sont adressés : liste paginée. */
    list: (page: number) => [...queryKeys.grants.all, 'list', page] as const,
  },
  devices: {
    all: ['devices'] as const,
    /** Capteurs visibles (propres + partages `devices:read`) : liste paginée avec filtres (clé stable JSON). */
    list: (page: number, filters?: { device_model?: string; status?: 'active' | 'retired' }) =>
      [...queryKeys.devices.all, 'list', page, JSON.stringify(filters ?? {})] as const,
    /** Détail d'un capteur (`GET /devices/{id}/`). */
    detail: (id: string) => [...queryKeys.devices.all, 'detail', id] as const,
    /** Catalogue des modèles de capteurs, agrégé sur plusieurs pages. */
    models: () => [...queryKeys.devices.all, 'models'] as const,
  },
  muscles: {
    all: ['muscles'] as const,
    /** Catalogue muscles + groupes musculaires, agrégé sur plusieurs pages. */
    catalog: () => [...queryKeys.muscles.all, 'catalog'] as const,
  },
  exercises: {
    all: ['exercises'] as const,
    /** Bibliothèque d'exercices visibles : liste paginée avec filtres (clé stable JSON). */
    list: (
      page: number,
      filters?: {
        search?: string
        muscles__muscle_group?: string
        is_global?: boolean | null
        movement_type?: string
        is_archived?: boolean | null
      },
    ) => [...queryKeys.exercises.all, 'list', page, JSON.stringify(filters ?? {})] as const,
    /** Détail d'un exercice (`GET /exercises/{id}/`). */
    detail: (id: string) => [...queryKeys.exercises.all, 'detail', id] as const,
  },
  workouts: {
    all: ['workouts'] as const,
    /** Plans d'entraînement visibles : liste paginée. */
    list: (page: number) => [...queryKeys.workouts.all, 'list', page] as const,
    /** Détail d'un plan (`GET /workouts/{id}/`). */
    detail: (id: string) => [...queryKeys.workouts.all, 'detail', id] as const,
  },
} satisfies Record<string, unknown>
