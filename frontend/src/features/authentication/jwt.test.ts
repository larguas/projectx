import { describe, expect, it } from 'vitest'

import { getJwtExp } from './jwt'

/** Construit un JWT factice (signature non vérifiée côté client). */
function fakeJwt(payload: Record<string, unknown>): string {
  const header = btoa(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))
  const body = btoa(unescape(encodeURIComponent(JSON.stringify(payload))))
  return `${header}.${body}.signature`
}

describe('getJwtExp', () => {
  it('extrait `exp` du payload', () => {
    expect(getJwtExp(fakeJwt({ exp: 1_800_000_000, sub: 'u' }))).toBe(1_800_000_000)
  })

  it('gère le base64url (caractères - et _)', () => {
    const header = btoa(JSON.stringify({ alg: 'HS256' }))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
    const body = btoa(unescape(encodeURIComponent(JSON.stringify({ exp: 1_800_000_000 })))).replace(
      /\+/g,
      '-',
    )
    expect(getJwtExp(`${header}.${body}.sig`)).toBe(1_800_000_000)
  })

  it('renvoie null pour un jeton malformé ou sans `exp`', () => {
    expect(getJwtExp('pas-un-jwt')).toBeNull()
    expect(getJwtExp('a.b.c.d')).toBeNull()
    expect(getJwtExp(fakeJwt({ sub: 'u' }))).toBeNull()
    expect(getJwtExp('a.!!!.c')).toBeNull()
  })

  it("n'accepte qu'un `exp` numérique fini", () => {
    expect(getJwtExp(fakeJwt({ exp: 'bientôt' }))).toBeNull()
    expect(getJwtExp(fakeJwt({ exp: NaN }))).toBeNull()
  })
})
