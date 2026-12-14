import { api } from '@/api/client';
import { loadRefreshToken } from './tokenStorage';
import { useSessionStore } from './sessionStore';

/**
 * Restauration de session au démarrage (miroir du `SessionGate.tsx` frontend) :
 * si un jeton de rafraîchissement est persisté, on le troque contre une paire
 * fraîche puis on charge le profil. Sans jeton : session non authentifiée.
 *
 * Retourne `true` si une session valide a été restaurée.
 */
export async function restoreSession(): Promise<boolean> {
  useSessionStore.getState().beginRestore();

  const refreshToken = await loadRefreshToken();
  if (!refreshToken) {
    useSessionStore.getState().signOut();
    return false;
  }

  try {
    const { data, error } = await api.POST('/api/v1/auth/refresh/', {
      body: { refresh: refreshToken },
    });
    if (error || !data) {
      useSessionStore.getState().signOut();
      return false;
    }

    // Le refresh a rotationné : on persiste le nouveau jeton de rafraîchissement.
    const { saveRefreshToken } = await import('./tokenStorage');
    await saveRefreshToken(data.refresh);

    const me = await api.GET('/api/v1/users/me/');
    if (me.error || !me.data) {
      useSessionStore.getState().signOut();
      return false;
    }

    useSessionStore.getState().signIn(data.access, me.data);
    return true;
  } catch {
    // Réseau indisponible au démarrage : on ne déconnecte pas le trousseau
    // (le jeton reste valide), mais la session démarre déconnectée ; le
    // prochain lancement réessaiera.
    useSessionStore.getState().signOut();
    return false;
  }
}