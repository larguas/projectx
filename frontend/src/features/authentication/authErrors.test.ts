import type { FieldValues, UseFormReturn } from 'react-hook-form'
import { describe, expect, it, vi } from 'vitest'

import { ApiError } from '@/api/client'

import { attachFieldErrors, authErrorMessage } from './authErrors'

/** Formule RHF minimale : seul `setError` est utilisé par le code sous test. */
function makeForm() {
  const setError = vi.fn()
  return { form: { setError } as unknown as UseFormReturn<FieldValues>, setError }
}

describe('attachFieldErrors', () => {
  it('rattache les erreurs DRF (liste de messages) aux champs demandés', () => {
    const { form, setError } = makeForm()
    const error = new ApiError(400, {
      code: 'validation_error',
      message: 'Champ invalide.',
      details: {
        password: ['Le mot de passe doit contenir au moins 10 caractères.'],
        email: [],
      },
    })

    const attached = attachFieldErrors(form, error, ['email', 'password'])

    expect(attached).toBe(true)
    expect(setError).toHaveBeenCalledWith('password', {
      message: 'Le mot de passe doit contenir au moins 10 caractères.',
    })
    expect(setError).not.toHaveBeenCalledWith('email', expect.anything())
  })

  it('accepte aussi un détail sous forme de chaîne simple', () => {
    const { form, setError } = makeForm()
    const error = new ApiError(400, {
      code: 'validation_error',
      details: { email: 'Cet e-mail est déjà utilisé.' },
    })

    expect(attachFieldErrors(form, error, ['email'])).toBe(true)
    expect(setError).toHaveBeenCalledWith('email', { message: 'Cet e-mail est déjà utilisé.' })
  })

  it('accepte un mapping explicite « clé backend → champ formulaire »', () => {
    const { form, setError } = makeForm()
    const error = new ApiError(400, {
      code: 'validation_error',
      details: { new_password: ['Le mot de passe doit contenir au moins 10 caractères.'] },
    })

    expect(attachFieldErrors(form, error, { new_password: 'password' })).toBe(true)
    expect(setError).toHaveBeenCalledWith('password', {
      message: 'Le mot de passe doit contenir au moins 10 caractères.',
    })
  })

  it("renvoie false quand aucun champ demandé n'a d'erreur", () => {
    const { form, setError } = makeForm()
    const error = new ApiError(400, { code: 'validation_error', details: { other: ['x'] } })

    expect(attachFieldErrors(form, error, ['email', 'password'])).toBe(false)
    expect(setError).not.toHaveBeenCalled()
  })

  it('ignore un détail qui n’est ni objet ni tableau', () => {
    const { form, setError } = makeForm()
    const error = new ApiError(400, { code: 'validation_error', details: null })
    expect(attachFieldErrors(form, error, ['email'])).toBe(false)

    const scalar = new ApiError(400, { code: 'validation_error', details: 'boom' as never })
    expect(attachFieldErrors(form, scalar, ['email'])).toBe(false)
    expect(setError).not.toHaveBeenCalled()
  })
})

describe('authErrorMessage', () => {
  const messages = {
    network: 'Réseau indisponible.',
    invalidCredentials: 'Identifiants incorrects.',
    fallback: 'Une erreur est survenue.',
  }

  it('traduit l’échec réseau (statut 0)', () => {
    expect(authErrorMessage(ApiError.network(), messages)).toBe(messages.network)
  })

  it('traduit un 401 en identifiants incorrects si le message est fourni', () => {
    const error = new ApiError(401, { code: 'authentication_required' })
    expect(authErrorMessage(error, messages)).toBe(messages.invalidCredentials)
  })

  it('tombe sur le fallback sinon (401 sans message dédié, autres statuts)', () => {
    expect(
      authErrorMessage(new ApiError(401), { ...messages, invalidCredentials: undefined }),
    ).toBe(messages.fallback)
    expect(authErrorMessage(new ApiError(429, { code: 'rate_limited' }), messages)).toBe(
      messages.fallback,
    )
  })

  it('tombe sur le fallback pour une erreur non-ApiError', () => {
    expect(authErrorMessage(new Error('inattendu'), messages)).toBe(messages.fallback)
    expect(authErrorMessage(null, messages)).toBe(messages.fallback)
  })
})
