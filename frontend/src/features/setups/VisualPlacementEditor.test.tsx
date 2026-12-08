import { http, HttpResponse } from 'msw'
import { fireEvent, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { TEST_API_ORIGIN } from '@/test/api-origin'
import { renderWithProviders } from '@/test/render'
import { server } from '@/test/server'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

// Import dynamique APRÈS le stub : le client d'API résout l'origine au chargement du module.
const { VisualPlacementEditor } = await import('./VisualPlacementEditor')

import { Toaster } from '@/components/ui/sonner'

import { ATHLETE_ID, BICEPS_ID, makeSetup, mockDevices, mockMuscleCatalog } from './testFixtures'

const O = TEST_API_ORIGIN
const NEW_ID = '9f9e0000-0000-4000-8000-000000000002'

function renderEditor(defaultGender?: 'male' | 'female') {
  const onCreated = vi.fn()
  const result = renderWithProviders([
    {
      path: '*',
      element: (
        <>
          <VisualPlacementEditor
            athleteId={ATHLETE_ID}
            defaultGender={defaultGender}
            onCreated={onCreated}
          />
          <Toaster />
        </>
      ),
    },
  ])
  return { ...result, onCreated }
}

/** Catalogue + capteurs + création/remplacement de canaux capturés. */
function mockEditorDependencies(captured: { postBody?: unknown; putBody?: unknown }) {
  mockMuscleCatalog()
  mockDevices()
  server.use(
    http.post(`${O}/api/v1/setups/`, async ({ request }) => {
      captured.postBody = await request.json()
      return HttpResponse.json(makeSetup({ id: NEW_ID }), { status: 201 })
    }),
    http.put(`${O}/api/v1/setups/${NEW_ID}/channels/`, async ({ request }) => {
      captured.putBody = await request.json()
      return HttpResponse.json([])
    }),
  )
}

describe('VisualPlacementEditor (F09 — placement visuel)', () => {
  it('état initial : schéma, indice de clic et liste vide', async () => {
    mockEditorDependencies({})
    renderEditor()

    expect(
      await screen.findByText(
        'Cliquez sur une zone du schéma pour poser un capteur ; glissez un marqueur déjà posé pour le déplacer ; la liste permet d’affiner muscle, côté et capteur.',
      ),
    ).toBeInTheDocument()
    expect(
      screen.getByText(
        'Aucun capteur posé : cliquez sur le schéma (ou utilisez le repli clavier).',
      ),
    ).toBeInTheDocument()
    expect(screen.getByText('Ajouter une zone au clavier')).toBeInTheDocument()
    // Les deux vues et les deux silhouettes sont commutables.
    expect(screen.getByRole('radio', { name: 'Face' })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'Dos' })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'Homme' })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'Femme' })).toBeInTheDocument()
  })

  it('repli clavier : ajoute un capteur au muscle par défaut de la zone', async () => {
    mockEditorDependencies({})
    renderEditor()
    const user = userEvent.setup()

    await user.click(screen.getByText('Ajouter une zone au clavier'))
    await user.click(await screen.findByRole('button', { name: 'Biceps brachial' }))

    // Ligne de capteur créée + marqueur sur le schéma.
    expect(screen.getByText('Canal 1')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Capteur 1 — Biceps brachial' })).toBeInTheDocument()
    // Muscle pré-rempli depuis le catalogue.
    expect(screen.getAllByText('Biceps brachial').length).toBeGreaterThanOrEqual(2)
  })

  it('déplacement clavier : les flèches déplacent le marqueur (muscle conservé)', async () => {
    mockEditorDependencies({})
    const { container } = renderEditor()
    const user = userEvent.setup()

    await user.click(screen.getByText('Ajouter une zone au clavier'))
    await screen.findByRole('button', { name: 'Biceps brachial' })
    fireEvent.click(container.querySelector('#biceps') as Element)

    const marker = screen.getByRole('button', { name: /Capteur 1 — Biceps brachial/ })
    expect(marker).toHaveStyle({ left: '50%', top: '50%' })

    // jsdom : pas d'`elementsFromPoint` → zone `null`, muscle conservé,
    // position seule mise à jour (pas de 2 % ; Maj = pas large de 5 %).
    marker.focus()
    fireEvent.keyDown(marker, { key: 'ArrowRight' })
    expect(marker).toHaveStyle({ left: '52%' })
    fireEvent.keyDown(marker, { key: 'ArrowDown', shiftKey: true })
    expect(marker).toHaveStyle({ top: '55%' })

    // Le muscle n'a pas bougé (le drop ne porte pas de zone en jsdom).
    expect(screen.getByRole('button', { name: /Capteur 1 — Biceps brachial/ })).toBeInTheDocument()
  })

  it('clic sur une zone du schéma : muscle pré-rempli, côté athlète déduit', async () => {
    mockEditorDependencies({})
    const { container } = renderEditor()
    const user = userEvent.setup()

    // Attendre le chargement du catalogue : le bouton du repli clavier porte le
    // nom réel du muscle (le code en sert de repli tant que le catalogue est vide).
    await user.click(screen.getByText('Ajouter une zone au clavier'))
    await screen.findByRole('button', { name: 'Biceps brachial' })

    // jsdom : rect nul → point central ; vue face, centre → côté gauche.
    const bicepsPath = container.querySelector('#biceps')
    expect(bicepsPath).not.toBeNull()
    fireEvent.click(bicepsPath as Element)

    expect(screen.getByText('Canal 1')).toBeInTheDocument()
    // Le select « Côté » affiche la valeur déduite (Gauche en vue face au centre).
    expect(screen.getByLabelText('Côté')).toHaveTextContent('Gauche')
    // Marqueur positionné au centre du cadre.
    expect(screen.getByRole('button', { name: /Capteur 1 — Biceps brachial/ })).toHaveStyle({
      left: '50%',
      top: '50%',
    })
  })

  it('clic sur une zone non plaçable : message dédié', async () => {
    mockEditorDependencies({})
    const { container } = renderEditor()

    const headPath = container.querySelector('#head')
    expect(headPath).not.toBeNull()
    fireEvent.click(headPath as Element)

    expect(
      screen.getByText('Cette zone ne porte pas de muscle plaçable pour un capteur.'),
    ).toBeInTheDocument()
    // Aucun capteur n'a été ajouté : l'état vide reste affiché.
    expect(
      screen.getByText(
        'Aucun capteur posé : cliquez sur le schéma (ou utilisez le repli clavier).',
      ),
    ).toBeInTheDocument()
    expect(screen.queryByText('Canal 1')).not.toBeInTheDocument()
  })

  it('sauvegarde simple : POST /setups/ puis PUT canaux (muscle + côté, sans note)', async () => {
    const captured: { postBody?: unknown; putBody?: unknown } = {}
    mockEditorDependencies(captured)
    const { container, onCreated } = renderEditor()
    const user = userEvent.setup()

    // Attendre le chargement du catalogue (muscle pré-rempli au clic).
    await user.click(screen.getByText('Ajouter une zone au clavier'))
    await screen.findByRole('button', { name: 'Biceps brachial' })

    // `#biceps` existe dans le catalogue mocké (biceps_brachii).
    fireEvent.click(container.querySelector('#biceps') as Element)
    await user.type(screen.getByLabelText('Nom du placement'), 'Placement visuel')
    await user.click(screen.getByRole('button', { name: 'Créer le placement' }))

    expect(captured.postBody).toEqual({
      name: 'Placement visuel',
      athlete: ATHLETE_ID,
      notes: '',
    })
    expect(captured.putBody).toEqual({
      channels: [
        {
          device: null,
          channel_id: 1,
          muscle: BICEPS_ID,
          side: 'left',
          // Géométrie du placement visuel, envoyée aussi en mode simple
          // (jsdom : rect nul → point central du cadre, vue face).
          position_x: 0.5,
          position_y: 0.5,
          body_view: 'front',
          position_note: '',
          inter_electrode_distance_mm: null,
          skin_prep_done: null,
        },
      ],
    })
    expect(onCreated).toHaveBeenCalled()
    expect(await screen.findByText('Placement créé.')).toBeInTheDocument()
  })

  it('mode détaillé : la note de position (tiercelle) est envoyée', async () => {
    const captured: { postBody?: unknown; putBody?: unknown } = {}
    mockEditorDependencies(captured)
    const { container } = renderEditor()
    const user = userEvent.setup()

    await user.click(screen.getByText('Détaillé'))
    fireEvent.click(container.querySelector('#biceps') as Element)

    // jsdom : pas de getBBox → tiercelle médiane.
    expect(screen.getByLabelText('Note de position')).toHaveValue('Partie médiane')

    await user.type(screen.getByLabelText('Nom du placement'), 'Placement détaillé')
    await user.click(screen.getByRole('button', { name: 'Créer le placement' }))

    const body = captured.putBody as { channels: { position_note: string }[] }
    expect(body.channels[0].position_note).toBe('Partie médiane')
  })

  it('validation : numéro de canal invalide bloque l’envoi', async () => {
    const captured: { postBody?: unknown; putBody?: unknown } = {}
    mockEditorDependencies(captured)
    const { container } = renderEditor()
    const user = userEvent.setup()

    fireEvent.click(container.querySelector('#biceps') as Element)
    await user.type(screen.getByLabelText('Nom du placement'), 'Placement invalide')
    await user.clear(screen.getByLabelText('Numéro de canal'))
    await user.type(screen.getByLabelText('Numéro de canal'), '0')
    await user.click(screen.getByRole('button', { name: 'Créer le placement' }))

    expect(screen.getByText('Le numéro de canal doit être un entier positif.')).toBeInTheDocument()
    expect(captured.postBody).toBeUndefined()
  })
})
