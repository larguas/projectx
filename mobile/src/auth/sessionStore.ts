import { create } from 'zustand';

import type { components } from '@/api/schema';

/**
 * Store de session d'authentification (miroir du `sessionStore.ts` frontend).
 *
 * - le jeton d'accès ne vit QU'en mémoire (jamais persisté) ;
 * - le profil utilisateur est mis en cache après `GET /users/me/` ;
 * - les données serveur (séances, capteurs…) ne passent JAMAIS par Zustand :
 *   elles vivent dans TanStack Query.
 */

export type UserProfile = components['schemas']['User'];

export type SessionStatus = 'restoring' | 'authenticated' | 'unauthenticated';

interface SessionState {
  status: SessionStatus;
  /** Jeton d'accès JWT — mémoire uniquement. */
  accessToken: string | null;
  /** Profil de l'utilisateur connecté. */
  user: UserProfile | null;
}

interface SessionActions {
  /** Marque la restauration de session au démarrage. */
  beginRestore: () => void;
  /** Applique une session authentifiée (connexion, inscription, restauration). */
  signIn: (accessToken: string, user: UserProfile) => void;
  /** Met à jour le profil depuis `GET /users/me/`. */
  setUser: (user: UserProfile) => void;
  /** Termine la session (déconnexion, jeton révoqué, refresh échoué). */
  signOut: () => void;
}

export const useSessionStore = create<SessionState & SessionActions>()((set) => ({
  status: 'restoring',
  accessToken: null,
  user: null,

  beginRestore: () => set({ status: 'restoring' }),

  signIn: (accessToken, user) =>
    set({ status: 'authenticated', accessToken, user }),

  setUser: (user) => set({ user }),

  signOut: () =>
    set({ status: 'unauthenticated', accessToken: null, user: null }),
}));

/** Lecture hors React du jeton courant (client API, middleware). */
export function getAccessToken(): string | null {
  return useSessionStore.getState().accessToken;
}