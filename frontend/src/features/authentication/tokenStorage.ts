/**
 * Persistance du jeton de rafraîchissement (le seul jeton stocké durablement).
 *
 * - `localStorage` en premier choix ; si l'accès échoue (navigation privée,
 *   stockage désactivé), repli en mémoire pour la durée de vie de l'onglet.
 * - Le jeton d'accès n'est JAMAIS persisté (voir `sessionStore.ts`).
 */
const REFRESH_KEY = 'emg.auth.refresh'

let memoryFallback: string | null = null

export function getStoredRefreshToken(): string | null {
  try {
    const value = window.localStorage.getItem(REFRESH_KEY)
    if (value !== null) return value
  } catch {
    // Stockage indisponible : on bascule sur le repli mémoire.
  }
  return memoryFallback
}

export function storeRefreshToken(token: string): void {
  memoryFallback = token
  try {
    window.localStorage.setItem(REFRESH_KEY, token)
  } catch {
    // Repli mémoire uniquement : la session reste valide pour cet onglet.
  }
}

export function clearStoredRefreshToken(): void {
  memoryFallback = null
  try {
    window.localStorage.removeItem(REFRESH_KEY)
  } catch {
    // Rien à faire : le repli mémoire est déjà effacé.
  }
}
