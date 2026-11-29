import { http, HttpResponse } from 'msw'
import { describe, expect, it, vi } from 'vitest'

import { TEST_API_ORIGIN } from '@/test/api-origin'
import { server } from '@/test/server'

import type { AthleteProfile } from './athleteApi'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

const { createAthlete, findOwnProfile, getAthlete, listAthletes, updateAthlete } =
  await import('./athleteApi')

const O = TEST_API_ORIGIN

/** Réponse réelle observée sur le backend de démo (propre profil vu par son propriétaire). */
const OWN_PROFILE: AthleteProfile = {
  id: 'aa7e4d13-e2e3-4120-b839-9f19863cb8d8',
  email: 'athlete@demo.local',
  // Compte de démo sans prénom/nom : le sérialiseur renvoie `None`.
  display_name: null,
  date_of_birth: '1992-05-14',
  sex: 'male',
  height_cm: 178,
  weight_kg: 72,
  dominant_side: 'right',
  sport: 'cyclisme',
  notes: '',
  created_at: '2026-11-15T08:56:09.251671Z',
  updated_at: '2026-11-15T08:56:09.251702Z',
  photo: null,
}

/** Même profil vu par un coach bénéficiaire : `email` à null. */
const SHARED_PROFILE = { ...OWN_PROFILE, email: null }

describe('athleteApi (F07)', () => {
  it('liste les sportifs visibles avec filtres', async () => {
    server.use(
      http.get(`${O}/api/v1/athletes/`, ({ request }) => {
        const url = new URL(request.url)
        expect(url.searchParams.get('page')).toBe('2')
        expect(url.searchParams.get('sport')).toBe('cyclisme')
        return HttpResponse.json({ count: 1, next: null, previous: null, results: [OWN_PROFILE] })
      }),
    )

    const page = await listAthletes(2, { sport: 'cyclisme' })

    expect(page.results[0].id).toBe(OWN_PROFILE.id)
  })

  it('charge le détail d’un profil sportif', async () => {
    server.use(
      http.get(`${O}/api/v1/athletes/:id/`, ({ request }) => {
        const url = new URL(request.url)
        expect(url.pathname).toBe(`/api/v1/athletes/${OWN_PROFILE.id}/`)
        return HttpResponse.json(SHARED_PROFILE)
      }),
    )

    const profile = await getAthlete(OWN_PROFILE.id)

    expect(profile.email).toBeNull()
  })

  it('crée le propre profil sportif (201)', async () => {
    server.use(
      http.post(`${O}/api/v1/athletes/`, async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>
        expect(body).toEqual({ date_of_birth: '1992-05-14', sport: 'cyclisme' })
        return HttpResponse.json(OWN_PROFILE, { status: 201 })
      }),
    )

    const profile = await createAthlete({ date_of_birth: '1992-05-14', sport: 'cyclisme' })

    expect(profile.id).toBe(OWN_PROFILE.id)
  })

  it('met à jour le propre profil sportif (PATCH)', async () => {
    server.use(
      http.patch(`${O}/api/v1/athletes/:id/`, async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>
        expect(body).toEqual({ weight_kg: 74 })
        return HttpResponse.json({ ...OWN_PROFILE, weight_kg: 74 })
      }),
    )

    const profile = await updateAthlete(OWN_PROFILE.id, { weight_kg: 74 })

    expect(profile.weight_kg).toBe(74)
  })

  it('propage `forbidden` (403) quand on modifie un profil non propriétaire', async () => {
    server.use(
      http.patch(`${O}/api/v1/athletes/:id/`, () =>
        HttpResponse.json(
          { error: { code: 'forbidden', message: 'Accès refusé.' } },
          { status: 403 },
        ),
      ),
    )

    await expect(updateAthlete(OWN_PROFILE.id, { weight_kg: 74 })).rejects.toMatchObject({
      status: 403,
      code: 'forbidden',
    })
  })

  describe('findOwnProfile', () => {
    it('identifie le profil dont l’email est renseigné (propriétaire)', () => {
      expect(findOwnProfile([SHARED_PROFILE, OWN_PROFILE])?.id).toBe(OWN_PROFILE.id)
    })

    it('renvoie undefined quand aucun profil n’est le sien', () => {
      expect(findOwnProfile([SHARED_PROFILE])).toBeUndefined()
    })
  })
})
