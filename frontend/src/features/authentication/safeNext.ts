/**
 * Validation du paramètre `next` (retour après connexion / déconnexion).
 * Seuls les chemins absoluts de la même origine sont acceptés : pas de
 * redirection vers une autre origine, pas d'URL relative ambiguë.
 */
export function safeNext(value: string | null | undefined): string | null {
  if (!value) return null
  try {
    const url = new URL(value, window.location.origin)
    if (url.origin !== window.location.origin) return null
    if (!url.pathname.startsWith('/')) return null
    return url.pathname + url.search
  } catch {
    return null
  }
}

/** Construit l'URL `/login?next=…` en validant la destination. */
export function loginUrlWithNext(value: string | null | undefined): string {
  const next = safeNext(value)
  return next ? `/login?next=${encodeURIComponent(next)}` : '/login'
}
