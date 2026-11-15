import { afterEach, describe, expect, it, vi } from 'vitest'

import { clearStoredRefreshToken, getStoredRefreshToken, storeRefreshToken } from './tokenStorage'

const KEY = 'emg.auth.refresh'

afterEach(() => {
  vi.restoreAllMocks()
  window.localStorage.removeItem(KEY)
})

describe('persistance du refresh token', () => {
  it('stocke, relit et efface le jeton dans localStorage', () => {
    storeRefreshToken('refresh-1')
    expect(window.localStorage.getItem(KEY)).toBe('refresh-1')
    expect(getStoredRefreshToken()).toBe('refresh-1')

    clearStoredRefreshToken()
    expect(window.localStorage.getItem(KEY)).toBeNull()
    expect(getStoredRefreshToken()).toBeNull()
  })

  it('repli mémoire quand l’écriture localStorage échoue (navigation privée)', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('Storage not available')
    })

    storeRefreshToken('memoire-seule')

    // Rien n’est persisté…
    expect(window.localStorage.getItem(KEY)).toBeNull()
    // …mais la session reste valide pour cet onglet.
    expect(getStoredRefreshToken()).toBe('memoire-seule')

    clearStoredRefreshToken()
    expect(getStoredRefreshToken()).toBeNull()
  })

  it('repli mémoire quand la lecture localStorage échoue', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('Storage not available')
    })

    storeRefreshToken('memoire-seule')
    expect(getStoredRefreshToken()).toBe('memoire-seule')
  })
})
