/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Nom affiché de l'application. */
  readonly VITE_APP_NAME?: string
  /** Point de montage de l'API sur l'origine (ex. `/api`). */
  readonly VITE_API_BASE_URL?: string
  /** Point de montage du WebSocket sur l'origine (ex. `/ws`). */
  readonly VITE_WS_BASE_URL?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
