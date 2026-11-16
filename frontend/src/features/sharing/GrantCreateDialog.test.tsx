import { http, HttpResponse } from 'msw'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { TEST_API_ORIGIN } from '@/test/api-origin'
import { renderWithProviders } from '@/test/render'
import { server } from '@/test/server'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

const { GrantCreateDialog } = await import('./GrantCreateDialog')

const O = TEST_API_ORIGIN

/** Profil sportif propre : le partage ne concerne que « moi ». */
const OWN_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'

const COACH = {
  id: '44444444-4444-4444-8444-444444444444',
  organization_name: 'Studio Performance',
  bio: 'Préparateur physique.',
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
}

const TEAM = {
  id: '55555555-5555-4555-8555-555555555555',
  name: 'Équipe Démo',
  owner_id: '11111111-1111-4111-8111-111111111111',
  owner_email: 'athlete@demo.local',
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
}

function paginated(results: object[]) {
  return { count: results.length, next: null, previous: null, results }
}

/** Partage de retour (forme AccessGrant) pour les POST 201. */
const CREATED = {
  id: 'new-grant',
  athlete_id: OWN_ID,
  granted_by_id: '11111111-1111-4111-8111-111111111111',
  grantee_type: 'coach',
  grantee_coach_id: COACH.id,
  grantee_team_id: null,
  scopes: ['sessions:read'],
  status: 'pending',
  granted_at: '2026-11-01T00:00:00Z',
  revoked_at: null,
  expires_at: null,
  created_at: '2026-11-01T00:00:00Z',
}

function renderDialog(onOpenChange: () => void) {
  return renderWithProviders(
    [
      {
        path: '/',
        element: <GrantCreateDialog open onOpenChange={onOpenChange} athleteId={OWN_ID} />,
      },
    ],
    { initialEntries: ['/'] },
  )
}

describe('création d’un partage (F07)', () => {
  it('coach : sélection de l’annuaire, scopes, payload correct, fermeture', async () => {
    let postedBody: unknown
    server.use(
      http.get(`${O}/api/v1/coaches/`, () => HttpResponse.json(paginated([COACH]))),
      http.get(`${O}/api/v1/teams/`, () => HttpResponse.json(paginated([]))),
      http.post(`${O}/api/v1/access-grants/`, async ({ request }) => {
        postedBody = await request.json()
        return HttpResponse.json(CREATED, { status: 201 })
      }),
    )
    const onOpenChange = vi.fn()
    const user = userEvent.setup()
    renderDialog(onOpenChange)

    expect(await screen.findByText('Studio Performance')).toBeTruthy()
    await user.click(screen.getByRole('option', { name: 'Studio Performance' }))
    await user.click(screen.getByRole('checkbox', { name: 'Lecture des séances d’entraînement' }))
    await user.click(screen.getByRole('button', { name: 'Créer le partage' }))

    await waitFor(() =>
      expect(postedBody).toEqual({
        athlete: OWN_ID,
        grantee_type: 'coach',
        grantee_id: COACH.id,
        scopes: ['sessions:read'],
        expires_at: null,
      }),
    )
    // Le dialogue se ferme après la création.
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false))
  })

  it('équipe : onglet équipe, sélection de ma liste, payload correct', async () => {
    let postedBody: unknown
    server.use(
      http.get(`${O}/api/v1/coaches/`, () => HttpResponse.json(paginated([]))),
      http.get(`${O}/api/v1/teams/`, () => HttpResponse.json(paginated([TEAM]))),
      http.post(`${O}/api/v1/access-grants/`, async ({ request }) => {
        postedBody = await request.json()
        return HttpResponse.json(CREATED, { status: 201 })
      }),
    )
    const user = userEvent.setup()
    renderDialog(vi.fn())

    // Onglet « Équipe ».
    await user.click(await screen.findByRole('tab', { name: 'Équipe' }))
    await user.click(screen.getByRole('combobox'))
    await user.click(await screen.findByRole('option', { name: 'Équipe Démo' }))
    await user.click(screen.getByRole('checkbox', { name: 'Lecture des rapports' }))
    await user.click(screen.getByRole('button', { name: 'Créer le partage' }))

    await waitFor(() =>
      expect(postedBody).toEqual({
        athlete: OWN_ID,
        grantee_type: 'team',
        grantee_id: TEAM.id,
        scopes: ['reports:read'],
        expires_at: null,
      }),
    )
  })

  it('sans destinataire ni scope : erreurs de champ, aucun POST', async () => {
    let postCalls = 0
    server.use(
      http.get(`${O}/api/v1/coaches/`, () => HttpResponse.json(paginated([COACH]))),
      http.get(`${O}/api/v1/teams/`, () => HttpResponse.json(paginated([]))),
      http.post(`${O}/api/v1/access-grants/`, () => {
        postCalls += 1
        return HttpResponse.json(CREATED, { status: 201 })
      }),
    )
    const user = userEvent.setup()
    renderDialog(vi.fn())

    await screen.findByText('Studio Performance')
    await user.click(screen.getByRole('button', { name: 'Créer le partage' }))

    expect(await screen.findByText('Sélectionnez un destinataire.')).toBeTruthy()
    // L’indice permanent + l’erreur de champ affichent le même texte.
    expect(screen.getAllByText('Sélectionnez au moins un accès.').length).toBe(2)
    expect(postCalls).toBe(0)
  })

  it('409 : message dédié « partage déjà existant », pas de fuite brute', async () => {
    server.use(
      http.get(`${O}/api/v1/coaches/`, () => HttpResponse.json(paginated([COACH]))),
      http.get(`${O}/api/v1/teams/`, () => HttpResponse.json(paginated([]))),
      http.post(`${O}/api/v1/access-grants/`, () =>
        HttpResponse.json({ error: { code: 'conflict', message: 'Conflict' } }, { status: 409 }),
      ),
    )
    const user = userEvent.setup()
    renderDialog(vi.fn())

    await screen.findByText('Studio Performance')
    await user.click(screen.getByRole('option', { name: 'Studio Performance' }))
    await user.click(screen.getByRole('checkbox', { name: 'Lecture des séances d’entraînement' }))
    await user.click(screen.getByRole('button', { name: 'Créer le partage' }))

    expect(await screen.findByText('Un partage existe déjà avec ce destinataire.')).toBeTruthy()
    expect(screen.queryByText(/Conflict/)).toBeNull()
  })

  it('date d’expiration dans le passé : refus avant l’envoi', async () => {
    let postCalls = 0
    server.use(
      http.get(`${O}/api/v1/coaches/`, () => HttpResponse.json(paginated([COACH]))),
      http.get(`${O}/api/v1/teams/`, () => HttpResponse.json(paginated([]))),
      http.post(`${O}/api/v1/access-grants/`, () => {
        postCalls += 1
        return HttpResponse.json(CREATED, { status: 201 })
      }),
    )
    const user = userEvent.setup()
    renderDialog(vi.fn())

    await screen.findByText('Studio Performance')
    await user.click(screen.getByRole('option', { name: 'Studio Performance' }))
    await user.click(screen.getByRole('checkbox', { name: 'Lecture des séances d’entraînement' }))
    fireEvent.change(screen.getByLabelText('Date d’expiration (optionnel)'), {
      target: { value: '2026-01-01' },
    })
    await user.click(screen.getByRole('button', { name: 'Créer le partage' }))

    expect(
      await screen.findByText('La date d’expiration doit être postérieure à aujourd’hui.'),
    ).toBeTruthy()
    expect(postCalls).toBe(0)
  })
})
