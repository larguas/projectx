import { createBrowserRouter, type RouteObject } from 'react-router'
import { DesignDemoPage } from '@/features/design-demo/DesignDemoPage'
import { DevStatusPage } from '@/features/dev-status/DevStatusPage'
import { HomePage } from '@/pages/HomePage'
import { NotFoundPage } from '@/pages/NotFoundPage'

/** Routes de l'application. */
export const routes: RouteObject[] = [
  { path: '/', element: <HomePage /> },
  // Pages de dev : montées uniquement en environnement de développement ;
  // en production les routes n'existent pas et retombent sur la page 404.
  ...(import.meta.env.DEV
    ? [
        { path: '/_dev/status', element: <DevStatusPage /> },
        { path: '/_dev/design', element: <DesignDemoPage /> },
      ]
    : []),
  { path: '*', element: <NotFoundPage /> },
]

export function createAppRouter() {
  return createBrowserRouter(routes)
}
