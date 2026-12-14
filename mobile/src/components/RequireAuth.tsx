import { Redirect } from 'expo-router';

import { useAuth } from '@/auth/useAuth';

/**
 * Garde d'authentification : n'affiche `children` que si une session est
 * active. Pendant la restauration, rien (le splash couvre) ; sinon redirection
 * vers le login. Utilisée par les layouts protégés (onglets, séances, réglages).
 */
export function RequireAuth({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, isRestoring } = useAuth();

  if (isRestoring) {
    return null;
  }

  if (!isAuthenticated) {
    return <Redirect href="/(auth)/login" />;
  }

  return <>{children}</>;
}