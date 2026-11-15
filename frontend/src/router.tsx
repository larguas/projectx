import { createBrowserRouter, type RouteObject } from 'react-router'
import { DevStatusPage } from '@/features/dev-status/DevStatusPage'
import { HomePage } from '@/pages/HomePage'
import { NotFoundPage } from '@/pages/NotFoundPage'

/** Routes de l'application. */
export const routes: RouteObject[] = [
  { path: '/', element: <HomePage /> },
  // Page d'état de dev : montée uniquement en environnement de développement ;
  // en production la route n'existe pas et retombe sur la page 404.
  ...(import.meta.env.DEV ? [{ path: '/_dev/status', element: <DevStatusPage /> }] : []),
  { path: '*', element: <NotFoundPage /> },
]

export function createAppRouter() {
  return createBrowserRouter(routes)
}
