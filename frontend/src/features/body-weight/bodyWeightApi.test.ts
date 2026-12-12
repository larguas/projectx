/**
 * Tests de la couche API du suivi pondéral (F22) — MSW typé sur le schéma
 * généré. Réponses calquées sur le backend de la feature 15 : masses en
 * nombres JSON, 409 `entry_exists` sur doublon de jour, 404 d'isolation.
 */

import { http, HttpResponse } from 'msw'
import { describe, expect, it, vi } from 'vitest'

import type { ApiError as ApiErrorType } from '@/api/client'
import { TEST_API_ORIGIN } from '@/test/api-origin'
import { server } from '@/test/server'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

// Import DYNAMIQUE APRÈS le stub : le client d'API résout l'origine au
// chargement du module — un import statique figerait `/api` (relatif) et
// aucune requête ne serait interceptée par MSW. `import type` ci-dessus est
// effacé à la compilation : aucun chargement de module à ce stade.
const { ApiError } = await import('@/api/client')
const {
  createWeightEntry,
  deleteWeightEntry,
  getBodyWeightProgress,
  getWeightPlan,
  listWeightEntries,
  updateWeightEntry,
  updateWeightPlan,
} = await import('./bodyWeightApi')

const O = TEST_API_ORIGIN
const ATHLETE_ID = '11111111-2222-4333-8444-555555555555'
const ENTRY_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'

/** Pesée telle que renvoyée par le backend (masse en NOMBRE JSON). */
const ENTRY = {
  id: ENTRY_ID,
  measured_on: '2026-12-01',
  weight_kg: 78.4,
  notes: 'Matin, à jeun',
  created_at: '2026-12-01T07:30:00Z',
}

const PLAN = {
  target_weight_kg: 75.0,
  frequency: 'weekly',
  custom_interval_days: null,
  reminders_enabled: true,
  interval_days: 7,
}

const PROGRESS = {
  current_weight_kg: 78.4,
  target_weight_kg: 75.0,
  distance_to_goal_kg: 3.4,
  direction: 'lose',
  trend_kg_per_week: -0.3,
  trend_percent_per_week: -0.4,
  entry_count: 5,
  first_logged_on: '2026-11-03',
  last_logged_on: '2026-12-01',
  points: [
    { date: '2026-11-03', weight_kg: 79.8 },
    { date: '2026-12-01', weight_kg: 78.4 },
  ],
  check_in: {
    due: true,
    next_due_on: '2026-12-08',
    days_overdue: 4,
    interval_days: 7,
    reminders_enabled: true,
  },
}

function paginated(results: object[], next: string | null = null, previous: string | null = null) {
  return { count: results.length, next, previous, results }
}

function errorBody(code: string, details?: Record<string, string[]>) {
  return HttpResponse.json(
    { error: { code, message: code, details: details ?? null } },
    { status: code === 'entry_exists' ? 409 : code === 'not_found' ? 404 : 400 },
  )
}

describe('bodyWeightApi — pesées (F22)', () => {
  it('liste les pesées avec filtres de période et pagination', async () => {
    server.use(
      http.get(`${O}/api/v1/athletes/${ATHLETE_ID}/body-weight/`, ({ request }) => {
        const url = new URL(request.url)
        expect(url.searchParams.get('from')).toBe('2026-11-01')
        expect(url.searchParams.get('to')).toBe('2026-12-01')
        expect(url.searchParams.get('page')).toBe('2')
        return HttpResponse.json(paginated([ENTRY]))
      }),
    )

    const page = await listWeightEntries(ATHLETE_ID, { from: '2026-11-01', to: '2026-12-01' }, 2)

    expect(page.count).toBe(1)
    expect(page.results[0].weight_kg).toBe(78.4)
  })

  it('liste sans filtres : aucun paramètre de période envoyé', async () => {
    server.use(
      http.get(`${O}/api/v1/athletes/${ATHLETE_ID}/body-weight/`, ({ request }) => {
        const url = new URL(request.url)
        expect(url.searchParams.has('from')).toBe(false)
        expect(url.searchParams.has('to')).toBe(false)
        return HttpResponse.json(paginated([]))
      }),
    )

    await expect(listWeightEntries(ATHLETE_ID)).resolves.toMatchObject({ count: 0 })
  })

  it('crée une pesée (201)', async () => {
    server.use(
      http.post(`${O}/api/v1/athletes/${ATHLETE_ID}/body-weight/`, async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>
        expect(body).toEqual({ measured_on: '2026-12-05', weight_kg: 78.1, notes: '' })
        return HttpResponse.json(
          { ...ENTRY, measured_on: '2026-12-05', weight_kg: 78.1 },
          { status: 201 },
        )
      }),
    )

    const entry = await createWeightEntry(ATHLETE_ID, {
      measured_on: '2026-12-05',
      weight_kg: 78.1,
      notes: '',
    })

    expect(entry.weight_kg).toBe(78.1)
  })

  it('doublon de jour : 409 `entry_exists` remonte en ApiError', async () => {
    server.use(
      http.post(`${O}/api/v1/athletes/${ATHLETE_ID}/body-weight/`, () => errorBody('entry_exists')),
    )

    const error = await createWeightEntry(ATHLETE_ID, { weight_kg: 78 }).catch((e: unknown) => e)

    expect(error).toBeInstanceOf(ApiError)
    expect((error as ApiErrorType).status).toBe(409)
    expect((error as ApiErrorType).code).toBe('entry_exists')
  })

  it('met à jour une pesée (PATCH partiel)', async () => {
    server.use(
      http.patch(
        `${O}/api/v1/athletes/${ATHLETE_ID}/body-weight/${ENTRY_ID}/`,
        async ({ request }) => {
          const body = (await request.json()) as Record<string, unknown>
          expect(body).toEqual({ weight_kg: 77.9 })
          return HttpResponse.json({ ...ENTRY, weight_kg: 77.9 })
        },
      ),
    )

    const entry = await updateWeightEntry(ATHLETE_ID, ENTRY_ID, { weight_kg: 77.9 })

    expect(entry.weight_kg).toBe(77.9)
  })

  it('supprime une pesée (204 sans corps)', async () => {
    server.use(
      http.delete(`${O}/api/v1/athletes/${ATHLETE_ID}/body-weight/${ENTRY_ID}/`, () => {
        return new HttpResponse(null, { status: 204 })
      }),
    )

    await expect(deleteWeightEntry(ATHLETE_ID, ENTRY_ID)).resolves.toBeUndefined()
  })

  it('profil d’autrui : 404 (isolation propriétaire)', async () => {
    server.use(
      http.get(`${O}/api/v1/athletes/${ATHLETE_ID}/body-weight/`, () => errorBody('not_found')),
    )

    const error = await listWeightEntries(ATHLETE_ID).catch((e: unknown) => e)

    expect(error).toBeInstanceOf(ApiError)
    expect((error as ApiErrorType).status).toBe(404)
  })
})

describe('bodyWeightApi — plan et progression (F22)', () => {
  it('lit le plan effectif', async () => {
    server.use(
      http.get(`${O}/api/v1/athletes/${ATHLETE_ID}/body-weight/plan/`, () =>
        HttpResponse.json(PLAN),
      ),
    )

    const plan = await getWeightPlan(ATHLETE_ID)

    expect(plan.target_weight_kg).toBe(75)
    expect(plan.interval_days).toBe(7)
  })

  it('met à jour le plan (PUT complet, intervalle personnalisé)', async () => {
    server.use(
      http.put(`${O}/api/v1/athletes/${ATHLETE_ID}/body-weight/plan/`, async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>
        expect(body).toEqual({
          target_weight_kg: 72,
          frequency: 'custom',
          custom_interval_days: 10,
          reminders_enabled: false,
        })
        return HttpResponse.json({
          ...PLAN,
          target_weight_kg: 72,
          frequency: 'custom',
          custom_interval_days: 10,
          reminders_enabled: false,
          interval_days: 10,
        })
      }),
    )

    const plan = await updateWeightPlan(ATHLETE_ID, {
      target_weight_kg: 72,
      frequency: 'custom',
      custom_interval_days: 10,
      reminders_enabled: false,
    })

    expect(plan.interval_days).toBe(10)
  })

  it('lit la progression (points, tendance, check-in)', async () => {
    server.use(
      http.get(`${O}/api/v1/athletes/${ATHLETE_ID}/body-weight/progress/`, () =>
        HttpResponse.json(PROGRESS),
      ),
    )

    const progress = await getBodyWeightProgress(ATHLETE_ID)

    expect(progress.direction).toBe('lose')
    expect(progress.points).toHaveLength(2)
    expect(progress.check_in.due).toBe(true)
    expect(progress.check_in.days_overdue).toBe(4)
  })
})
