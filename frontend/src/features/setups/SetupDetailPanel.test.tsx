import { http, HttpResponse } from 'msw'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { TEST_API_ORIGIN } from '@/test/api-origin'
import { renderWithProviders } from '@/test/render'
import { server } from '@/test/server'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

// Import dynamique APRÈS le stub : le client d’API résout l’origine au chargement du module.
const { SetupDetailPanel } = await import('./SetupDetailPanel')

import {
  BICEPS,
  BICEPS_ID,
  TRICEPS,
  makeChannel,
  makeGuide,
  makeSetup,
  mockDevices,
} from './testFixtures'

const O = TEST_API_ORIGIN
const V1_ID = '77aa0f2c-1111-4111-8111-111111111111'
const V2_ID = '77aa0f2c-2222-4222-8222-222222222222'

function renderDetail(setupId: string, hasWrite = true) {
  const onNavigate = vi.fn()
  const onBack = vi.fn()
  const utils = renderWithProviders([
    {
      path: '*',
      element: (
        <SetupDetailPanel
          setupId={setupId}
          hasWrite={hasWrite}
          gender="female"
          onBack={onBack}
          onNavigate={onNavigate}
        />
      ),
    },
  ])
  return { ...utils, onNavigate, onBack }
}

/** Détail + guides des muscles distincts (+ capteurs si le setup est éditable). */
function mockDetail(setup: object, guideForBiceps = true) {
  server.use(
    http.get(`${O}/api/v1/setups/${(setup as { id: string }).id}/`, () => HttpResponse.json(setup)),
    http.get(`${O}/api/v1/muscles/${BICEPS_ID}/placement-guide/`, () =>
      guideForBiceps ? HttpResponse.json(makeGuide()) : new HttpResponse(null, { status: 404 }),
    ),
    http.get(
      `${O}/api/v1/muscles/${TRICEPS.id}/placement-guide/`,
      () => new HttpResponse(null, { status: 404 }),
    ),
  )
  mockDevices()
}

describe('SetupDetailPanel (F09)', () => {
  it('affiche canaux, niveau, lignée initiale et guide de placement', async () => {
    const setup = makeSetup({
      channels: [
        makeChannel({
          channel_id: 1,
          side: 'left',
          position_note: 'Ventre du muscle',
          inter_electrode_distance_mm: 20,
          skin_prep_done: true,
        }),
      ],
    })
    mockDetail(setup)
    renderDetail(setup.id)

    expect(await screen.findByText('Placement démo')).toBeInTheDocument()
    expect(screen.getByText('Version 1')).toBeInTheDocument()
    expect(screen.getByText('Simple')).toBeInTheDocument()

    // Canal : muscle, côté, numéro, absence de capteur précis, champs détaillés.
    expect(screen.getByText(BICEPS.name)).toBeInTheDocument()
    expect(screen.getByText('Gauche')).toBeInTheDocument()
    expect(screen.getByText('Canal 1')).toBeInTheDocument()
    expect(screen.getByText('Sans capteur précis')).toBeInTheDocument()
    expect(screen.getByText('20 mm')).toBeInTheDocument()
    expect(screen.getByText('Oui')).toBeInTheDocument()

    // Lignée : requête distincte du détail — attendre la résolution. Une seule
    // version (la courante), remontée via `parent` (null en v1).
    const lineageButton = await screen.findByRole('button', { name: /Version 1/ })
    expect(lineageButton).toHaveTextContent('Courante')

    // Guide du muscle (fourni par le backend, affiché tel quel).
    expect(await screen.findByText(makeGuide().instructions)).toBeInTheDocument()
    expect(screen.getByText('Réf. : Recommandations SENIAM (2013)')).toBeInTheDocument()
  })

  it('muscle sans guide (404) : état vide, jamais une erreur', async () => {
    const setup = makeSetup({ channels: [makeChannel({ muscle: TRICEPS })] })
    mockDetail(setup)
    renderDetail(setup.id)

    expect(await screen.findByText(TRICEPS.name)).toBeInTheDocument()
    // Le guide est une requête distincte du détail : état vide attendu (404).
    expect(await screen.findByText('Aucun guide pour ce muscle.')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('setup figé : bandeau explicatif, pas d’édition, « Nouvelle version » proposée', async () => {
    // Contrat réel du backend : `editable` reflète le gel (un setup utilisé
    // renvoie `false`) ; l'UI ne recalcule pas la règle.
    const setup = makeSetup({ is_used: true, editable: false })
    mockDetail(setup)
    renderDetail(setup.id, true)

    await screen.findByText('Placement démo')
    expect(screen.getByRole('status')).toHaveTextContent(
      'Ce placement est utilisé par une séance : il est figé.',
    )
    expect(screen.queryByRole('button', { name: 'Modifier' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Canaux' })).not.toBeInTheDocument()
    // Bouton d’en-tête + bouton du bandeau.
    expect(screen.getAllByRole('button', { name: 'Nouvelle version' })).toHaveLength(2)
  })

  it('lignée multi-versions : navigation vers la version parente', async () => {
    const v1 = makeSetup({
      id: V1_ID,
      version: 1,
      is_current: false,
      created_at: '2026-10-01T08:00:00Z',
    })
    const v2 = makeSetup({ id: V2_ID, version: 2, parent: V1_ID })
    server.use(
      http.get(`${O}/api/v1/setups/${V2_ID}/`, () => HttpResponse.json(v2)),
      http.get(`${O}/api/v1/setups/${V1_ID}/`, () => HttpResponse.json(v1)),
    )
    mockDevices()
    const user = userEvent.setup()
    const { onNavigate } = renderDetail(V2_ID)

    await screen.findByText('Placement démo')
    // Lignée : requête distincte du détail — les deux versions sont listées,
    // la courante est marquée.
    expect(await screen.findByRole('button', { name: /Version 1/ })).toBeInTheDocument()
    const current = await screen.findByRole('button', { name: /Version 2/ })
    expect(current).toHaveTextContent('Courante')

    await user.click(screen.getByRole('button', { name: /Version 1/ }))
    expect(onNavigate).toHaveBeenCalledWith(V1_ID)
  })

  it('photo de canal : servie sous /media/', async () => {
    const setup = makeSetup({
      channels: [makeChannel({ photo: 'setups/photos/abc.jpeg' })],
    })
    mockDetail(setup)
    renderDetail(setup.id)

    expect(await screen.findByText('Placement démo')).toBeInTheDocument()
    const img = await screen.findByRole('img', { name: 'Photo de placement — Biceps brachial' })
    expect(img).toHaveAttribute('src', '/media/setups/photos/abc.jpeg')
  })

  it('canaux géolocalisés : aperçu du schéma, une figure par vue utilisée', async () => {
    const setup = makeSetup({
      channels: [
        makeChannel({ channel_id: 1, position_x: 0.4, position_y: 0.6, body_view: 'front' }),
        makeChannel({
          channel_id: 2,
          muscle: TRICEPS,
          position_x: 0.5,
          position_y: 0.3,
          body_view: 'back',
        }),
      ],
    })
    mockDetail(setup)
    renderDetail(setup.id)

    expect(await screen.findByText('Position sur le schéma')).toBeInTheDocument()
    // Une figure par vue portant des marqueurs (face + dos ici).
    expect(screen.getAllByRole('figure')).toHaveLength(2)
    expect(screen.getByText('Face')).toBeInTheDocument()
    expect(screen.getByText('Dos')).toBeInTheDocument()
    // Marqueur numéroté assorti au badge de la ligne de canal (les deux sont
    // aria-hidden : le texte reste consultable).
    expect(screen.getAllByText('1')).toHaveLength(2)
    expect(screen.getAllByText('2')).toHaveLength(2)
  })

  it('setup saisi classiquement (sans géométrie) : pas d’aperçu', async () => {
    const setup = makeSetup({ channels: [makeChannel()] })
    mockDetail(setup)
    renderDetail(setup.id)

    expect(await screen.findByText('Placement démo')).toBeInTheDocument()
    expect(screen.queryByText('Position sur le schéma')).not.toBeInTheDocument()
    expect(screen.queryByRole('figure')).not.toBeInTheDocument()
  })

  it('erreur de chargement : message + « Réessayer » relance la requête', async () => {
    const setup = makeSetup()
    server.use(
      http.get(`${O}/api/v1/setups/${setup.id}/`, () =>
        HttpResponse.json({ error: { code: 'server_error', message: 'Erreur' } }, { status: 500 }),
      ),
    )
    mockDevices()
    const user = userEvent.setup()
    renderDetail(setup.id)

    expect(await screen.findByRole('alert')).toBeInTheDocument()
    server.use(http.get(`${O}/api/v1/setups/${setup.id}/`, () => HttpResponse.json(setup)))
    await user.click(screen.getByRole('button', { name: 'Réessayer' }))

    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument())
    expect(await screen.findByText('Placement démo')).toBeInTheDocument()
  })

  it('version courante éditable : bouton « Supprimer » proposé', async () => {
    const setup = makeSetup()
    mockDetail(setup)
    renderDetail(setup.id)

    await screen.findByText('Placement démo')
    expect(screen.getByRole('button', { name: 'Supprimer' })).toBeInTheDocument()
  })

  it.each([
    ['figé (utilisé par une séance)', { is_used: true, editable: false }],
    ['version aînée (des enfants existent)', { is_current: false }],
  ])('pas de « Supprimer » pour un setup %s', async (_label, overrides) => {
    const setup = makeSetup(overrides)
    mockDetail(setup)
    renderDetail(setup.id)

    await screen.findByText('Placement démo')
    expect(screen.queryByRole('button', { name: 'Supprimer' })).not.toBeInTheDocument()
  })

  it('lecture seule : pas de « Supprimer »', async () => {
    const setup = makeSetup()
    mockDetail(setup)
    renderDetail(setup.id, false)

    await screen.findByText('Placement démo')
    expect(screen.queryByRole('button', { name: 'Supprimer' })).not.toBeInTheDocument()
  })

  it('parcours complet : confirmation → DELETE → retour à la liste', async () => {
    const setup = makeSetup()
    mockDetail(setup)
    server.use(
      http.delete(`${O}/api/v1/setups/${setup.id}/`, () => new HttpResponse(null, { status: 204 })),
    )
    const user = userEvent.setup()
    const { onBack } = renderDetail(setup.id)

    await user.click(await screen.findByRole('button', { name: 'Supprimer' }))
    // Le déclencheur reste masqué (aria-hidden) derrière le modal : le bouton
    // « Supprimer » accessible est alors celui de confirmation, dans le dialog.
    const dialog = await screen.findByRole('dialog', { name: 'Supprimer le placement' })
    await user.click(within(dialog).getByRole('button', { name: 'Supprimer' }))

    await waitFor(() => expect(onBack).toHaveBeenCalledTimes(1))
  })
})
