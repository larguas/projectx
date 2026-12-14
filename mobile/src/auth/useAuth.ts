import { useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';

import { logout as apiLogout } from '@/api/client';
import { useSessionStore } from './sessionStore';

/**
 * Hook d'accès à la session d'authentification (miroir du `useAuth.ts`
 * frontend) : état + déconnexion.
 */
export function useAuth() {
  const status = useSessionStore((s) => s.status);
  const user = useSessionStore((s) => s.user);
  const queryClient = useQueryClient();

  const signOut = useCallback(async () => {
    await apiLogout();
    // Purge complète du cache serveur : la session suivante ne doit voir
    // aucune donnée de la précédente.
    queryClient.clear();
  }, [queryClient]);

  return {
    /** `restoring` au démarrage, puis `authenticated` / `unauthenticated`. */
    status,
    isAuthenticated: status === 'authenticated',
    isRestoring: status === 'restoring',
    user,
    signOut,
  };
}