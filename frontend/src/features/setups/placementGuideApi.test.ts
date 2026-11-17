import { http, HttpResponse } from 'msw'
import { describe, expect, it, vi } from 'vitest'

import { TEST_API_ORIGIN } from '@/test/api-origin'
import { server } from '@/test/server'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

// Imports dynamiques APRÈS le stub : le client d’API résout l’origine au chargement
// du module (un import statique de `@/api/client` créerait le client avant le stub).
const { ApiError } = await import('@/api/client')
const { getPlacementGuide } = await import('./placementGuideApi')

const O = TEST_API_ORIGIN
const MUSCLE_ID = 'a8a62e85-efe4-4921-9949-9491fe0ce57a'

/** Réponse réelle observée sur le backend de démo (guide du biceps). */
const GUIDE = {
  id: 'g0000000-0000-4000-8000-000000000001',
  muscle: { id: MUSCLE_ID, code: 'biceps_brachii', name: 'Biceps brachial' },
  title: 'Pose standard du biceps brachial',
  instructions:
    'Électrodes perpendiculaires au faisceau musculaire, à mi-ventre.\nPeau dégraisse et rasée.',
  reference: 'Recommandations SENIAM (1999)',
  image: 'guides/biceps_brachii.jpg',
}

describe('placementGuideApi (F09)', () => {
  it('guide présent : GET /muscles/{id}/placement-guide/', async () => {
    server.use(
      http.get(`${O}/api/v1/muscles/:musclePk/placement-guide/`, () => HttpResponse.json(GUIDE)),
    )

    const guide = await getPlacementGuide(MUSCLE_ID)

    expect(guide).not.toBeNull()
    expect(guide?.title).toBe('Pose standard du biceps brachial')
    expect(guide?.image).toBe('guides/biceps_brachii.jpg')
  })

  it('muscle sans guide : le 404 est un état vide (null), pas une erreur', async () => {
    server.use(
      http.get(`${O}/api/v1/muscles/:musclePk/placement-guide/`, () =>
        HttpResponse.json(
          { error: { code: 'not_found', message: 'Guide introuvable.' } },
          { status: 404 },
        ),
      ),
    )

    await expect(getPlacementGuide(MUSCLE_ID)).resolves.toBeNull()
  })

  it('autre erreur (500) : une ApiError est levée', async () => {
    server.use(
      http.get(`${O}/api/v1/muscles/:musclePk/placement-guide/`, () =>
        HttpResponse.json(
          { error: { code: 'server_error', message: 'Erreur serveur.' } },
          { status: 500 },
        ),
      ),
    )

    await expect(getPlacementGuide(MUSCLE_ID)).rejects.toBeInstanceOf(ApiError)
  })
})
