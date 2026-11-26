import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider } from 'react-router'
import { authMiddleware } from '@/api/authMiddleware'
import { errorReportingMiddleware } from '@/api/errorReportingMiddleware'
import { registerMiddleware } from '@/api/client'
import { createQueryClient } from '@/api/queryClient'
import { SessionGate } from '@/features/authentication/SessionGate'
import { RealtimeProvider } from '@/features/realtime/RealtimeProvider'
import { createAppRouter } from '@/router'
import { ThemeProvider } from '@/components/theme/ThemeProvider'
import { Toaster } from '@/components/ui/sonner'
import '@/i18n'
import 'uplot/dist/uPlot.min.css'
import '@/styles/fonts.css'
import '@/styles/globals.css'
import '@/styles/charts.css'

// Intercepteurs globaux (F05) : en-tête Authorization, rafraîchissement unique et
// relance après 401, puis signalisation des erreurs (toast sur 403). S'enregistrent
// sur le client par défaut avant tout rendu.
registerMiddleware(authMiddleware)
registerMiddleware(errorReportingMiddleware)

const container = document.getElementById('root')
if (!container) throw new Error('Conteneur #root introuvable')

createRoot(container).render(
  <StrictMode>
    <ThemeProvider>
      <Toaster />
      <QueryClientProvider client={createQueryClient()}>
        {/* Restaure la session (écran sobre) avant de monter le routeur. */}
        <SessionGate>
          <RealtimeProvider>
            <RouterProvider router={createAppRouter()} />
          </RealtimeProvider>
        </SessionGate>
      </QueryClientProvider>
    </ThemeProvider>
  </StrictMode>,
)
