/**
 * Clés de requêtes TanStack Query centralisées (miroir de
 * `frontend/src/api/queryKeys.ts`) : une seule source de vérité pour
 * l'invalidation croisée.
 */

export const queryKeys = {
  /** Utilisateur courant. */
  me: ['me'] as const,

  /** Athlètes autorisés (soi + sportifs partagés). */
  athletes: ['athletes'] as const,
  /** Sportifs autorisés (propre profil + partages actifs — F07). */
  athletesAuthorized: ['athletes', 'authorized'] as const,
  athlete: (id: string) => ['athletes', id] as const,
  athleteSummary: (id: string) => ['athletes', id, 'summary'] as const,
  athleteProgress: (id: string, params?: unknown) =>
    ['athletes', id, 'progress', params] as const,
  athleteBalance: (id: string, params?: unknown) =>
    ['athletes', id, 'balance', params] as const,

  /** Séances. */
  sessions: (filters?: Record<string, unknown>) => ['sessions', filters] as const,
  session: (id: string) => ['sessions', id] as const,
  sessionChannels: (id: string) => ['sessions', id, 'channels'] as const,
  sessionDevices: (id: string) => ['sessions', id, 'devices'] as const,
  sessionAnnotations: (id: string) => ['sessions', id, 'annotations'] as const,
  sessionAnalytics: (id: string) => ['sessions', id, 'analytics'] as const,
  sessionAnalyticsRuns: (id: string) => ['sessions', id, 'analytics', 'runs'] as const,
  sessionInsights: (id: string) => ['sessions', id, 'insights'] as const,
  sessionIngestion: (id: string) => ['sessions', id, 'ingestion'] as const,
  sessionSignals: (id: string, params: Record<string, unknown>) =>
    ['sessions', id, 'signals', params] as const,
  /** Plan résolu d'une séance guidée (`GET /sessions/{id}/workout-plan/`). */
  sessionWorkoutPlan: (id: string) => ['sessions', id, 'workout-plan'] as const,
  /** Journaux de séries d'une séance guidée (invalidation après validation). */
  sessionSetLogs: (id: string) => ['sessions', id, 'set-logs'] as const,
  /** Récapitulatif « déclaré vs fait » (`GET /sessions/{id}/workout-summary/`). */
  sessionWorkoutSummary: (id: string) => ['sessions', id, 'workout-summary'] as const,
  sessionSuggestedSetup: (athleteId: string) =>
    ['athletes', athleteId, 'suggested-setup'] as const,

  /** Capteurs et exercices. */
  devices: (filters?: Record<string, unknown>) => ['devices', filters] as const,
  device: (id: string) => ['devices', id] as const,
  deviceModels: ['device-models'] as const,
  exercises: (filters?: Record<string, unknown>) => ['exercises', filters] as const,
  exercise: (id: string) => ['exercises', id] as const,
  exerciseFacets: ['exercises', 'facets'] as const,
  muscles: ['muscles'] as const,
  muscleCatalog: ['muscles', 'catalog'] as const,
  muscleGroups: ['muscle-groups'] as const,
  assistantStatus: ['assistant', 'status'] as const,

  /** Entraînements et placements. */
  workouts: ['workouts'] as const,
  /** Plans visibles : liste paginée (`GET /workouts/?page=`). */
  workoutsList: (page: number) => ['workouts', 'list', page] as const,
  workout: (id: string) => ['workouts', id] as const,
  setups: (athleteId?: string) => ['setups', athleteId] as const,
  /** Versions courantes des setups d'un sportif (`/athletes/{pk}/setups/current/`). */
  athleteSetupsCurrent: (athleteId: string) => ['athletes', athleteId, 'setups-current'] as const,
  setup: (id: string) => ['setups', id] as const,
  /** Lignée d'un setup (chaîne `parent` remontée côté client, plafond 50). */
  setupLineage: (id: string) => ['setups', id, 'lineage'] as const,
  /** Comparaison de deux versions (`/setups/compare/?a=&b=`). */
  setupsCompare: (a: string, b: string) => ['setups', 'compare', a, b] as const,
  /** Guide de placement d'un muscle (404 = pas de guide, géré en service). */
  placementGuide: (muscleId: string) => ['muscles', muscleId, 'placement-guide'] as const,
  calibrations: (athleteId: string) => ['athletes', athleteId, 'calibrations'] as const,
  /**
   * Page de calibrations d'un sportif (filtres SERVEUR dans la clé — ordre de
   * construction stable côté appelant). Le préfixe `calibrations(athleteId)`
   * couvre toutes les pages/filtres pour l'invalidation.
   */
  calibrationList: (
    athleteId: string,
    page: number,
    filters: { setup?: string; type?: string; applicable?: boolean },
  ) => ['athletes', athleteId, 'calibrations', page, filters] as const,

  /** Poids de corps et mensurations. */
  bodyWeight: (athleteId: string) => ['athletes', athleteId, 'body-weight'] as const,
  bodyWeightPlan: (athleteId: string) => ['athletes', athleteId, 'body-weight', 'plan'] as const,
  bodyWeightProgress: (athleteId: string) =>
    ['athletes', athleteId, 'body-weight', 'progress'] as const,
  bodyMeasurements: (athleteId: string) =>
    ['athletes', athleteId, 'body-measurements'] as const,
  measurementSites: (athleteId: string) =>
    ['athletes', athleteId, 'body-measurements', 'sites'] as const,
  measurementProgress: (athleteId: string, params?: unknown) =>
    ['athletes', athleteId, 'body-measurements', 'progress', params] as const,

  /** Partages, équipes, coachs. */
  accessGrants: (filters?: Record<string, unknown>) => ['access-grants', filters] as const,
  teams: ['teams'] as const,
  team: (id: string) => ['teams', id] as const,
  teamMembers: (id: string) => ['teams', id, 'members'] as const,
  coaches: ['coaches'] as const,
  myCoachProfile: ['coaches', 'me'] as const,

  /** Notifications, abonnements, confidentialité, rapports, imports. */
  notifications: (page?: number) => ['notifications', page] as const,
  unreadCount: ['notifications', 'unread-count'] as const,
  subscription: ['subscriptions', 'me'] as const,
  plans: ['plans'] as const,
  privacyAudit: (filters?: Record<string, unknown>) => ['privacy', 'audit', filters] as const,
  consents: ['privacy', 'consents'] as const,
  reports: (athleteId: string) => ['reports', athleteId] as const,
  report: (id: string) => ['reports', id] as const,
  imports: ['imports'] as const,
  importJob: (id: string) => ['imports', id] as const,
  importFormat: ['imports', 'format'] as const,

  /** Coach IA (si activé côté backend). */
  coachAi: ['coach-ai'] as const,
  coachAiStatus: ['coach-ai', 'status'] as const,
  coachAiDisclosure: ['coach-ai', 'disclosure'] as const,
  coachAiConversations: ['coach-ai', 'conversations'] as const,
  coachAiConversation: (id: string) => ['coach-ai', 'conversations', id] as const,
  coachAiJob: (id: string) => ['coach-ai', 'jobs', id] as const,
  coachAiProposal: (id: string) => ['coach-ai', 'proposals', id] as const,

  /** Protocole d'ingestion (limites, versions). */
  protocol: ['protocol'] as const,
} as const;