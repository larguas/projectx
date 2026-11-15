import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, type RenderResult } from '@testing-library/react'
import { createMemoryRouter, RouterProvider, type RouteObject } from 'react-router'

import { ThemeProvider } from '@/components/theme/ThemeProvider'

interface RenderOptions {
  initialEntries?: string[]
  queryClient?: QueryClient
}

/**
 * Rendu des tests : mêmes providers que `main.tsx` (thème, TanStack Query) +
 * routeur mémoire. Le thème suit le système sous jsdom (clair).
 */
export function renderWithProviders(
  routes: RouteObject[],
  options: RenderOptions = {},
): RenderResult {
  const queryClient =
    options.queryClient ?? new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const router = createMemoryRouter(routes, { initialEntries: options.initialEntries ?? ['/'] })

  return render(
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </ThemeProvider>,
  )
}
