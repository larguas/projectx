import { http, HttpResponse } from 'msw'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { TEST_API_ORIGIN } from '@/test/api-origin'
import { renderWithProviders } from '@/test/render'
import { server } from '@/test/server'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

const { CoachProfilePanel } = await import('./CoachProfilePanel')

const O = TEST_API_ORIGIN

const COACH = {
  id: '33333333-3333-4333-8333-333333333333',
  organization_name: 'Studio Performance',
  bio: 'Préparateur physique, spécialité force.',
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
  photo: null,
}

function meProfile404(): Response {
  return HttpResponse.json({ error: { code: 'not_found', message: 'Not found' } }, { status: 404 })
}

function renderPanel() {
  return renderWithProviders([{ path: '/app/coach/profile', element: <CoachProfilePanel /> }], {
    initialEntries: ['/app/coach/profile'],
  })
}

describe('profil coach (F07)', () => {
  it('active le profil : GET /coaches/me/ en 404 → POST, bascule en mode édition', async () => {
    let postedBody: unknown
    server.use(
      http.get(`${O}/api/v1/coaches/me/`, () => meProfile404()),
      http.post(`${O}/api/v1/coaches/`, async ({ request }) => {
        postedBody = await request.json()
        return HttpResponse.json(COACH, { status: 201 })
      }),
    )
    const user = userEvent.setup()
    renderPanel()

    expect(await screen.findByText('Activez votre profil coach')).toBeTruthy()
    await user.type(screen.getByLabelText('Structure / organisation'), 'Studio Performance')
    await user.type(screen.getByLabelText('Bio'), 'Préparateur physique, spécialité force.')
    await user.click(screen.getByRole('button', { name: 'Activer mon profil coach' }))

    expect(postedBody).toEqual({
      organization_name: 'Studio Performance',
      bio: 'Préparateur physique, spécialité force.',
    })
    // Le propre profil est repéré côté serveur (`/coaches/me/`) : plus aucune
    // persistance locale de l'identifiant.
    expect(window.localStorage.getItem('coach_profile_id')).toBeNull()
    // Bascule en mode édition avec les valeurs renvoyées par le POST.
    expect(await screen.findByText('Profil actif')).toBeTruthy()
    expect(screen.getByLabelText('Structure / organisation')).toHaveValue('Studio Performance')
    expect(screen.getByRole('button', { name: 'Enregistrer' })).toBeTruthy()
  })

  it('pré-remplit depuis GET /coaches/me/ et envoie la mise à jour (PATCH)', async () => {
    let patchedBody: unknown
    server.use(
      http.get(`${O}/api/v1/coaches/me/`, () => HttpResponse.json(COACH)),
      http.patch(`${O}/api/v1/coaches/:id/`, async ({ request }) => {
        patchedBody = await request.json()
        return HttpResponse.json(COACH)
      }),
    )
    const user = userEvent.setup()
    renderPanel()

    expect(await screen.findByText('Profil coach')).toBeTruthy()
    expect(screen.getByLabelText('Structure / organisation')).toHaveValue('Studio Performance')
    expect(screen.getByLabelText('Bio')).toHaveValue(COACH.bio as string)

    await user.clear(screen.getByLabelText('Bio'))
    await user.type(screen.getByLabelText('Bio'), 'Coach de rugby.')
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))

    await waitFor(() =>
      expect(patchedBody).toEqual({
        organization_name: 'Studio Performance',
        bio: 'Coach de rugby.',
      }),
    )
  })

  it('affiche un message dédié sur 409 (profil déjà existant)', async () => {
    server.use(
      http.get(`${O}/api/v1/coaches/me/`, () => meProfile404()),
      http.post(`${O}/api/v1/coaches/`, () =>
        HttpResponse.json({ error: { code: 'conflict', message: 'Conflict' } }, { status: 409 }),
      ),
    )
    const user = userEvent.setup()
    renderPanel()

    await screen.findByRole('button', { name: 'Activer mon profil coach' })
    await user.click(screen.getByRole('button', { name: 'Activer mon profil coach' }))

    expect(await screen.findByText('Un profil coach existe déjà pour votre compte.')).toBeTruthy()
    // Pas de fuite du message brut.
    expect(screen.queryByText(/Conflict/)).toBeNull()
  })

  it("affiche la page d'offre requise quand l'abonnement Coach est absent (403)", async () => {
    server.use(
      http.get(`${O}/api/v1/coaches/me/`, () =>
        HttpResponse.json(
          { error: { code: 'subscription_required', message: 'No subscription' } },
          { status: 403 },
        ),
      ),
    )
    renderPanel()

    expect(await screen.findByText('Offre Coach requise')).toBeTruthy()
    expect(screen.queryByText('Activez votre profil coach')).toBeNull()
    expect(screen.queryByText(/No subscription/)).toBeNull()
  })

  it('affiche un message dédié sur 403 au PATCH (subscription_required)', async () => {
    server.use(
      http.get(`${O}/api/v1/coaches/me/`, () => HttpResponse.json(COACH)),
      http.patch(`${O}/api/v1/coaches/:id/`, () =>
        HttpResponse.json(
          { error: { code: 'subscription_required', message: 'No subscription' } },
          { status: 403 },
        ),
      ),
    )
    const user = userEvent.setup()
    renderPanel()

    await screen.findByRole('button', { name: 'Enregistrer' })
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))

    expect(
      await screen.findByText(
        'Un abonnement Coach actif est requis pour utiliser votre profil coach.',
      ),
    ).toBeTruthy()
    expect(screen.queryByText(/No subscription/)).toBeNull()
  })

  it('affiche un message dédié sur 403 (propriétaire uniquement)', async () => {
    server.use(
      http.get(`${O}/api/v1/coaches/me/`, () => HttpResponse.json(COACH)),
      http.patch(`${O}/api/v1/coaches/:id/`, () =>
        HttpResponse.json(
          { error: { code: 'forbidden', message: 'Accès refusé.' } },
          { status: 403 },
        ),
      ),
    )
    const user = userEvent.setup()
    renderPanel()

    await screen.findByRole('button', { name: 'Enregistrer' })
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))

    expect(await screen.findByText('Seul le propriétaire peut modifier ce profil.')).toBeTruthy()
    expect(screen.queryByText(/Accès refusé/)).toBeNull()
  })

  it('retourne au mode activation si le profil a disparu (404 au PATCH)', async () => {
    let meRequests = 0
    server.use(
      http.get(`${O}/api/v1/coaches/me/`, () => {
        meRequests += 1
        // Première lecture : le profil existe. Après la disparition signalée
        // par le PATCH, la relance confirme le 404.
        return meRequests === 1 ? HttpResponse.json(COACH) : meProfile404()
      }),
      http.patch(`${O}/api/v1/coaches/:id/`, () =>
        HttpResponse.json({ error: { code: 'not_found', message: 'Not found' } }, { status: 404 }),
      ),
    )
    const user = userEvent.setup()
    renderPanel()

    await screen.findByRole('button', { name: 'Enregistrer' })
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))

    // Le 404 du PATCH relance GET /coaches/me/, qui confirme la disparition.
    expect(await screen.findByText('Activez votre profil coach')).toBeTruthy()
    expect(meRequests).toBeGreaterThanOrEqual(2)
    expect(screen.queryByText(/Not found/)).toBeNull()
  })

  it('affiche un état d’erreur avec « Réessayer » sur une erreur réseau / 5xx', async () => {
    server.use(http.get(`${O}/api/v1/coaches/me/`, () => new HttpResponse(null, { status: 500 })))
    renderPanel()

    expect(await screen.findByRole('button', { name: 'Réessayer' })).toBeTruthy()
    // Ni mode activation, ni message brut.
    expect(screen.queryByText('Activez votre profil coach')).toBeNull()
  })
})
