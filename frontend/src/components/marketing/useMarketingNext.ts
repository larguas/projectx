import { useSearchParams } from 'react-router'

import { safeNext } from '@/features/authentication/safeNext'

/**
 * Destination post-connexion des CTA du site vitrine (F04) :
 * `?next=…` de l'URL entrante si elle est valide, sinon `/app`.
 *
 * C'est ce qui garantit qu'une connexion depuis la vitrine mène directement
 * à l'application — jamais au site d'accueil.
 */
export function useMarketingNext(): string {
  const [searchParams] = useSearchParams()
  return safeNext(searchParams.get('next')) ?? '/app'
}

/** URL `/login` ou `/register` avec la destination post-connexion validée. */
export function marketingAuthHref(path: '/login' | '/register', next: string): string {
  return `${path}?next=${encodeURIComponent(next)}`
}
