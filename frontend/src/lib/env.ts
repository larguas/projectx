/**
 * Accès typé aux variables d'environnement publiques (`VITE_*`).
 * Seules des variables publiques peuvent apparaître ici (jamais de secret).
 */
export const env = {
  /** Nom affiché de l'application (placeholder en attendant le nom définitif). */
  appName: import.meta.env.VITE_APP_NAME ?? 'EMG',
  /** Point de montage de l'API sur l'origine (ex. `/api`). */
  apiBaseUrl: import.meta.env.VITE_API_BASE_URL ?? '/api',
  /** Point de montage du WebSocket sur l'origine (ex. `/ws`). */
  wsBaseUrl: import.meta.env.VITE_WS_BASE_URL ?? '/ws',
} as const
