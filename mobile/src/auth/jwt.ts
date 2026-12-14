/**
 * Décodage minimal d'un JWT (payload seulement, sans vérification de signature :
 * c'est le serveur qui fait foi). Sert à rafraîchir le jeton d'accès de façon
 * proactive avant expiration — même approche que le frontend (`jwt.ts`).
 */

export interface JwtPayload {
  /** Expiration (secondes Unix). */
  exp?: number;
  /** Émission (secondes Unix). */
  iat?: number;
  /** Identifiant du jeton (blacklist / rotation). */
  jti?: string;
  /** Sujet : identifiant utilisateur. */
  sub?: string | number;
  [claim: string]: unknown;
}

/** Décode le payload d'un JWT ; renvoie `null` si le jeton est illisible. */
export function decodeJwt(token: string): JwtPayload | null {
  try {
    const parts = token.split('.');
    const payload = parts[1];
    if (!payload) return null;
    // base64url → base64 → UTF-8 (atob natif sur Hermes/RN 0.7x+ ; repli global).
    const base64 = payload.replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const json = typeof atob === 'function' ? atob(padded) : decodeBase64(padded);
    const decoded: unknown = JSON.parse(json);
    if (typeof decoded === 'object' && decoded !== null) return decoded as JwtPayload;
    return null;
  } catch {
    return null;
  }
}

/** Renvoie l'expiration du jeton en millisecondes Unix, ou `null`. */
export function getTokenExpiryMs(token: string): number | null {
  const payload = decodeJwt(token);
  if (payload?.exp === undefined) return null;
  return payload.exp * 1000;
}

/** Vrai si le jeton expire dans moins de `marginMs` (rafraîchissement proactif). */
export function isExpiringSoon(token: string, marginMs = 60_000, nowMs = Date.now()): boolean {
  const expiry = getTokenExpiryMs(token);
  if (expiry === null) return true; // Jeton illisible : on rafraîchit par prudence.
  return expiry - nowMs < marginMs;
}

/** Repli base64 si `atob` est absent (environnements de test). */
function decodeBase64(base64: string): string {
  const chars =
    'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let output = '';
  let buffer = 0;
  let bits = 0;
  for (const char of base64.replace(/=+$/, '')) {
    const value = chars.indexOf(char);
    if (value === -1) continue;
    buffer = (buffer << 6) | value;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      output += String.fromCharCode((buffer >> bits) & 0xff);
    }
  }
  return output;
}