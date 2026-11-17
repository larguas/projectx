import { http, HttpResponse } from 'msw'
import { useState } from 'react'
import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { TEST_API_ORIGIN } from '@/test/api-origin'
import { renderWithProviders } from '@/test/render'
import { server } from '@/test/server'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

// Import dynamique APRÈS le stub : le client d’API résout l’origine au chargement du module.
const { CompareView } = await import('./CompareView')

import { makeSetup } from './testFixtures'

const O = TEST_API_ORIGIN
const SETUP_A = makeSetup({ id: 'aaaa0000-0000-4000-8000-0000000000a1', name: 'Placement A' })
const SETUP_B = makeSetup({ id: 'bbbb0000-0000-4000-8000-0000000000b2', name: 'Placement B' })

/** Miroir de la synchro URL du panneau : les sélections remontent via `onParam`. */
function Harness({
  valueA = null,
  valueB = null,
}: {
  valueA?: string | null
  valueB?: string | null
}) {
  const [a, setA] = useState<string | null>(valueA)
  const [b, setB] = useState<string | null>(valueB)
  return (
    <CompareView
      setups={[SETUP_A, SETUP_B]}
      isPending={false}
      valueA={a}
      valueB={b}
      onParam={(key, value) => (key === 'a' ? setA : setB)(value)}
    />
  )
}

function renderHarness(props: { valueA?: string | null; valueB?: string | null } = {}) {
  return renderWithProviders([{ path: '*', element: <Harness {...props} /> }])
}

describe('CompareView (F09)', () => {
  it('sélection des deux placements : niveau et raisons fournis par le backend', async () => {
    server.use(
      http.get(`${O}/api/v1/setups/compare/`, ({ request }) => {
        const url = new URL(request.url)
        if (url.searchParams.get('a') !== SETUP_A.id || url.searchParams.get('b') !== SETUP_B.id) {
          throw new Error(`Comparaison inattendue : ${request.url}`)
        }
        return HttpResponse.json({
          level: 'equivalent',
          reasons: ['Mêmes muscles et côtés.', 'Distance inter-électrodes différente.'],
        })
      }),
    )
    const user = userEvent.setup()
    renderHarness()

    expect(
      screen.getByText('Sélectionnez les deux placements pour lancer la comparaison.'),
    ).toBeInTheDocument()

    await user.click(screen.getByLabelText('Premier placement'))
    await user.click(await screen.findByRole('option', { name: 'Placement A — Version 1' }))
    await user.click(screen.getByLabelText('Deuxième placement'))
    await user.click(await screen.findByRole('option', { name: 'Placement B — Version 1' }))

    // Le niveau est affiché tel quel (badge) ; les raisons, telles quelles.
    expect(await screen.findByText('Équivalente')).toBeInTheDocument()
    expect(screen.getByText('Niveau de comparabilité')).toBeInTheDocument()
    expect(screen.getByText('Raisons')).toBeInTheDocument()
    expect(screen.getByText('Mêmes muscles et côtés.')).toBeInTheDocument()
    expect(screen.getByText('Distance inter-électrodes différente.')).toBeInTheDocument()
  })

  it('niveau `unknown` (setup absent ou illisible) : affiché en l’état', async () => {
    server.use(
      http.get(`${O}/api/v1/setups/compare/`, () =>
        HttpResponse.json({ level: 'unknown', reasons: ['L’un des placements est introuvable.'] }),
      ),
    )
    renderHarness({ valueA: SETUP_A.id, valueB: 'inexistant-0000-4000-8000-000000000000' })

    expect(await screen.findByText('Inconnue')).toBeInTheDocument()
    expect(screen.getByText('L’un des placements est introuvable.')).toBeInTheDocument()
  })

  it('erreur de comparaison : message + « Réessayer » relance la requête', async () => {
    server.use(
      http.get(`${O}/api/v1/setups/compare/`, () =>
        HttpResponse.json({ error: { code: 'server_error', message: 'Erreur' } }, { status: 500 }),
      ),
    )
    const user = userEvent.setup()
    renderHarness({ valueA: SETUP_A.id, valueB: SETUP_B.id })

    expect(await screen.findByRole('alert')).toBeInTheDocument()
    server.use(
      http.get(`${O}/api/v1/setups/compare/`, () =>
        HttpResponse.json({ level: 'identical', reasons: [] }),
      ),
    )
    await user.click(screen.getByRole('button', { name: 'Réessayer' }))

    expect(await screen.findByText('Identique')).toBeInTheDocument()
  })

  it('aucune raison : pas de liste de réserves', async () => {
    server.use(
      http.get(`${O}/api/v1/setups/compare/`, () =>
        HttpResponse.json({ level: 'identical', reasons: [] }),
      ),
    )
    renderHarness({ valueA: SETUP_A.id, valueB: SETUP_B.id })

    await screen.findByText('Identique')
    expect(screen.queryByText('Raisons')).not.toBeInTheDocument()
  })

  it('liste vide : les sélecteurs proposent l’état vide, aucune comparaison lancée', async () => {
    server.use(
      http.get(`${O}/api/v1/setups/compare/`, () => {
        throw new Error('La comparaison ne doit pas être appelée sans deux placements.')
      }),
    )
    const user = userEvent.setup()
    renderWithProviders([
      {
        path: '*',
        element: (
          <CompareView
            setups={[]}
            isPending={false}
            valueA={null}
            valueB={null}
            onParam={() => undefined}
          />
        ),
      },
    ])

    expect(
      screen.getByText('Sélectionnez les deux placements pour lancer la comparaison.'),
    ).toBeInTheDocument()
    await user.click(screen.getByLabelText('Premier placement'))
    // Option Radix désactivée : `aria-disabled` (pas d'attribut `disabled`,
    // donc `toBeDisabled()` ne s'applique pas à un élément non-formulaire).
    const option = await screen.findByRole('option', { name: 'Aucun placement déclaré' })
    expect(option).toHaveAttribute('aria-disabled', 'true')
  })
})
