import { http, HttpResponse } from 'msw'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { TEST_API_ORIGIN } from '@/test/api-origin'
import { renderWithProviders } from '@/test/render'
import { server } from '@/test/server'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

// Import dynamique APRÈS le stub : le client d’API résout l’origine au chargement du module.
const { PlacementGuideCard } = await import('./PlacementGuideCard')

import { BICEPS_ID, TRICEPS_ID, makeGuide } from './testFixtures'

const O = TEST_API_ORIGIN
const guideUrl = (muscleId: string) => `${O}/api/v1/muscles/${muscleId}/placement-guide/`

function renderCard(compact = false) {
  return renderWithProviders([
    {
      path: '*',
      element: (
        <PlacementGuideCard muscleId={BICEPS_ID} muscleName="Biceps brachial" compact={compact} />
      ),
    },
  ])
}

describe('PlacementGuideCard (F09)', () => {
  it('guide présent : titre, instructions, référence et image servie sous /media/', async () => {
    server.use(
      http.get(guideUrl(BICEPS_ID), () =>
        HttpResponse.json(makeGuide({ image: 'guides/biceps_brachii.jpg' })),
      ),
    )
    renderCard()

    expect(await screen.findByText('Pose du biceps brachial')).toBeInTheDocument()
    expect(
      screen.getByText('Électrodes sur le ventre du muscle, perpendiculairement aux fibres.'),
    ).toBeInTheDocument()
    expect(screen.getByText('Réf. : Recommandations SENIAM (2013)')).toBeInTheDocument()
    const image = screen.getByRole('img', { name: 'Illustration du guide — Biceps brachial' })
    expect(image).toHaveAttribute('src', '/media/guides/biceps_brachii.jpg')
  })

  it('muscle sans guide (404) : état vide, jamais une erreur', async () => {
    server.use(http.get(guideUrl(TRICEPS_ID), () => new HttpResponse(null, { status: 404 })))
    renderWithProviders([{ path: '*', element: <PlacementGuideCard muscleId={TRICEPS_ID} /> }])

    expect(await screen.findByText('Aucun guide pour ce muscle.')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('mode compact : instructions et référence, sans image', async () => {
    server.use(
      http.get(guideUrl(BICEPS_ID), () =>
        HttpResponse.json(makeGuide({ image: 'guides/biceps_brachii.jpg' })),
      ),
    )
    renderCard(true)

    expect(await screen.findByText(/Électrodes sur le ventre du muscle/)).toBeInTheDocument()
    expect(screen.getByText('Réf. : Recommandations SENIAM (2013)')).toBeInTheDocument()
    expect(screen.queryByRole('img')).not.toBeInTheDocument()
  })

  it('erreur de chargement (500) : message + « Réessayer » relance la requête', async () => {
    const user = userEvent.setup()
    let hits = 0
    server.use(
      http.get(guideUrl(BICEPS_ID), () => {
        hits += 1
        return new HttpResponse(null, { status: 500 })
      }),
    )
    renderCard()

    expect(await screen.findByRole('alert')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Réessayer' }))
    await waitFor(() => expect(hits).toBe(2))
  })
})
