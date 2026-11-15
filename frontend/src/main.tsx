import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider } from 'react-router'
import { createQueryClient } from '@/api/queryClient'
import { createAppRouter } from '@/router'
import '@/i18n'
import 'uplot/dist/uPlot.min.css'
import '@/styles/fonts.css'
import '@/styles/globals.css'
import '@/styles/charts.css'

const container = document.getElementById('root')
if (!container) throw new Error('Conteneur #root introuvable')

createRoot(container).render(
  <StrictMode>
    <QueryClientProvider client={createQueryClient()}>
      <RouterProvider router={createAppRouter()} />
    </QueryClientProvider>
  </StrictMode>,
)
