/**
 * Lecture des claims d'un JWT côté client.
 * La signature n'est PAS vérifiée ici : le jeton est déjà signé par le backend,
 * on n'en extrait que `exp` pour anticiper le rafraîchissement avant expiration.
 */
export function getJwtExp(token: string): number | null {
  const parts = token.split('.')
  if (parts.length !== 3) return null
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/')
    const payload: unknown = JSON.parse(atob(base64))
    const exp = (payload as { exp?: unknown }).exp
    return typeof exp === 'number' && Number.isFinite(exp) ? exp : null
  } catch {
    return null
  }
}
