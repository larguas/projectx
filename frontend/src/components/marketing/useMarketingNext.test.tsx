import { renderHook } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import type { ReactNode } from 'react'

import { marketingAuthHref, useMarketingNext } from './useMarketingNext'

function wrapper(initialEntry: string) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return <MemoryRouter initialEntries={[initialEntry]}>{children}</MemoryRouter>
  }
}

describe('marketingAuthHref', () => {
  it('encode la destination et construit l’URL /login et /register', () => {
    expect(marketingAuthHref('/login', '/app/sessions?a=b&c=d')).toBe(
      '/login?next=%2Fapp%2Fsessions%3Fa%3Db%26c%3Dd',
    )
    expect(marketingAuthHref('/register', '/app/account/billing')).toBe(
      '/register?next=%2Fapp%2Faccount%2Fbilling',
    )
  })
})

describe('useMarketingNext', () => {
  it('utilise le next validé de l’URL entrante', () => {
    const { result } = renderHook(() => useMarketingNext(), {
      wrapper: wrapper('/?next=%2Fapp%2Fsessions%3Fa%3Db'),
    })
    expect(result.current).toBe('/app/sessions?a=b')
  })

  it('retombe sur /app sans paramètre', () => {
    const { result } = renderHook(() => useMarketingNext(), { wrapper: wrapper('/') })
    expect(result.current).toBe('/app')
  })

  it('rejette un next externe et retombe sur /app', () => {
    const { result } = renderHook(() => useMarketingNext(), {
      wrapper: wrapper('/?next=https%3A%2F%2Fevil.example%2Fphish'),
    })
    expect(result.current).toBe('/app')
  })
})
