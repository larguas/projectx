import { http, HttpResponse } from 'msw'
import { describe, expect, it, vi } from 'vitest'

import { TEST_API_ORIGIN } from '@/test/api-origin'
import { server } from '@/test/server'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

const { acceptGrant, createGrant, denyGrant, listGrants, revokeGrant } = await import('./grantsApi')

const O = TEST_API_ORIGIN

/** Réponse réelle observée sur le backend de démo (partage coach actif). */
const GRANT = {
  id: '96db6f84-896f-4416-98c6-dbfc29651efe',
  athlete_id: 'aa7e4d13-e2e3-4120-b839-9f19863cb8d8',
  granted_by_id: '395d3b29-d189-4ac9-80ff-3b26b2d48367',
  grantee_type: 'coach',
  grantee_coach_id: '5cfabc08-50cf-4cc6-936a-7e1428990841',
  grantee_team_id: null,
  scopes: ['sessions:read', 'analytics:read', 'reports:read', 'devices:read', 'setups:read'],
  status: 'active',
  granted_at: '2026-11-16T10:21:01.855608Z',
  revoked_at: null,
  expires_at: null,
  created_at: '2026-11-16T10:21:01.856249Z',
}

const CREATE_INPUT = {
  athlete: GRANT.athlete_id,
  grantee_type: 'coach' as const,
  grantee_id: GRANT.grantee_coach_id,
  scopes: ['sessions:read'],
  expires_at: null,
}

describe('grantsApi (F07)', () => {
  it('liste les partages et type les scopes', async () => {
    server.use(
      http.get(`${O}/api/v1/access-grants/`, () =>
        HttpResponse.json({ count: 1, next: null, previous: null, results: [GRANT] }),
      ),
    )

    const page = await listGrants()

    expect(page.count).toBe(1)
    expect(page.results[0].scopes).toEqual(GRANT.scopes)
  })

  it('crée un partage avec le corps typé (CreateGrantRequest)', async () => {
    server.use(
      http.post(`${O}/api/v1/access-grants/`, async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>
        expect(body).toEqual(CREATE_INPUT)
        return HttpResponse.json(GRANT, { status: 201 })
      }),
    )

    const grant = await createGrant(CREATE_INPUT)

    expect(grant.id).toBe(GRANT.id)
    expect(grant.scopes).toEqual(GRANT.scopes)
  })

  it('propage le code d’erreur stable `conflict` (409)', async () => {
    server.use(
      http.post(`${O}/api/v1/access-grants/`, () =>
        HttpResponse.json(
          { error: { code: 'conflict', message: 'Un partage existe déjà pour ce bénéficiaire.' } },
          { status: 409 },
        ),
      ),
    )

    await expect(createGrant(CREATE_INPUT)).rejects.toMatchObject({
      status: 409,
      code: 'conflict',
    })
  })

  it('accepte un partage pending (POST /{id}/accept/)', async () => {
    server.use(
      http.post(`${O}/api/v1/access-grants/:id/accept/`, ({ request }) => {
        const url = new URL(request.url)
        expect(url.pathname).toBe(
          '/api/v1/access-grants/96db6f84-896f-4416-98c6-dbfc29651efe/accept/',
        )
        return HttpResponse.json({ ...GRANT, status: 'active' })
      }),
    )

    const grant = await acceptGrant(GRANT.id)

    expect(grant.status).toBe('active')
  })

  it('propage `grant_expired` (410) à l’acceptation', async () => {
    server.use(
      http.post(`${O}/api/v1/access-grants/:id/accept/`, () =>
        HttpResponse.json(
          { error: { code: 'grant_expired', message: 'Partage expiré.' } },
          { status: 410 },
        ),
      ),
    )

    await expect(acceptGrant(GRANT.id)).rejects.toMatchObject({
      status: 410,
      code: 'grant_expired',
    })
  })

  it('refuse un partage pending (POST /{id}/deny/)', async () => {
    server.use(
      http.post(`${O}/api/v1/access-grants/:id/deny/`, ({ request }) => {
        const url = new URL(request.url)
        expect(url.pathname).toBe(
          '/api/v1/access-grants/96db6f84-896f-4416-98c6-dbfc29651efe/deny/',
        )
        return HttpResponse.json({ ...GRANT, status: 'denied' })
      }),
    )

    const grant = await denyGrant(GRANT.id)

    expect(grant.status).toBe('denied')
  })

  it('propage `forbidden` (403) au refus', async () => {
    server.use(
      http.post(`${O}/api/v1/access-grants/:id/deny/`, () =>
        HttpResponse.json(
          { error: { code: 'forbidden', message: 'Accès refusé.' } },
          { status: 403 },
        ),
      ),
    )

    await expect(denyGrant(GRANT.id)).rejects.toMatchObject({
      status: 403,
      code: 'forbidden',
    })
  })

  it('propage `not_found` (404) au refus', async () => {
    server.use(
      http.post(`${O}/api/v1/access-grants/:id/deny/`, () =>
        HttpResponse.json(
          { error: { code: 'not_found', message: 'Introuvable.' } },
          { status: 404 },
        ),
      ),
    )

    await expect(denyGrant(GRANT.id)).rejects.toMatchObject({
      status: 404,
      code: 'not_found',
    })
  })

  it('révoque un partage (POST /{id}/revoke/)', async () => {
    server.use(
      http.post(`${O}/api/v1/access-grants/:id/revoke/`, ({ request }) => {
        const url = new URL(request.url)
        expect(url.pathname).toBe(
          '/api/v1/access-grants/96db6f84-896f-4416-98c6-dbfc29651efe/revoke/',
        )
        return HttpResponse.json({ ...GRANT, status: 'revoked' })
      }),
    )

    const grant = await revokeGrant(GRANT.id)

    expect(grant.status).toBe('revoked')
  })
})
