import { Suspense } from 'react'
import { Outlet } from 'react-router'

import { OfflineBanner } from '@/components/OfflineBanner'
import { PageLoading } from '@/components/PageLoading'
import { RouteErrorBoundary } from '@/components/RouteErrorBoundary'
import { Sidebar } from '@/features/app-shell/Sidebar'
import { Topbar } from '@/features/app-shell/Topbar'
import { ViewingAthleteBanner } from '@/features/app-shell/ViewingAthleteBanner'
import { UnverifiedEmailBanner } from '@/features/app-shell/UnverifiedEmailBanner'
import { DegradedBanner } from '@/features/subscriptions/DegradedBanner'
import { ConsentModal } from '@/features/privacy/ConsentModal'
import { cn } from '@/lib/utils'
import { useUiStore } from '@/stores/uiStore'

/**
 * Coque de l'application (F05) : sidebar translucide repliable sur desktop,
 * barre supérieure avec menu du compte et tiroir mobile. Le contenu de la
 * route est isolé derrière une limite d'erreur par route et chargé en différé.
 */
export function AppLayout() {
  const collapsed = useUiStore((s) => s.sidebarCollapsed)

  return (
    <div className="min-h-dvh bg-background">
      <Sidebar />
      <div
        className={cn(
          'flex min-h-dvh flex-col transition-[padding] duration-200',
          collapsed ? 'md:pl-16' : 'md:pl-64',
        )}
      >
        <Topbar />
        <ViewingAthleteBanner />
        <UnverifiedEmailBanner />
        <DegradedBanner />
        <main
          id="contenu"
          tabIndex={-1}
          className="mx-auto w-full max-w-5xl flex-1 px-4 py-6 outline-none sm:px-6 lg:px-8"
        >
          <RouteErrorBoundary>
            <Suspense fallback={<PageLoading />}>
              <Outlet />
            </Suspense>
          </RouteErrorBoundary>
        </main>
        {/* Attributions légales des illustrations (cf. docs/photo-credits.md) :
            lien visible requis par la licence Free tier de RepDB (terme 2). */}
        <footer className="px-4 pb-3 text-center text-xs text-muted-foreground sm:px-6 lg:px-8">
          <a
            href="https://repdb.co"
            target="_blank"
            rel="noopener noreferrer"
            className="underline underline-offset-2 transition-colors hover:text-foreground"
          >
            Exercise data by RepDB (repdb.co)
          </a>
        </footer>
        {/* Modale globale de consentement (F20) : jamais absente des écrans */}
        <ConsentModal />
      </div>
      <OfflineBanner />
    </div>
  )
}
