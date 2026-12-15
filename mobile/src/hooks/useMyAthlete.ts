import { useSessionStore } from '@/auth/sessionStore';
import { findOwnProfile, useAuthorizedAthletes } from '@/features/athletes/useAuthorizedAthletes';

/**
 * Résout le profil sportif « à soi » : le premier athlète autorisé dont
 * l'email correspond au compte connecté. Factorise la logique utilisée par
 * le dashboard, la progression, l'acquisition live et les écrans de suivi.
 *
 * S'appuie sur `useAuthorizedAthletes` (F07) : la liste des sportifs
 * autorisés (propre profil + partages actifs) est chargée et mise en cache
 * une seule fois pour toute l'app.
 */
export function useMyAthlete() {
  const user = useSessionStore((s) => s.user);
  const query = useAuthorizedAthletes();

  const athlete = findOwnProfile(query.data ?? [], user?.email);

  return {
    athlete,
    isLoading: query.isPending,
    isError: query.isError,
    error: query.error,
    refetch: query.refetch,
  };
}