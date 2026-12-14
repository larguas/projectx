import { env } from '@/lib/env';
import type { paths } from '@/api/schema';

import { getTokenExpiryMs } from './jwt';
import { getAccessToken, useSessionStore } from './sessionStore';
import { clearRefreshToken, loadRefreshToken, saveRefreshToken } from './tokenStorage';

/**
 * Rafraîchissement du jeton d'accès (single-flight, rotation).
 *
 * - `POST /api/v1/auth/refresh/` avec le jeton de rafraîchissement persisté ;
 * - le backend rotationne le refresh : l'ancien est blacklisté, le nouveau
 *   remplace l'ancien en stockage (Keychain / Keystore) ;
 * - une seule requête de refresh à la fois (promise partagée) ;
 * - en cas de refus définitif (401, appareil révoqué) : déconnexion locale.
 */

type RefreshResponse = NonNullable<
  paths['/api/v1/auth/refresh/']['post']['responses']['200']['content']['application/json']
>;

let refreshInFlight: Promise<string | null> | null = null;

/** Échange le refresh contre une nouvelle paire de jetons. */
async function performRefresh(): Promise<string | null> {
  const refreshToken = await loadRefreshToken();
  if (!refreshToken) return null;

  try {
    const response = await fetch(`${env.apiBaseUrl}/api/v1/auth/refresh/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh: refreshToken }),
    });

    if (!response.ok) {
      // Refresh refusé (expiré, blacklisté, appareil révoqué) : déconnexion.
      await forceSignOut();
      return null;
    }

    const pair = (await response.json()) as RefreshResponse;
    await saveRefreshToken(pair.refresh);
    return pair.access;
  } catch {
    // Erreur réseau pendant le refresh : on ne déconnecte pas (le jeton
    // d'accès en mémoire reste valide jusqu'à son expiration) ; le middleware
    // du client API retentera au prochain 401.
    return null;
  }
}

/**
 * Retourne un jeton d'accès valide : celui en mémoire s'il n'est pas sur le
 * point d'expirer, sinon un refresh (single-flight). `null` si session morte.
 */
export function ensureFreshAccessToken(): Promise<string | null> {
  const current = getAccessToken();
  if (current && !isTokenStale(current)) return Promise.resolve(current);

  if (!refreshInFlight) {
    refreshInFlight = performRefresh().finally(() => {
      refreshInFlight = null;
    });
  }
  return refreshInFlight.then((token) => {
    if (token) useSessionStore.setState({ accessToken: token });
    return token;
  });
}

/** Déconnexion forcée : session locale + purge du trousseau système. */
export async function forceSignOut(): Promise<void> {
  await clearRefreshToken();
  useSessionStore.getState().signOut();
}

/** Vrai si le jeton expire dans moins de 60 s (marge du refresh proactif). */
function isTokenStale(token: string): boolean {
  const expiry = getTokenExpiryMs(token);
  if (expiry === null) return true;
  return expiry - Date.now() < 60_000;
}