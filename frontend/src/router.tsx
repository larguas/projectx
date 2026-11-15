import { createBrowserRouter, type RouteObject } from 'react-router'
import { DesignDemoPage } from '@/features/design-demo/DesignDemoPage'
import { DevStatusPage } from '@/features/dev-status/DevStatusPage'
import { MarketingLayout } from '@/layouts/MarketingLayout'
import { HomePage } from '@/pages/HomePage'
import { NotFoundPage } from '@/pages/NotFoundPage'
import { ConfidentialitePage } from '@/pages/marketing/ConfidentialitePage'
import { CguPage } from '@/pages/marketing/CguPage'
import { MentionsLegalesPage } from '@/pages/marketing/MentionsLegalesPage'

/** Routes publiques du site vitrine (F04) : en-tête et pied de page partagés. */
const marketingRoutes: RouteObject[] = [
  { path: '/', element: <HomePage /> },
  { path: '/legal/mentions', element: <MentionsLegalesPage /> },
  { path: '/legal/confidentialite', element: <ConfidentialitePage /> },
  { path: '/legal/cgu', element: <CguPage /> },
]

/** Routes de l'application. */
export const routes: RouteObject[] = [
  { element: <MarketingLayout />, children: marketingRoutes },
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
