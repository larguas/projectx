import * as SecureStore from 'expo-secure-store';

/**
 * Stockage du jeton de rafraîchissement.
 *
 * Modèle repris du frontend (`features/authentication/tokenStorage.ts`) :
 * - le jeton d'accès vit UNIQUEMENT en mémoire (jamais persisté) ;
 * - le jeton de rafraîchissement est persisté dans le trousseau système
 *   (Keychain iOS / Keystore Android via expo-secure-store) ;
 * - tout accès au stockage est protégé par try/catch (permissions refusées).
 */

const REFRESH_TOKEN_KEY = 'emg.auth.refresh';

export async function saveRefreshToken(token: string): Promise<void> {
  try {
    await SecureStore.setItemAsync(REFRESH_TOKEN_KEY, token);
  } catch {
    // Trousseau indisponible : le jeton ne sera pas restauré au prochain lancement.
  }
}

export async function loadRefreshToken(): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(REFRESH_TOKEN_KEY);
  } catch {
    return null;
  }
}

export async function clearRefreshToken(): Promise<void> {
  try {
    await SecureStore.deleteItemAsync(REFRESH_TOKEN_KEY);
  } catch {
    // Non bloquant.
  }
}