import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, type RenderResult } from '@testing-library/react'
import { createMemoryRouter, RouterProvider, type RouteObject } from 'react-router'

interface RenderOptions {
  initialEntries?: string[]
  queryClient?: QueryClient
}

/** Rendu des tests : providers applicatifs (TanStack Query) + routeur mémoire. */
export function renderWithProviders(
  routes: RouteObject[],
  options: RenderOptions = {},
): RenderResult {
  const queryClient =
    options.queryClient ?? new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const router = createMemoryRouter(routes, { initialEntries: options.initialEntries ?? ['/'] })

  return render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
}
