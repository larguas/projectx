import Constants from 'expo-constants';
import { Platform } from 'react-native';

/**
 * Accès typé à la configuration (équivalent de `frontend/src/lib/env.ts`).
 *
 * Les variables `EXPO_PUBLIC_*` sont publiques (exposées au bundle JS) :
 * jamais de jeton ni de secret dedans. En développement local, l'API Django
 * tourne sur http://127.0.0.1:8000 (voir `.env.example`).
 */

/** Origine de base de l'API, sans slash final (ex. `http://127.0.0.1:8000`). */
function resolveApiBaseUrl(): string {
  const fromEnv = Constants.expoConfig?.extra?.apiBaseUrl as string | undefined;
  const raw = process.env.EXPO_PUBLIC_API_BASE_URL ?? fromEnv ?? 'http://127.0.0.1:8000';
  return raw.replace(/\/+$/, '');
}

export const env = {
  /** Nom affiché de l'application (placeholder « EMG », comme le frontend). */
  appName: process.env.EXPO_PUBLIC_APP_NAME ?? 'EMG',
  apiBaseUrl: resolveApiBaseUrl(),
  /** Origine WebSocket déduite de l'API (http→ws, https→wss). */
  get wsBaseUrl(): string {
    const base = env.apiBaseUrl.replace(/^http/, 'ws');
    return `${base}/ws`;
  },
  /** Version du client d'acquisition (en-tête X-Client-Version, metadata blocs). */
  clientVersion: Constants.expoConfig?.version ?? '1.0.0',
  platform: Platform.OS,
} as const;