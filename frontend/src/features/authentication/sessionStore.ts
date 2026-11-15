import { create } from 'zustand'

import type { components } from '@/api/schema'

export type SessionUser = components['schemas']['User']

interface SessionState {
  /** Jeton d'accès en mémoire uniquement (perdu au rechargement : c'est voulu). */
  accessToken: string | null
  user: SessionUser | null
  setAccessToken: (token: string | null) => void
  setUser: (user: SessionUser | null) => void
  /** Efface la session locale sans toucher au stockage persistant. */
  clear: () => void
}

/**
 * État de session client global (Zustand, non persisté).
 * Les données serveur ne vivent PAS ici : uniquement le jeton d'accès et le
 * profil courant, qui pilotent les gardes de routes et la coque.
 */
export const useSessionStore = create<SessionState>()((set) => ({
  accessToken: null,
  user: null,
  setAccessToken: (accessToken) => set({ accessToken }),
  setUser: (user) => set({ user }),
  clear: () => set({ accessToken: null, user: null }),
}))
