import { http, HttpResponse } from 'msw'
import { describe, expect, it, vi } from 'vitest'

import { TEST_API_ORIGIN } from '@/test/api-origin'
import { server } from '@/test/server'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

const { createCoachProfile, getCoach, getMyCoachProfile, listCoaches, updateCoachProfile } =
  await import('./coachApi')

const O = TEST_API_ORIGIN

/** Entrée réelle observée dans l’annuaire du backend de démo. */
const COACH = {
  id: '5cfabc08-50cf-4cc6-936a-7e1428990841',
  organization_name: 'Cabinet Démo EMG',
  bio: 'Coach de démo (F02).',
  created_at: '2026-11-15T08:56:09.425958Z',
  updated_at: '2026-11-15T08:56:09.425987Z',
  photo: null,
}

describe('coachApi (F07)', () => {
  it('cherche dans l’annuaire par organisation', async () => {
    server.use(
      http.get(`${O}/api/v1/coaches/`, ({ request }) => {
        const url = new URL(request.url)
        expect(url.searchParams.get('organization_name')).toBe('Démo')
        return HttpResponse.json({ count: 1, next: null, previous: null, results: [COACH] })
      }),
    )

    const page = await listCoaches(1, { organization_name: 'Démo' })

    expect(page.results[0].id).toBe(COACH.id)
  })

  it('charge le détail d’un profil coach', async () => {
    server.use(
      http.get(`${O}/api/v1/coaches/:id/`, ({ request }) => {
        const url = new URL(request.url)
        expect(url.pathname).toBe(`/api/v1/coaches/${COACH.id}/`)
        return HttpResponse.json(COACH)
      }),
    )

    const profile = await getCoach(COACH.id)

    expect(profile.organization_name).toBe('Cabinet Démo EMG')
  })

  it('charge le propre profil coach via /coaches/me/', async () => {
    server.use(
      http.get(`${O}/api/v1/coaches/me/`, ({ request }) => {
        expect(new URL(request.url).pathname).toBe('/api/v1/coaches/me/')
        return HttpResponse.json(COACH)
      }),
    )

    const profile = await getMyCoachProfile()

    expect(profile.id).toBe(COACH.id)
  })

  it('propage `not_found` (404) si le propre profil n’est pas activé', async () => {
    server.use(
      http.get(`${O}/api/v1/coaches/me/`, () =>
        HttpResponse.json(
          { error: { code: 'not_found', message: 'Profil coach non activé.' } },
          { status: 404 },
        ),
      ),
    )

    await expect(getMyCoachProfile()).rejects.toMatchObject({ status: 404, code: 'not_found' })
  })

  it('crée le propre profil coach (corps optionnel)', async () => {
    server.use(http.post(`${O}/api/v1/coaches/`, () => HttpResponse.json(COACH, { status: 201 })))

    const profile = await createCoachProfile({ organization_name: 'Cabinet Démo EMG' })

    expect(profile.id).toBe(COACH.id)
  })

  it('propage `conflict` (409) si le profil existe déjà', async () => {
    server.use(
      http.post(`${O}/api/v1/coaches/`, () =>
        HttpResponse.json(
          { error: { code: 'conflict', message: 'Profil coach déjà créé.' } },
          { status: 409 },
        ),
      ),
    )

    await expect(createCoachProfile()).rejects.toMatchObject({ status: 409, code: 'conflict' })
  })

  it('met à jour le propre profil coach (propriétaire)', async () => {
    server.use(
      http.patch(`${O}/api/v1/coaches/:id/`, async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>
        expect(body).toEqual({ bio: 'Nouvelle bio.' })
        return HttpResponse.json({ ...COACH, bio: 'Nouvelle bio.' })
      }),
    )

    const profile = await updateCoachProfile(COACH.id, { bio: 'Nouvelle bio.' })

    expect(profile.bio).toBe('Nouvelle bio.')
  })

  it('propage `forbidden` (403) sur un profil non propriétaire', async () => {
    server.use(
      http.patch(`${O}/api/v1/coaches/:id/`, () =>
        HttpResponse.json(
          { error: { code: 'forbidden', message: 'Accès refusé.' } },
          { status: 403 },
        ),
      ),
    )

    await expect(updateCoachProfile(COACH.id, { bio: 'x' })).rejects.toMatchObject({
      status: 403,
      code: 'forbidden',
    })
  })
})
