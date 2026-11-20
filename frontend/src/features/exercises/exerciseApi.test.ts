import { http, HttpResponse } from 'msw'
import { describe, expect, it, vi } from 'vitest'

import { TEST_API_ORIGIN } from '@/test/api-origin'
import { server } from '@/test/server'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

const { createExercise, deleteExercise, getExercise, listExercises, updateExercise } =
  await import('./exerciseApi')

const O = TEST_API_ORIGIN
const EXERCISE_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'
const MUSCLE_ID = '12345678-9abc-4def-8012-3456789abcdef'
const LINK_ID = '0000aaaa-1111-4222-8333-444444444444'
const GROUP_ID = 'fedcba87-6543-4321-89ab-cdef01234567'

const GROUP = { id: GROUP_ID, code: 'brachial', name: 'Bras', body_region: 'upper_limb' }
const MUSCLE = {
  id: MUSCLE_ID,
  code: 'biceps_brachii',
  name: 'Biceps brachial',
  latin_name: 'Biceps brachii',
  muscle_group: GROUP,
  region: 'face antérieure du bras',
  side_relevant: true,
}

/** Contrat de lecture : `muscles` est une liste de `{id, muscle, role}` (muscle imbriqué). */
const EXERCISE = {
  id: EXERCISE_ID,
  name: 'Curl biceps barre EZ',
  description: 'Isolation du biceps.',
  movement_type: 'isolation' as const,
  default_parameters: { target_reps: 10 },
  is_global: false,
  is_archived: false,
  muscles: [{ id: LINK_ID, muscle: MUSCLE, role: 'primary' as const }],
  editable: true,
  created_at: '2026-11-16T08:00:00Z',
  updated_at: '2026-11-16T08:00:00Z',
}

function paginated(results: object[]) {
  return { count: results.length, next: null, previous: null, results }
}

describe('exerciseApi (F08)', () => {
  it('liste la bibliothèque avec les filtres réels du backend', async () => {
    server.use(
      http.get(`${O}/api/v1/exercises/`, ({ request }) => {
        const url = new URL(request.url)
        expect(url.searchParams.get('page')).toBe('3')
        expect(url.searchParams.get('search')).toBe('curl')
        expect(url.searchParams.get('muscles__muscle_group')).toBe(GROUP_ID)
        expect(url.searchParams.get('movement_type')).toBe('isolation')
        expect(url.searchParams.has('is_global')).toBe(false)
        expect(url.searchParams.get('is_archived')).toBe('true')
        return HttpResponse.json(paginated([EXERCISE]))
      }),
    )

    const page = await listExercises(3, {
      search: 'curl',
      muscles__muscle_group: GROUP_ID,
      movement_type: 'isolation',
      is_archived: true,
    })

    expect(page.count).toBe(1)
    // En lecture, les muscles sont enrichis : `{ id, muscle, role }` avec le muscle imbriqué.
    expect(page.results[0].muscles).toEqual([{ id: LINK_ID, muscle: MUSCLE, role: 'primary' }])
  })

  it('filtre par muscle du catalogue (paramètre `muscle`)', async () => {
    server.use(
      http.get(`${O}/api/v1/exercises/`, ({ request }) => {
        const url = new URL(request.url)
        expect(url.searchParams.get('muscle')).toBe(MUSCLE_ID)
        return HttpResponse.json(paginated([EXERCISE]))
      }),
    )

    const page = await listExercises(1, { muscle: MUSCLE_ID })

    expect(page.results[0].name).toBe(EXERCISE.name)
  })

  it('ne transmet pas les filtres « tous » (`null` → paramètre absent)', async () => {
    server.use(
      http.get(`${O}/api/v1/exercises/`, ({ request }) => {
        const url = new URL(request.url)
        expect(url.searchParams.has('is_global')).toBe(false)
        expect(url.searchParams.has('is_archived')).toBe(false)
        return HttpResponse.json(paginated([EXERCISE]))
      }),
    )

    await listExercises(1, { is_global: null, is_archived: null })
  })

  it('lit le détail d’un exercice', async () => {
    server.use(
      http.get(`${O}/api/v1/exercises/:id/`, ({ request }) => {
        const url = new URL(request.url)
        expect(url.pathname).toBe(`/api/v1/exercises/${EXERCISE_ID}/`)
        return HttpResponse.json(EXERCISE)
      }),
    )

    await expect(getExercise(EXERCISE_ID)).resolves.toMatchObject({ name: 'Curl biceps barre EZ' })
  })

  it('crée un exercice personnel avec muscles {muscle, role} (201)', async () => {
    server.use(
      http.post(`${O}/api/v1/exercises/`, async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>
        expect(body).toEqual({
          name: 'Curl marteau',
          description: '',
          movement_type: 'isolation',
          muscles: [
            { muscle: MUSCLE_ID, role: 'primary' },
            { muscle: '98765432-1abc-4def-8012-3456789abcdef0', role: 'stabilizer' },
          ],
        })
        return HttpResponse.json({ ...EXERCISE, name: 'Curl marteau' }, { status: 201 })
      }),
    )

    const exercise = await createExercise({
      name: 'Curl marteau',
      // Le schéma généré déclare `description` requis (défaut backend : chaîne vide).
      description: '',
      movement_type: 'isolation',
      muscles: [
        { muscle: MUSCLE_ID, role: 'primary' },
        { muscle: '98765432-1abc-4def-8012-3456789abcdef0', role: 'stabilizer' },
      ],
    })

    expect(exercise.name).toBe('Curl marteau')
  })

  it('archive un exercice (PATCH partiel `is_archived`)', async () => {
    server.use(
      http.patch(`${O}/api/v1/exercises/:id/`, async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>
        expect(body).toEqual({ is_archived: true })
        return HttpResponse.json({ ...EXERCISE, is_archived: true })
      }),
    )

    const exercise = await updateExercise(EXERCISE_ID, { is_archived: true })

    expect(exercise.is_archived).toBe(true)
  })

  it('supprime un exercice personnel (204)', async () => {
    server.use(
      http.delete(`${O}/api/v1/exercises/:id/`, ({ request }) => {
        const url = new URL(request.url)
        expect(url.pathname).toBe(`/api/v1/exercises/${EXERCISE_ID}/`)
        return new HttpResponse(null, { status: 204 })
      }),
    )

    await expect(deleteExercise(EXERCISE_ID)).resolves.toBeUndefined()
  })

  it('exercice global : `editable` est faux (lecture seule côté UI)', async () => {
    server.use(
      http.get(`${O}/api/v1/exercises/`, () =>
        HttpResponse.json(paginated([{ ...EXERCISE, is_global: true, editable: false }])),
      ),
    )

    const page = await listExercises()

    expect(page.results[0].editable).toBe(false)
  })

  it('propage `forbidden` (403) : écriture sur un global refusée', async () => {
    server.use(
      http.patch(`${O}/api/v1/exercises/:id/`, () =>
        HttpResponse.json(
          { error: { code: 'forbidden', message: 'Accès refusé.' } },
          { status: 403 },
        ),
      ),
    )

    await expect(updateExercise(EXERCISE_ID, { name: 'XX' })).rejects.toMatchObject({
      status: 403,
      code: 'forbidden',
    })
  })
})
