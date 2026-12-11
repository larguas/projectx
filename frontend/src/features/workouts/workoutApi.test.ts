import { http, HttpResponse } from 'msw'
import { describe, expect, it, vi } from 'vitest'

import { TEST_API_ORIGIN } from '@/test/api-origin'
import { server } from '@/test/server'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

const {
  createWorkout,
  deleteWorkout,
  getWorkout,
  listWorkouts,
  replaceWorkoutExercises,
  updateWorkout,
} = await import('./workoutApi')

const O = TEST_API_ORIGIN
const WORKOUT_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'
const ATHLETE_ID = '11111111-2222-4333-8444-555555555555'
const EXERCISE_ID = '98765432-1abc-4def-8012-3456789abcdef0'

/** Forme réelle observée : `athlete` peut être `null` (schéma généré non nul — à corriger). */
const WORKOUT = {
  id: WORKOUT_ID,
  name: 'Push — semaine 3',
  athlete: null,
  notes: '',
  exercises: [
    {
      id: 'line-1',
      exercise: { id: EXERCISE_ID, name: 'Développé couché' },
      order: 1,
      target_sets: 4,
      target_reps: 8,
      circuit: null,
      circuit_mode: null,
      circuit_rounds: null,
      circuit_gap: null,
      circuit_rest: null,
      circuit_every: null,
      circuit_count: null,
      circuit_cap: null,
      parameters: null,
    },
  ],
  editable: true,
  created_at: '2026-11-16T08:00:00Z',
  updated_at: '2026-11-16T08:00:00Z',
}

function paginated(results: object[]) {
  return { count: results.length, next: null, previous: null, results }
}

describe('workoutApi (F08)', () => {
  it('liste les plans visibles (paginée) avec `athlete` nullable', async () => {
    server.use(
      http.get(`${O}/api/v1/workouts/`, ({ request }) => {
        const url = new URL(request.url)
        expect(url.searchParams.get('page')).toBe('1')
        return HttpResponse.json(paginated([WORKOUT]))
      }),
    )

    const page = await listWorkouts()

    expect(page.count).toBe(1)
    expect(page.results[0].athlete).toBeNull()
  })

  it('lit le détail d’un plan (lignes ordonnées)', async () => {
    server.use(
      http.get(`${O}/api/v1/workouts/:id/`, ({ request }) => {
        const url = new URL(request.url)
        expect(url.pathname).toBe(`/api/v1/workouts/${WORKOUT_ID}/`)
        return HttpResponse.json(WORKOUT)
      }),
    )

    await expect(getWorkout(WORKOUT_ID)).resolves.toMatchObject({ name: 'Push — semaine 3' })
  })

  it('crée un plan (201), sans sportif (`athlete` omis)', async () => {
    server.use(
      http.post(`${O}/api/v1/workouts/`, async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>
        expect(body).toEqual({ name: 'Pull — semaine 1', notes: '' })
        return HttpResponse.json({ ...WORKOUT, name: 'Pull — semaine 1' }, { status: 201 })
      }),
    )

    const workout = await createWorkout({ name: 'Pull — semaine 1', notes: '' })

    expect(workout.name).toBe('Pull — semaine 1')
  })

  it('crée un plan rattaché à un sportif (PK du profil)', async () => {
    server.use(
      http.post(`${O}/api/v1/workouts/`, async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>
        expect(body).toEqual({ name: 'Push — coach', athlete: ATHLETE_ID, notes: '' })
        return HttpResponse.json(
          { ...WORKOUT, name: 'Push — coach', athlete: { id: ATHLETE_ID, sport: 'cyclisme' } },
          { status: 201 },
        )
      }),
    )

    const workout = await createWorkout({ name: 'Push — coach', athlete: ATHLETE_ID, notes: '' })

    expect(workout.athlete).toMatchObject({ id: ATHLETE_ID, sport: 'cyclisme' })
  })

  it('rattachement refusé (403 `forbidden`) : pas de `sessions:write` sur le profil', async () => {
    server.use(
      http.post(`${O}/api/v1/workouts/`, () =>
        HttpResponse.json(
          { error: { code: 'forbidden', message: 'Accès refusé.' } },
          { status: 403 },
        ),
      ),
    )

    await expect(
      createWorkout({ name: 'X', athlete: ATHLETE_ID, notes: '' }),
    ).rejects.toMatchObject({
      status: 403,
      code: 'forbidden',
    })
  })

  it('met à jour nom / notes / sportif (PATCH partiel)', async () => {
    server.use(
      http.patch(`${O}/api/v1/workouts/:id/`, async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>
        expect(body).toEqual({ name: 'Push v2', athlete: null })
        return HttpResponse.json({ ...WORKOUT, name: 'Push v2' })
      }),
    )

    const workout = await updateWorkout(WORKOUT_ID, { name: 'Push v2', athlete: null })

    expect(workout.name).toBe('Push v2')
  })

  it('remplace intégralement les lignes (PUT) : corps {exercises}, réponse tableau PLAIN réindexé', async () => {
    server.use(
      http.put(`${O}/api/v1/workouts/:id/exercises/`, async ({ request }) => {
        const url = new URL(request.url)
        expect(url.pathname).toBe(`/api/v1/workouts/${WORKOUT_ID}/exercises/`)
        const body = (await request.json()) as Record<string, unknown>
        expect(body).toEqual({
          exercises: [
            { exercise: EXERCISE_ID, target_sets: 3, target_reps: 10 },
            { exercise: '22222222-3333-4444-8555-666666666666', target_sets: 4, target_reps: 8 },
          ],
        })
        // Le backend renvoie un tableau plain (le client généré déclare une page — à corriger).
        return HttpResponse.json([
          {
            id: 'line-a',
            exercise: { id: EXERCISE_ID, name: 'Développé couché' },
            order: 1,
            target_sets: 3,
            target_reps: 10,
            circuit: null,
            circuit_mode: null,
            circuit_rounds: null,
            circuit_gap: null,
            circuit_rest: null,
            circuit_every: null,
            circuit_count: null,
            circuit_cap: null,
            parameters: null,
          },
          {
            id: 'line-b',
            exercise: { id: '22222222-3333-4444-8555-666666666666', name: 'Rowing' },
            order: 2,
            target_sets: 4,
            target_reps: 8,
            circuit: null,
            circuit_mode: null,
            circuit_rounds: null,
            circuit_gap: null,
            circuit_rest: null,
            circuit_every: null,
            circuit_count: null,
            circuit_cap: null,
            parameters: null,
          },
        ])
      }),
    )

    const lines = await replaceWorkoutExercises(WORKOUT_ID, [
      { exercise: EXERCISE_ID, target_sets: 3, target_reps: 10 },
      { exercise: '22222222-3333-4444-8555-666666666666', target_sets: 4, target_reps: 8 },
    ])

    expect(Array.isArray(lines)).toBe(true)
    expect(lines.map((line) => line.order)).toEqual([1, 2])
  })

  it('remplace les lignes avec la prescription openGym (reps OU temps, poids, repos)', async () => {
    server.use(
      http.put(`${O}/api/v1/workouts/:id/exercises/`, async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>
        expect(body).toEqual({
          exercises: [
            {
              exercise: EXERCISE_ID,
              target_sets: 3,
              target_reps: 10,
              target_seconds: null,
              target_weight: 22.5,
              rest_seconds: 90,
            },
            {
              exercise: '22222222-3333-4444-8555-666666666666',
              target_sets: 4,
              target_reps: null,
              target_seconds: 40,
              target_weight: null,
              rest_seconds: null,
            },
          ],
        })
        return HttpResponse.json([
          {
            id: 'line-a',
            exercise: { id: EXERCISE_ID, name: 'Développé couché' },
            order: 1,
            target_sets: 3,
            target_reps: 10,
            target_seconds: null,
            target_weight: 22.5,
            rest_seconds: 90,
            circuit: null,
            circuit_mode: null,
            circuit_rounds: null,
            circuit_gap: null,
            circuit_rest: null,
            circuit_every: null,
            circuit_count: null,
            circuit_cap: null,
            parameters: null,
          },
          {
            id: 'line-b',
            exercise: { id: '22222222-3333-4444-8555-666666666666', name: 'Rowing' },
            order: 2,
            target_sets: 4,
            target_reps: null,
            target_seconds: 40,
            target_weight: null,
            rest_seconds: null,
            circuit: null,
            circuit_mode: null,
            circuit_rounds: null,
            circuit_gap: null,
            circuit_rest: null,
            circuit_every: null,
            circuit_count: null,
            circuit_cap: null,
            parameters: null,
          },
        ])
      }),
    )

    const lines = await replaceWorkoutExercises(WORKOUT_ID, [
      {
        exercise: EXERCISE_ID,
        target_sets: 3,
        target_reps: 10,
        target_seconds: null,
        target_weight: 22.5,
        rest_seconds: 90,
      },
      {
        exercise: '22222222-3333-4444-8555-666666666666',
        target_sets: 4,
        target_reps: null,
        target_seconds: 40,
        target_weight: null,
        rest_seconds: null,
      },
    ])

    expect(lines[0].target_weight).toBe(22.5)
    expect(lines[1].target_seconds).toBe(40)
    expect(lines[1].target_reps).toBeNull()
  })

  it('lit un plan avec des lignes « séries seules » (`target_reps` null)', async () => {
    server.use(
      http.get(`${O}/api/v1/workouts/:id/`, () =>
        HttpResponse.json({
          ...WORKOUT,
          exercises: [
            {
              id: 'line-1',
              exercise: { id: EXERCISE_ID, name: 'Développé couché' },
              order: 1,
              target_sets: 3,
              target_reps: null,
              target_seconds: null,
              target_weight: null,
              rest_seconds: null,
              circuit: null,
              circuit_mode: null,
              circuit_rounds: null,
              circuit_gap: null,
              circuit_rest: null,
              circuit_every: null,
              circuit_count: null,
              circuit_cap: null,
              parameters: null,
            },
          ],
        }),
      ),
    )

    const workout = await getWorkout(WORKOUT_ID)

    expect(workout.exercises[0].target_reps).toBeNull()
    expect(workout.exercises[0].rest_seconds).toBeNull()
  })

  it('remplacement refusé (403) : exercice invisible pour le compte courant', async () => {
    server.use(
      http.put(`${O}/api/v1/workouts/:id/exercises/`, () =>
        HttpResponse.json(
          { error: { code: 'forbidden', message: 'Accès refusé.' } },
          { status: 403 },
        ),
      ),
    )

    await expect(
      replaceWorkoutExercises(WORKOUT_ID, [
        { exercise: EXERCISE_ID, target_sets: 1, target_reps: 1 },
      ]),
    ).rejects.toMatchObject({ status: 403, code: 'forbidden' })
  })

  it('supprime un plan (204)', async () => {
    server.use(
      http.delete(`${O}/api/v1/workouts/:id/`, ({ request }) => {
        const url = new URL(request.url)
        expect(url.pathname).toBe(`/api/v1/workouts/${WORKOUT_ID}/`)
        return new HttpResponse(null, { status: 204 })
      }),
    )

    await expect(deleteWorkout(WORKOUT_ID)).resolves.toBeUndefined()
  })
})
