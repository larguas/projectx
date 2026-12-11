import { delay, http, HttpResponse } from 'msw'
import { screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { TEST_API_ORIGIN } from '@/test/api-origin'
import { renderWithProviders } from '@/test/render'
import { server } from '@/test/server'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

// Import dynamique APRÈS le stub : le client d'API résout l'origine au chargement du module.
const { ExerciseBodyMap } = await import('./ExerciseBodyMap')

const O = TEST_API_ORIGIN
const EXERCISE_ID = 'ex-0001'

/**
 * Détail d'exercice (`GET /exercises/{id}/`) : seul le bloc `muscles` intéresse
 * le schéma — chaque muscle porte son groupe (`muscle_group.code`, codes du
 * mapping F13) pour le repli groupe ↔ slugs anatomiques.
 */
const DETAIL = {
  id: EXERCISE_ID,
  name: 'Développé couché',
  muscles: [
    {
      id: 'em-1',
      muscle: {
        id: 'm-1',
        code: 'pectoralis_major',
        name: 'Pectoral majeur',
        latin_name: 'Pectoralis major',
        muscle_group: { id: 'g-chest', code: 'chest', name: 'Pectoraux' },
        region: 'face antérieure',
        side_relevant: true,
      },
      role: 'primary' as const,
    },
    {
      id: 'em-2',
      muscle: {
        id: 'm-2',
        code: 'biceps_brachii',
        name: 'Biceps brachial',
        latin_name: 'Biceps brachii',
        muscle_group: { id: 'g-upper-arm', code: 'upper_arm', name: 'Bras' },
        region: 'face antérieure du bras',
        side_relevant: true,
      },
      role: 'secondary' as const,
    },
  ],
}

function renderMap() {
  return renderWithProviders([{ path: '*', element: <ExerciseBodyMap exerciseId={EXERCISE_ID} /> }])
}

describe('ExerciseBodyMap (F08)', () => {
  it('chargé : titre, silhouettes et résumé accessible des muscles', async () => {
    server.use(http.get(`${O}/api/v1/exercises/:id/`, () => HttpResponse.json(DETAIL)))
    const { container } = renderMap()

    expect(await screen.findByText('Muscles sollicités')).toBeInTheDocument()
    // Un seul rôle `img` (le conteneur des deux silhouettes) ; le résumé
    // accessible liste les muscles dans l'ordre du backend.
    expect(
      screen.getByRole('img', { name: 'Muscles sollicités : Pectoral majeur, Biceps brachial' }),
    ).toBeInTheDocument()
    // Libellés des deux vues + silhouettes rendues (SVG).
    expect(screen.getByText('Face')).toBeInTheDocument()
    expect(screen.getByText('Dos')).toBeInTheDocument()
    expect(container.querySelectorAll('svg').length).toBeGreaterThanOrEqual(2)
  })

  it('exercice sans muscle : silhouettes neutres, pas de résumé accessible', async () => {
    server.use(
      http.get(`${O}/api/v1/exercises/:id/`, () => HttpResponse.json({ ...DETAIL, muscles: [] })),
    )
    renderMap()

    expect(await screen.findByText('Muscles sollicités')).toBeInTheDocument()
    expect(screen.queryByRole('img')).not.toBeInTheDocument()
  })

  it('chargement : squelettes en attente de la réponse', () => {
    server.use(
      http.get(`${O}/api/v1/exercises/:id/`, async () => {
        await delay('infinite')
        return HttpResponse.json(DETAIL)
      }),
    )
    renderMap()

    // Marqueur `data-skeleton` du composant Skeleton (convention tests).
    expect(document.querySelectorAll('[data-skeleton]').length).toBeGreaterThan(0)
  })

  it('échec du fetch : silhouette neutre, le reste du détail n’est pas bloqué', async () => {
    server.use(
      http.get(`${O}/api/v1/exercises/:id/`, () => new HttpResponse(null, { status: 500 })),
    )
    renderMap()

    expect(await screen.findByText('Muscles sollicités')).toBeInTheDocument()
    expect(screen.queryByRole('img')).not.toBeInTheDocument()
  })
})
