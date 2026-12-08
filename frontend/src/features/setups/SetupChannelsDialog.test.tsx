import { http, HttpResponse } from 'msw'
import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { Toaster } from '@/components/ui/sonner'
import { TEST_API_ORIGIN } from '@/test/api-origin'
import { renderWithProviders } from '@/test/render'
import { server } from '@/test/server'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

// Import dynamique APRÈS le stub : le client d’API résout l’origine au chargement du module.
const { SetupChannelsDialog } = await import('./SetupChannelsDialog')

import {
  BICEPS,
  BICEPS_ID,
  DEVICE_ID,
  DEVICE_REF,
  TRICEPS,
  TRICEPS_ID,
  makeChannel,
  makeSetup,
  mockDevices,
  mockMuscleCatalog,
  paginated,
} from './testFixtures'

const O = TEST_API_ORIGIN

/** Setup simple dont un canal porte des champs détaillés (force le mode). */
function makeDetailedSetup() {
  const channels = [
    makeChannel({
      device: DEVICE_REF,
      channel_id: 1,
      muscle: BICEPS,
      side: 'left',
      // Géométrie du placement visuel : doit traverser l'édition de canaux
      // sans être perdue (le remplacement est atomique).
      position_x: 0.42,
      position_y: 0.61,
      body_view: 'front',
      position_note: 'Point saillant',
      inter_electrode_distance_mm: 20,
      skin_prep_done: true,
    }),
    makeChannel({ channel_id: 2, muscle: TRICEPS, side: 'right' }),
  ]
  return { setup: makeSetup({ channels }), channels }
}

function renderDialog(setup: ReturnType<typeof makeSetup>) {
  const onOpenChange = vi.fn()
  renderWithProviders([
    {
      path: '*',
      element: (
        <>
          <SetupChannelsDialog open onOpenChange={onOpenChange} setup={setup} />
          <Toaster />
        </>
      ),
    },
  ])
  return { onOpenChange }
}

/** Catalogue + capteurs + guides (404 = état vide) pour l'éditeur de canaux. */
function mockEditorDependencies() {
  mockMuscleCatalog()
  mockDevices()
  for (const id of [BICEPS_ID, TRICEPS_ID]) {
    server.use(
      http.get(
        `${O}/api/v1/muscles/${id}/placement-guide/`,
        () => new HttpResponse(null, { status: 404 }),
      ),
    )
  }
}

describe('SetupChannelsDialog (F09)', () => {
  it('pré-remplit les canaux existants ; PUT de la liste complète, toast et fermeture', async () => {
    const user = userEvent.setup()
    const { setup, channels } = makeDetailedSetup()
    let seenBody: unknown = null
    mockEditorDependencies()
    server.use(
      http.put(`${O}/api/v1/setups/${setup.id}/channels/`, async ({ request }) => {
        seenBody = await request.json()
        return HttpResponse.json(paginated(channels))
      }),
    )
    const { onOpenChange } = renderDialog(setup)

    // Pré-remplissage à l’ouverture (useEffect piloté par la prop `open`).
    // Les inputs `type="number"` sont comparés en nombre par jest-dom.
    const row1 = within(screen.getByRole('region', { name: 'Canal 1' }))
    expect(row1.getByLabelText('Numéro de canal')).toHaveValue(1)
    expect(await row1.findByText('Biceps brachial')).toBeInTheDocument()
    // Le mode détaillé est forcé : un canal porte déjà des champs détaillés.
    expect(row1.getByLabelText('Note de position')).toHaveValue('Point saillant')
    expect(row1.getByLabelText(/Distance inter-électrodes/)).toHaveValue(20)

    const row2 = within(screen.getByRole('region', { name: 'Canal 2' }))
    expect(row2.getByLabelText('Numéro de canal')).toHaveValue(2)
    expect(await row2.findByText('Triceps brachial')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Enregistrer les canaux' }))

    expect(seenBody).toEqual({
      channels: [
        {
          device: DEVICE_ID,
          channel_id: 1,
          muscle: BICEPS_ID,
          side: 'left',
          // Géométrie conservée telle quelle (pass-through de l'édition).
          position_x: 0.42,
          position_y: 0.61,
          body_view: 'front',
          position_note: 'Point saillant',
          inter_electrode_distance_mm: 20,
          skin_prep_done: true,
        },
        {
          device: null,
          channel_id: 2,
          muscle: TRICEPS.id,
          side: 'right',
          position_x: null,
          position_y: null,
          body_view: null,
          position_note: '',
          inter_electrode_distance_mm: null,
          skin_prep_done: null,
        },
      ],
    })
    expect(await screen.findByText('Canaux mis à jour.')).toBeInTheDocument()
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it('setup figé : 409 setup_frozen → message dédié, le dialogue reste ouvert', async () => {
    const user = userEvent.setup()
    const { setup } = makeDetailedSetup()
    mockEditorDependencies()
    server.use(
      http.put(`${O}/api/v1/setups/${setup.id}/channels/`, () =>
        HttpResponse.json(
          { error: { code: 'setup_frozen', message: 'Setup utilisé par une séance.' } },
          { status: 409 },
        ),
      ),
    )
    const { onOpenChange } = renderDialog(setup)

    await within(screen.getByRole('region', { name: 'Canal 1' })).findByText('Biceps brachial')
    await user.click(screen.getByRole('button', { name: 'Enregistrer les canaux' }))

    expect(
      await screen.findByText(
        'Ce placement est utilisé par une séance et est figé : créez une nouvelle version pour le modifier.',
      ),
    ).toBeInTheDocument()
    expect(onOpenChange).not.toHaveBeenCalledWith(false)
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })
})
