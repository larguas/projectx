import { http, HttpResponse } from 'msw'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { TEST_API_ORIGIN } from '@/test/api-origin'
import { server } from '@/test/server'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

/**
 * Simulation d’échec réseau : openapi-fetch capture `globalThis.fetch` à la
 * création du client, on l’enveloppe donc AVANT l’import de l’app. Le wrapper
 * délègue tout au fetch MSW sauf le refresh quand `network.down` est actif.
 */
const network = vi.hoisted(() => ({ down: false }))

const mswFetch = globalThis.fetch.bind(globalThis)
globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
  if (network.down && url.includes('/api/v1/auth/refresh/')) {
    return Promise.reject(new TypeError('Failed to fetch'))
  }
  return mswFetch(input, init)
}) as typeof fetch

const { refreshSessionTokens } = await import('@/features/authentication/refresh')
const { useSessionStore } = await import('@/features/authentication/sessionStore')
const { clearStoredRefreshToken, getStoredRefreshToken, storeRefreshToken } =
  await import('@/features/authentication/tokenStorage')

const O = TEST_API_ORIGIN

/** JWT factice dont le claim `exp` est contrôlé (signature non vérifiée côté client). */
function makeJwt(exp: number): string {
  return `eyJhbGciOiJIUzI1NiJ9.${btoa(JSON.stringify({ exp }))}.signature`
}

const now = () => Math.floor(Date.now() / 1000)

beforeEach(() => {
  useSessionStore.getState().clear()
  clearStoredRefreshToken()
})

describe('refreshSessionTokens', () => {
  it('renvoie true sans appel réseau quand le jeton d’accès est encore frais', async () => {
    let calls = 0
    server.use(
      http.post(`${O}/api/v1/auth/refresh/`, () => {
        calls += 1
        return HttpResponse.json({ access: 'a2', refresh: 'r2' })
      }),
    )
    storeRefreshToken('refresh-old')
    useSessionStore.getState().setAccessToken(makeJwt(now() + 300))

    await expect(refreshSessionTokens()).resolves.toBe(true)
    expect(calls).toBe(0)
  })

  it('rafraîchit un jeton expiré et enregistre immédiatement le nouveau refresh (rotation)', async () => {
    const freshAccess = makeJwt(now() + 300)
    server.use(
      http.post(`${O}/api/v1/auth/refresh/`, () =>
        HttpResponse.json({ access: freshAccess, refresh: 'refresh-new' }),
      ),
    )
    storeRefreshToken('refresh-old')
    useSessionStore.getState().setAccessToken(makeJwt(now() - 60))

    await expect(refreshSessionTokens(true)).resolves.toBe(true)
    expect(useSessionStore.getState().accessToken).toBe(freshAccess)
    // Le refresh tourné côté backend remplace l’ancien sans délai.
    expect(getStoredRefreshToken()).toBe('refresh-new')
  })

  it('ne déclenche qu’un seul appel pour des rafraîchissements concurrents (single-flight)', async () => {
    let calls = 0
    server.use(
      http.post(`${O}/api/v1/auth/refresh/`, () => {
        calls += 1
        return HttpResponse.json({ access: makeJwt(now() + 300), refresh: 'r2' })
      }),
    )
    storeRefreshToken('refresh-old')
    useSessionStore.getState().setAccessToken(makeJwt(now() - 60))

    const [a, b] = await Promise.all([refreshSessionTokens(true), refreshSessionTokens(true)])
    expect(a).toBe(true)
    expect(b).toBe(true)
    expect(calls).toBe(1)
  })

  it('déconnecte proprement quand le backend rejette le jeton de rafraîchissement (401)', async () => {
    server.use(
      http.post(`${O}/api/v1/auth/refresh/`, () =>
        HttpResponse.json(
          {
            error: {
              code: 'invalid_refresh_token',
              message: 'Jeton de rafraîchissement invalide.',
            },
          },
          { status: 401 },
        ),
      ),
    )
    storeRefreshToken('refresh-old')
    useSessionStore.getState().setAccessToken(makeJwt(now() - 60))

    await expect(refreshSessionTokens(true)).resolves.toBe(false)
    expect(getStoredRefreshToken()).toBeNull()
    expect(useSessionStore.getState().accessToken).toBeNull()
  })

  it('conserve la session sur échec réseau (le jeton de rafraîchissement reste valable)', async () => {
    network.down = true
    try {
      storeRefreshToken('refresh-old')
      useSessionStore.getState().setAccessToken(makeJwt(now() - 60))

      await expect(refreshSessionTokens(true)).resolves.toBe(false)
      // Pas de destruction : la prochaine tentative pourra retenter le refresh.
      expect(getStoredRefreshToken()).toBe('refresh-old')
    } finally {
      network.down = false
    }
  })
})
