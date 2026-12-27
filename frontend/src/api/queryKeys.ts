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
    /** Recherche d'utilisateurs pour les invitations (`GET /users/search/?q=…`), `q` déjà trimmé. */
    search: (q: string) => [...queryKeys.users.all, 'search', q] as const,
  },
  clients: {
    all: ['clients'] as const,
    /** Clients autorisés (module PC / mobile) : liste paginée. */
    list: (page: number) => [...queryKeys.clients.all, 'list', page] as const,
  },
  deviceClient: {
    all: ['device-client'] as const,
    /** Identité du client demandant l'accès avant approbation (page `/activate`). */
    info: (userCode: string) => [...queryKeys.deviceClient.all, 'info', userCode] as const,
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
    /** Le propre profil coach (`GET /coaches/me/`). */
    me: () => [...queryKeys.coaches.all, 'me'] as const,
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
    /** Capteurs visibles, agrégés sur plusieurs pages (options de formulaires). */
    catalog: () => [...queryKeys.devices.all, 'catalog'] as const,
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
        body_part?: string
        equipment?: string
        category?: string
      },
    ) => [...queryKeys.exercises.all, 'list', page, JSON.stringify(filters ?? {})] as const,
    /**
     * Recherche paginée de la bibliothèque (picker du constructeur
     * d'entraînement) : `useInfiniteQuery` — TanStack Query ajoute les pages à
     * la clé lui-même, la clé de base reste donc stable (filtres JSON).
     */
    search: (filters?: ExercisePickerFilters) =>
      [...queryKeys.exercises.all, 'search', JSON.stringify(filters ?? {})] as const,
    /**
     * Facettes de la bibliothèque (filtres du picker) : taxonomie partagée qui
     * change rarement — clé stable, `staleTime` long côté requête.
     */
    facets: () => [...queryKeys.exercises.all, 'facets'] as const,
    /** Détail d'un exercice (`GET /exercises/{id}/`). */
    detail: (id: string) => [...queryKeys.exercises.all, 'detail', id] as const,
    /** Bibliothèque non archivée, agrégée sur plusieurs pages (options de formulaires). */
    library: () => [...queryKeys.exercises.all, 'library'] as const,
    /** Bibliothèque de photos d'exercices (picker du formulaire), filtrée par recherche — clé stable. */
    imageLibrary: (search?: string) =>
      [...queryKeys.exercises.all, 'image-library', search ?? ''] as const,
  },
  workouts: {
    all: ['workouts'] as const,
    /** Plans d'entraînement visibles : liste paginée. */
    list: (page: number) => [...queryKeys.workouts.all, 'list', page] as const,
    /** Plans visibles, agrégés sur plusieurs pages (options de formulaires). */
    catalog: () => [...queryKeys.workouts.all, 'catalog'] as const,
    /** Détail d'un plan (`GET /workouts/{id}/`). */
    detail: (id: string) => [...queryKeys.workouts.all, 'detail', id] as const,
  },
  setups: {
    all: ['setups'] as const,
    /** Versions courantes des setups d'un sportif (`GET /athletes/{id}/setups/current/`). */
    currentList: (athleteId: string, page: number) =>
      [...queryKeys.setups.all, 'current', athleteId, page] as const,
    /** Versions courantes d'un sportif, agrégées (options du formulaire de séance). */
    currentCatalog: (athleteId: string) =>
      [...queryKeys.setups.all, 'current-catalog', athleteId] as const,
    /** Détail d'une version de setup (`GET /setups/{id}/`). */
    detail: (id: string) => [...queryKeys.setups.all, 'detail', id] as const,
    /** Lignée d'un setup : chaîne des versions via `parent` (dérivée côté client). */
    lineage: (id: string) => [...queryKeys.setups.all, 'lineage', id] as const,
    /** Comparabilité de deux setups (`GET /setups/compare/?a=&b=`). */
    compare: (a: string, b: string) => [...queryKeys.setups.all, 'compare', a, b] as const,
  },
  calibrations: {
    all: ['calibrations'] as const,
    /** Calibrations d'un sportif (`GET /athletes/{id}/calibrations/`), avec filtres optionnels. */
    list: (athleteId: string, page: number, filters?: CalibrationListFilters) =>
      [...queryKeys.calibrations.all, 'list', athleteId, page, filters ?? {}] as const,
  },
  subscriptions: {
    all: ['subscriptions'] as const,
    /** Offres tarifaires publiques (`GET /plans/`). */
    plans: () => [...queryKeys.subscriptions.all, 'plans'] as const,
    /** Droits effectifs de l'utilisateur connecté (`GET /subscriptions/me/`). */
    me: () => [...queryKeys.subscriptions.all, 'me'] as const,
  },
  notifications: {
    all: ['notifications'] as const,
    /** Liste paginée des notifications de l'utilisateur courant (`GET /notifications/`). */
    list: (page: number) => [...queryKeys.notifications.all, 'list', page] as const,
    /** Compteur de notifications non lues (`GET /notifications/unread-count/`). */
    unreadCount: () => [...queryKeys.notifications.all, 'unread-count'] as const,
  },
  bodyWeight: {
    all: ['body-weight'] as const,
    /**
     * Pesées d'un sportif (`GET /athletes/{id}/body-weight/`), liste paginée
     * avec filtres de période (clé stable JSON). Le suivi pondéral reste
     * court : une page courte suffit à l'historique.
     */
    list: (athleteId: string, page: number, filters?: BodyWeightListFilters) =>
      [
        ...queryKeys.bodyWeight.all,
        'list',
        athleteId,
        page,
        JSON.stringify(filters ?? {}),
      ] as const,
    /** Plan de suivi d'un sportif (`GET /athletes/{id}/body-weight/plan/`). */
    plan: (athleteId: string) => [...queryKeys.bodyWeight.all, 'plan', athleteId] as const,
    /**
     * Progression pondérale d'un sportif (`GET /athletes/{id}/body-weight/progress/`) :
     * points, tendance, écart à l'objectif et état du check-in, calculés côté serveur.
     */
    progress: (athleteId: string) => [...queryKeys.bodyWeight.all, 'progress', athleteId] as const,
  },
  bodyMeasurements: {
    all: ['body-measurements'] as const,
    /**
     * Séances de mensurations d'un sportif (`GET /athletes/{id}/body-measurements/`),
     * liste paginée avec filtres de période (clé stable JSON).
     */
    list: (athleteId: string, page: number, filters?: MeasurementListFilters) =>
      [
        ...queryKeys.bodyMeasurements.all,
        'list',
        athleteId,
        page,
        JSON.stringify(filters ?? {}),
      ] as const,
    /**
     * Catalogue des points de mesure (`GET /athletes/{id}/body-measurements/sites/`) :
     * données statiques du serveur — une entrée par sportif (le backend exige un
     * profil propriétaire), clé stable.
     */
    sites: (athleteId: string) => [...queryKeys.bodyMeasurements.all, 'sites', athleteId] as const,
    /**
     * Suivi des mensurations (`GET /athletes/{id}/body-measurements/progress/`) :
     * séries par point, dernière valeur, écart et compteur, calculés côté serveur.
     */
    progress: (athleteId: string) =>
      [...queryKeys.bodyMeasurements.all, 'progress', athleteId] as const,
  },
  sessions: {
    ingestion: (id: string) => ['sessions', 'ingestion', id] as const,
    all: ['sessions'] as const,
    /** Séances visibles : liste paginée avec filtres (clé stable JSON). */
    list: (page: number, filters?: SessionListFilters) =>
      [...queryKeys.sessions.all, 'list', page, JSON.stringify(filters ?? {})] as const,
    /** Détail d'une séance (`GET /sessions/{id}/`). */
    detail: (id: string) => [...queryKeys.sessions.all, 'detail', id] as const,
    /**
     * Annotations d'une séance : `useInfiniteQuery` trié par `offset_ms`
     * (TanStack Query ajoute les pages à la clé lui-même).
     */
    annotations: (sessionId: string) =>
      [...queryKeys.sessions.all, sessionId, 'annotations'] as const,
    /** Placement de la dernière séance d'un sportif (`GET /athletes/{id}/sessions/suggested-setup/`). */
    suggestedSetup: (athleteId: string) =>
      [...queryKeys.sessions.all, 'suggested-setup', athleteId] as const,
    /**
     * Séance guidée : plan résolu (`GET /sessions/{id}/workout-plan/`),
     * journaux de séries (`GET /sessions/{id}/set-logs/`) et récapitulatif
     * « déclaré vs fait » (`GET /sessions/{id}/workout-summary/`). Invalidées
     * ensemble après chaque validation de série.
     */
    workoutPlan: (id: string) => [...queryKeys.sessions.all, id, 'workout-plan'] as const,
    setLogs: (id: string) => [...queryKeys.sessions.all, id, 'set-logs'] as const,
    workoutSummary: (id: string) => [...queryKeys.sessions.all, id, 'workout-summary'] as const,
  },
  imports: {
    all: ['imports'] as const,
    /** Spécification du format CSV v1 (`GET /imports/format/`). */
    format: () => [...queryKeys.imports.all, 'format'] as const,
    /** Détail d'un job d'import pour le suivi (`GET /imports/{id}/`). */
    detail: (id: string) => [...queryKeys.imports.all, 'detail', id] as const,
  },
  privacy: {
    all: ['privacy'] as const,
    /** Journal d'accès : liste paginée avec filtres (clé stable JSON). */
    audit: {
      list: (filters: {
        page: number
        actor?: string
        action?: string
        from?: string
        to?: string
        sort_by?: 'action' | 'created_at' | 'target_type'
        order?: 'asc' | 'desc'
        page_size?: number
      }) => [...queryKeys.privacy.all, 'audit', filters.page, JSON.stringify(filters)] as const,
    },
    /** Détail d'un job d'export (`GET /privacy/export/{id}/`). */
    export: {
      detail: (id: string) => [...queryKeys.privacy.all, 'export', 'detail', id] as const,
    },
    /** Consentements (`GET /privacy/consents/`). */
    consents: () => [...queryKeys.privacy.all, 'consents'] as const,
  },
  reports: {
    all: ['reports'] as const,
    /** Rapports d'un sportif : liste paginée (`GET /reports/?athlete_id=…`). */
    list: (athleteId: string | null, page: number) =>
      [...queryKeys.reports.all, 'list', athleteId ?? 'none', page] as const,
    /** Détail d'un rapport pour le suivi et le téléchargement (`GET /reports/{id}/`). */
    detail: (id: string) => [...queryKeys.reports.all, 'detail', id] as const,
  },
  placementGuides: {
    all: ['placement-guides'] as const,
    /** Guide de placement d'un muscle (`GET /muscles/{id}/placement-guide/`). */
    byMuscle: (muscleId: string) => [...queryKeys.placementGuides.all, 'muscle', muscleId] as const,
  },
  analytics: {
    all: ['analytics'] as const,
    /**
     * Run courant d'une séance (`GET /sessions/{id}/analytics/`, dernier run réussi ou
     * `?run=<id>`).
     */
    current: (sessionId: string, runId?: string) =>
      [...queryKeys.analytics.all, sessionId, 'current', runId ?? 'latest'] as const,
    /** Historique des runs (`GET /sessions/{id}/analytics/runs/`). */
    runs: (sessionId: string) => [...queryKeys.analytics.all, sessionId, 'runs'] as const,
  },
  signals: {
    all: ['signals'] as const,
    /**
     * Séries décimées d'une fenêtre (`GET /sessions/{id}/signals/?start=&end=&max_points=`).
     * Une seule requête par fenêtre/résolution : l'endpoint renvoie tous les canaux
     * de la séance en une fois (le paramètre `channel` n'est pas utilisé), le cache
     * est donc clé par fenêtre + résolution, pas par canal.
     */
    window: (sessionId: string, startS: number, endS: number, maxPoints: number) =>
      [...queryKeys.signals.all, sessionId, 'window', startS, endS, maxPoints] as const,
  },
  comparison: {
    all: ['comparison'] as const,
    /** Séances terminées de l'athlète consulté (sélecteur de comparaison, une seule page). */
    sessions: (athleteId: string | null) =>
      [...queryKeys.comparison.all, 'sessions', athleteId ?? 'none'] as const,
    /** Comparabilité de deux séances (`GET /athletes/{id}/comparability/?a=&b=`). */
    comparability: (athleteId: string | null, a: string | null, b: string | null) =>
      [
        ...queryKeys.comparison.all,
        'comparability',
        athleteId ?? 'none',
        a ?? 'none',
        b ?? 'none',
      ] as const,
    /** Progression (`GET /athletes/{id}/progress/`), filtres sérialisés en clé stable JSON. */
    progress: (athleteId: string | null, filters?: ComparisonProgressFilters) =>
      [
        ...queryKeys.comparison.all,
        'progress',
        athleteId ?? 'none',
        JSON.stringify(filters ?? {}),
      ] as const,
    /** Équilibre G/D (`GET /athletes/{id}/balance/`), filtres sérialisés en clé stable JSON. */
    balance: (athleteId: string | null, filters?: ComparisonBalanceFilters) =>
      [
        ...queryKeys.comparison.all,
        'balance',
        athleteId ?? 'none',
        JSON.stringify(filters ?? {}),
      ] as const,
  },
  insights: {
    all: ['insights'] as const,
    /** Insights structurés d'une séance (`GET /sessions/{id}/insights/`, feature 12). */
    session: (sessionId: string) => [...queryKeys.insights.all, sessionId] as const,
  },
  assistant: {
    all: ['assistant'] as const,
    /**
     * Statut de l'assistant structuré (`GET /assistant/`) : 404 = fonctionnalité
     * absente. La question elle-même est une mutation (pas de cache à maintenir).
     */
    status: () => [...queryKeys.assistant.all, 'status'] as const,
  },
  coachAi: {
    all: ['coach-ai'] as const,
    /** Statut du Coach IA (`GET /coach-ai/status/`) : configuré, consentement, caps. */
    status: () => [...queryKeys.coachAi.all, 'status'] as const,
    /** Écran de divulgation versionné (`GET /coach-ai/disclosure/`). */
    disclosure: () => [...queryKeys.coachAi.all, 'disclosure'] as const,
    /**
     * Conversations d'un sportif (`GET /coach-ai/conversations/?athlete=`).
     * `null` = aucune cible résolue (requête désactivée).
     */
    conversations: (athleteId: string | null) =>
      [...queryKeys.coachAi.all, 'conversations', athleteId ?? 'none'] as const,
    /** Messages d'une conversation (`GET /coach-ai/conversations/{id}/`). */
    conversation: (conversationId: string | null) =>
      [...queryKeys.coachAi.all, 'conversation', conversationId ?? 'none'] as const,
    /**
     * Polling d'un travail (`GET /coach-ai/jobs/{id}/`) : le hook ne rafraîchit
     * que tant que l'état est `queued`/`running` (voir `hooks.ts`).
     */
    job: (jobId: string | null) => [...queryKeys.coachAi.all, 'job', jobId ?? 'none'] as const,
    /** Détail d'une proposition (`GET /coach-ai/proposals/{id}/`). */
    proposal: (proposalId: string | null) =>
      [...queryKeys.coachAi.all, 'proposal', proposalId ?? 'none'] as const,
  },
  dashboard: {
    all: ['dashboard'] as const,
    /**
     * Synthèse de l'athlète consulté (`GET /athletes/{id}/summary/?period=&metric=&zone=`) ;
     * `null` = aucun profil visible (requête désactivée). Le bloc `sessions` est
     * indépendant de `period`/`metric`, seul le bloc `trend` varie avec ces deux
     * paramètres et avec la zone ciblée.
     */
    summary: (athleteId: string | null, period: string, metric: string, zone?: string | null) =>
      [
        ...queryKeys.dashboard.all,
        'summary',
        athleteId ?? 'none',
        period,
        metric,
        zone ?? 'all',
      ] as const,
    /** Dernières séances de l'athlète consulté (liste compacte, une seule page). */
    sessions: (athleteId: string | null) =>
      [...queryKeys.dashboard.all, 'sessions', athleteId ?? 'none'] as const,
  },
} satisfies Record<string, unknown>

/**
 * Filtres de recherche du picker d'exercices (paramètres réels de
 * `GET /exercises/`) : recherche texte + taxonomie catalogue. Clé de base de
 * l'`useInfiniteQuery` du picker (les pages sont ajoutées par TanStack Query).
 */
export interface ExercisePickerFilters {
  search?: string
  body_part?: string
  equipment?: string
  category?: string
  is_archived?: boolean | null
}

/** Filtres de la liste des calibrations (paramètres réels de `GET /athletes/{id}/calibrations/`). */
export interface CalibrationListFilters {
  /** UUID d'une version de setup. */
  setup?: string
  /** `mvc` ou `rest_baseline`. */
  type?: 'mvc' | 'rest_baseline'
  /** Non invalidée et non expirée. */
  applicable?: boolean
}

/** Filtres de progression (paramètres réels de `GET /athletes/{id}/progress/`). */
export interface ComparisonProgressFilters {
  /** Indicateur suivi, id backend (`rms`, `mean_freq`, …). */
  metric?: string
  /** UUID d'exercice filtrant. */
  exercise?: string
  /** Borne basse de période (date ISO). */
  from?: string
  /** Borne haute de période (date ISO). */
  to?: string
}

/** Filtres d'équilibre G/D (paramètres réels de `GET /athletes/{id}/balance/`). */
export interface ComparisonBalanceFilters {
  /** Indicateur suivi, id backend (`rms`, `mean_freq`, …). */
  metric?: string
  /** Code d'un groupe musculaire filtrant. */
  group?: string
  /** Borne basse de période (date ISO). */
  from?: string
  /** Borne haute de période (date ISO). */
  to?: string
}

/** Filtres de la liste des pesées (paramètres réels de `GET /athletes/{id}/body-weight/`). */
export interface BodyWeightListFilters {
  /** Première date de pesée incluse (ISO AAAA-MM-JJ). */
  from?: string
  /** Dernière date de pesée incluse (ISO AAAA-MM-JJ). */
  to?: string
}

/** Filtres de la liste des séances de mensurations (`GET /athletes/{id}/body-measurements/`). */
export interface MeasurementListFilters {
  /** Première date de séance incluse (ISO AAAA-MM-JJ). */
  from?: string
  /** Dernière date de séance incluse (ISO AAAA-MM-JJ). */
  to?: string
}

/** Filtres de la liste des séances (paramètres réels de `GET /sessions/`). */
export interface SessionListFilters {
  athlete?: string
  created_at_from?: string
  created_at_to?: string
  device?: string
  exercise?: string
  session_type?: 'calibration' | 'test' | 'training'
  /** `false` = « placement non déclaré ». */
  setup_declared?: boolean
  status?: 'cancelled' | 'completed' | 'created' | 'failed' | 'recording'
  /** Champ de tri ; sans lui, l'ordre par défaut du backend est conservé. */
  sort_by?: 'created_at' | 'ended_at' | 'session_type' | 'source' | 'started_at' | 'status'
  order?: 'asc' | 'desc'
  /** Nombre de résultats par page (le tableau de bord demande ≤ 50 en une seule page). */
  page_size?: number
}
