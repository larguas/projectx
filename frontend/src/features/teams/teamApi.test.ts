import { http, HttpResponse } from 'msw'
import { describe, expect, it, vi } from 'vitest'

import { TEST_API_ORIGIN } from '@/test/api-origin'
import { server } from '@/test/server'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

const {
  addTeamMember,
  createTeam,
  deleteTeam,
  getTeam,
  listTeamMembers,
  listTeams,
  removeTeamMember,
  searchUsers,
  updateTeam,
} = await import('./teamApi')

const O = TEST_API_ORIGIN
const TEAM_ID = 'd2e5b9e0-a2a2-49ad-a533-5c9cc77208b9'
const COACH_USER_ID = '844f4712-561a-48ac-a851-c86a6977e56d'

/** Réponses réelles observées sur le backend de démo (équipe « Équipe Démo »). */
const TEAM = {
  id: TEAM_ID,
  name: 'Équipe Démo',
  owner_id: '395d3b29-d189-4ac9-80ff-3b26b2d48367',
  owner_email: 'athlete@demo.local',
  created_at: '2026-11-16T11:01:10.323592Z',
  updated_at: '2026-11-16T11:01:10.323622Z',
}

const OWNER_MEMBERSHIP = {
  id: '1ca9a420-bf70-4d20-b15f-77dd1d77d246',
  user_id: TEAM.owner_id,
  email: 'athlete@demo.local',
  role: 'owner' as const,
  status: 'active' as const,
  created_at: '2026-11-16T11:01:10.327514Z',
}

const INVITED_MEMBERSHIP = {
  id: 'fde5c8f5-6c2d-4527-b5e8-eb82db56503f',
  user_id: COACH_USER_ID,
  email: 'coach@demo.local',
  role: 'coach' as const,
  status: 'pending' as const,
  created_at: '2026-11-16T11:01:10.588696Z',
}

const INVITE_INPUT = { user_id: COACH_USER_ID, role: 'coach' as const }

describe('teamApi (F07)', () => {
  it('liste mes équipes (paginée)', async () => {
    server.use(
      http.get(`${O}/api/v1/teams/`, () =>
        HttpResponse.json({ count: 1, next: null, previous: null, results: [TEAM] }),
      ),
    )

    const page = await listTeams()

    expect(page.count).toBe(1)
    expect(page.results[0].id).toBe(TEAM_ID)
  })

  it('crée une équipe (201, le créateur devient propriétaire)', async () => {
    server.use(
      http.post(`${O}/api/v1/teams/`, async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>
        expect(body).toEqual({ name: 'Équipe Démo' })
        return HttpResponse.json(TEAM, { status: 201 })
      }),
    )

    const team = await createTeam({ name: 'Équipe Démo' })

    expect(team.id).toBe(TEAM_ID)
    expect(team.owner_email).toBe('athlete@demo.local')
  })

  it('lit le détail d’une équipe (GET /teams/{id}/)', async () => {
    server.use(
      http.get(`${O}/api/v1/teams/:id/`, ({ request }) => {
        const url = new URL(request.url)
        expect(url.pathname).toBe(`/api/v1/teams/${TEAM_ID}/`)
        return HttpResponse.json(TEAM)
      }),
    )

    await expect(getTeam(TEAM_ID)).resolves.toMatchObject({ name: 'Équipe Démo' })
  })

  it('renomme une équipe (PATCH partiel)', async () => {
    server.use(
      http.patch(`${O}/api/v1/teams/:id/`, async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>
        expect(body).toEqual({ name: 'Équipe Renommée' })
        return HttpResponse.json({ ...TEAM, name: 'Équipe Renommée' })
      }),
    )

    const team = await updateTeam(TEAM_ID, { name: 'Équipe Renommée' })

    expect(team.name).toBe('Équipe Renommée')
  })

  it('propage `forbidden` (403) quand on n’est pas propriétaire', async () => {
    server.use(
      http.patch(`${O}/api/v1/teams/:id/`, () =>
        HttpResponse.json(
          { error: { code: 'forbidden', message: 'Accès refusé.' } },
          { status: 403 },
        ),
      ),
    )

    await expect(updateTeam(TEAM_ID, { name: 'XX' })).rejects.toMatchObject({
      status: 403,
      code: 'forbidden',
    })
  })

  it('supprime une équipe (204)', async () => {
    server.use(
      http.delete(`${O}/api/v1/teams/:id/`, ({ request }) => {
        const url = new URL(request.url)
        expect(url.pathname).toBe(`/api/v1/teams/${TEAM_ID}/`)
        return new HttpResponse(null, { status: 204 })
      }),
    )

    await expect(deleteTeam(TEAM_ID)).resolves.toBeUndefined()
  })

  it('liste les membres (tous, puis filtrés par rôle/statut)', async () => {
    server.use(
      http.get(`${O}/api/v1/teams/:team_id/members/`, ({ request }) => {
        const url = new URL(request.url)
        expect(url.pathname).toBe(`/api/v1/teams/${TEAM_ID}/members/`)
        if (url.searchParams.has('role')) {
          expect(url.searchParams.get('role')).toBe('coach')
          expect(url.searchParams.get('status')).toBe('pending')
          return HttpResponse.json({
            count: 1,
            next: null,
            previous: null,
            results: [INVITED_MEMBERSHIP],
          })
        }
        return HttpResponse.json({
          count: 2,
          next: null,
          previous: null,
          results: [OWNER_MEMBERSHIP, INVITED_MEMBERSHIP],
        })
      }),
    )

    const all = await listTeamMembers(TEAM_ID)
    expect(all.results).toHaveLength(2)
    expect(all.results[0]).toMatchObject({ role: 'owner', status: 'active' })

    const filtered = await listTeamMembers(TEAM_ID, 1, { role: 'coach', status: 'pending' })
    expect(filtered.results[0]).toMatchObject({ email: 'coach@demo.local', status: 'pending' })
  })

  it('invite un membre avec le corps typé (InviteMemberRequest)', async () => {
    server.use(
      http.post(`${O}/api/v1/teams/:team_id/members/`, async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>
        expect(body).toEqual(INVITE_INPUT)
        return HttpResponse.json(INVITED_MEMBERSHIP, { status: 201 })
      }),
    )

    const membership = await addTeamMember(TEAM_ID, INVITE_INPUT)

    expect(membership.status).toBe('pending')
  })

  it('propage `forbidden` (403) à l’invitation quand on n’est pas propriétaire', async () => {
    server.use(
      http.post(`${O}/api/v1/teams/:team_id/members/`, () =>
        HttpResponse.json(
          { error: { code: 'forbidden', message: 'Accès refusé.' } },
          { status: 403 },
        ),
      ),
    )

    await expect(addTeamMember(TEAM_ID, INVITE_INPUT)).rejects.toMatchObject({
      status: 403,
      code: 'forbidden',
    })
  })

  it('propage `conflict` (409) à l’invitation d’un membre déjà présent', async () => {
    server.use(
      http.post(`${O}/api/v1/teams/:team_id/members/`, () =>
        HttpResponse.json(
          { error: { code: 'conflict', message: 'Déjà membre.' } },
          { status: 409 },
        ),
      ),
    )

    await expect(addTeamMember(TEAM_ID, INVITE_INPUT)).rejects.toMatchObject({
      status: 409,
      code: 'conflict',
    })
  })

  it('recherche des utilisateurs (GET /users/search/?q=…)', async () => {
    server.use(
      http.get(`${O}/api/v1/users/search/`, ({ request }) => {
        const url = new URL(request.url)
        expect(url.pathname).toBe('/api/v1/users/search/')
        expect(url.searchParams.get('q')).toBe('marie')
        return HttpResponse.json([
          { id: COACH_USER_ID, display_name: 'Marie Dupont' },
          { id: '33333333-3333-4333-8333-333333333333', display_name: null },
        ])
      }),
    )

    const results = await searchUsers('marie')

    expect(results).toHaveLength(2)
    expect(results[0]).toEqual({ id: COACH_USER_ID, display_name: 'Marie Dupont' })
    // L'e-mail n'est jamais renvoyé par le backend.
    expect(results[0]).not.toHaveProperty('email')
  })

  it('recherche : liste vide quand aucun compte ne correspond', async () => {
    server.use(http.get(`${O}/api/v1/users/search/`, () => HttpResponse.json([])))

    await expect(searchUsers('zzz')).resolves.toEqual([])
  })

  it('recherche : propage `invalid_query` (400) pour un terme trop court', async () => {
    server.use(
      http.get(`${O}/api/v1/users/search/`, () =>
        HttpResponse.json(
          { error: { code: 'invalid_query', message: 'q must be at least 2 characters.' } },
          { status: 400 },
        ),
      ),
    )

    await expect(searchUsers('a')).rejects.toMatchObject({
      status: 400,
      code: 'invalid_query',
    })
  })

  it('retire un membre (DELETE /members/{user_id}/, 204)', async () => {
    server.use(
      http.delete(`${O}/api/v1/teams/:team_id/members/:user_id/`, ({ request }) => {
        const url = new URL(request.url)
        expect(url.pathname).toBe(`/api/v1/teams/${TEAM_ID}/members/${COACH_USER_ID}/`)
        return new HttpResponse(null, { status: 204 })
      }),
    )

    await expect(removeTeamMember(TEAM_ID, COACH_USER_ID)).resolves.toBeUndefined()
  })
})
