import { describe, expect, it } from 'vitest'

import { loginUrlWithNext, safeNext } from './safeNext'

describe('safeNext', () => {
  it('accepte un chemin interne avec requête', () => {
    expect(safeNext('/app/sessions?side=left')).toBe('/app/sessions?side=left')
  })

  it('accepte une URL absolue de la même origine', () => {
    const value = `${window.location.origin}/app`
    expect(safeNext(value)).toBe('/app')
  })

  it('rejette une URL externe (redirection ouverte)', () => {
    expect(safeNext('https://evil.example/phish')).toBeNull()
    expect(safeNext('//evil.example/app')).toBeNull()
    expect(safeNext('http://other.example/')).toBeNull()
  })

  it('rejette les valeurs vides et illisibles', () => {
    expect(safeNext(null)).toBeNull()
    expect(safeNext(undefined)).toBeNull()
    expect(safeNext('')).toBeNull()
    expect(safeNext('http://[::1')).toBeNull()
  })

  it("n'accepte pas un schéma javascript", () => {
    expect(safeNext('javascript:alert(1)')).toBeNull()
  })
})

describe('loginUrlWithNext', () => {
  it('construit /login?next=… avec une destination validée et encodée', () => {
    expect(loginUrlWithNext('/app/sessions?a=b&c=d')).toBe(
      '/login?next=%2Fapp%2Fsessions%3Fa%3Db%26c%3Dd',
    )
  })

  it('tombe sur /login simple quand la destination est invalide', () => {
    expect(loginUrlWithNext('https://evil.example/')).toBe('/login')
    expect(loginUrlWithNext(null)).toBe('/login')
  })
})
