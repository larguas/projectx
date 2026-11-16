import { renderHook } from '@testing-library/react'
import { act } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { useMediaQuery } from './useMediaQuery'

const QUERY = '(min-width: 640px)'

/** Stub contrôlable de matchMedia (jsdom n'en expose pas). */
function installMatchMedia(initialMatches: boolean) {
  let matches = initialMatches
  const listeners = new Set<(event: MediaQueryListEvent) => void>()
  const mediaQueryList = {
    get matches() {
      return matches
    },
    media: QUERY,
    onchange: null,
    addEventListener: (_event: string, listener: (event: MediaQueryListEvent) => void) => {
      listeners.add(listener)
    },
    removeEventListener: (_event: string, listener: (event: MediaQueryListEvent) => void) => {
      listeners.delete(listener)
    },
    dispatchEvent: () => false,
  }
  const stub = Object.assign(vi.fn().mockReturnValue(mediaQueryList), {
    setMatches(value: boolean) {
      matches = value
      listeners.forEach((listener) => listener({ matches: value } as MediaQueryListEvent))
    },
  })
  vi.stubGlobal('matchMedia', stub)
  return stub
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('useMediaQuery', () => {
  it('renvoie la valeur de la requête et suit ses changements', () => {
    const stub = installMatchMedia(false)
    const { result } = renderHook(() => useMediaQuery(QUERY))

    expect(result.current).toBe(false)

    act(() => {
      stub.setMatches(true)
    })
    expect(result.current).toBe(true)
  })

  it('sans matchMedia (jsdom), retombe sur vrai : mise en page desktop', () => {
    const { result } = renderHook(() => useMediaQuery(QUERY))
    expect(result.current).toBe(true)
  })
})
