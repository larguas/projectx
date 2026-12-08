import { http, HttpResponse } from 'msw'
import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { Toaster } from '@/components/ui/sonner'
import { TEST_API_ORIGIN } from '@/test/api-origin'
import { renderWithProviders } from '@/test/render'
import { server } from '@/test/server'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

// Import dynamique APRÈS le stub : le client d’API résout l’origine au chargement du module.
const { SetupCreateDialog } = await import('./SetupCreateDialog')

import {
  ATHLETE_ID,
  BICEPS_ID,
  makeChannel,
  makeSetup,
  mockDevices,
  mockMuscleCatalog,
  paginated,
} from './testFixtures'

const O = TEST_API_ORIGIN
const NEW_ID = '9f9e0000-0000-4000-8000-000000000001'

function renderDialog() {
  const onOpenChange = vi.fn()
  renderWithProviders([
    {
      path: '*',
      element: (
        <>
          <SetupCreateDialog open onOpenChange={onOpenChange} athleteId={ATHLETE_ID} />
          <Toaster />
        </>
      ),
    },
  ])
  return { onOpenChange }
}

/** Catalogue + capteurs + guide (404 = état vide) pour l'éditeur de canaux. */
function mockEditorDependencies() {
  mockMuscleCatalog()
  mockDevices()
  server.use(
    http.get(
      `${O}/api/v1/muscles/${BICEPS_ID}/placement-guide/`,
      () => new HttpResponse(null, { status: 404 }),
    ),
  )
}

/** Remplit nom + muscle de la ligne unique et renvoie le bouton d'envoi. */
async function fillValidForm(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText('Nom du placement'), 'Placement test')
  await user.click(screen.getByLabelText('Muscle'))
  await user.click(await screen.findByRole('option', { name: 'Biceps brachial' }))
}

describe('SetupCreateDialog (F09)', () => {
  it('crée le setup puis envoie les canaux : POST + PUT, toast et fermeture', async () => {
    const user = userEvent.setup()
    let postBody: unknown = null
    let putBody: unknown = null
    mockEditorDependencies()
    server.use(
      http.post(`${O}/api/v1/setups/`, async ({ request }) => {
        postBody = await request.json()
        return HttpResponse.json(makeSetup({ id: NEW_ID, name: 'Placement test' }), { status: 201 })
      }),
      http.put(`${O}/api/v1/setups/${NEW_ID}/channels/`, async ({ request }) => {
        putBody = await request.json()
        return HttpResponse.json(paginated([makeChannel()]))
      }),
    )
    const { onOpenChange } = renderDialog()

    await fillValidForm(user)
    await user.click(screen.getByRole('button', { name: 'Créer le placement' }))

    expect(postBody).toEqual({ name: 'Placement test', athlete: ATHLETE_ID, notes: '' })
    // Niveau simple : les champs détaillés sont absents (défauts backend).
    // La géométrie du placement visuel est toujours envoyée (null ici : le
    // dialog de création n'a pas de schéma).
    expect(putBody).toEqual({
      channels: [
        {
          device: null,
          channel_id: 1,
          muscle: BICEPS_ID,
          side: 'na',
          position_x: null,
          position_y: null,
          body_view: null,
          position_note: '',
          inter_electrode_distance_mm: null,
          skin_prep_done: null,
        },
      ],
    })
    expect(await screen.findByText('Placement créé.')).toBeInTheDocument()
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it('409 name_taken : message dédié, le dialogue reste ouvert', async () => {
    const user = userEvent.setup()
    mockEditorDependencies()
    server.use(
      http.post(`${O}/api/v1/setups/`, () =>
        HttpResponse.json(
          { error: { code: 'name_taken', message: 'Nom déjà pris.' } },
          { status: 409 },
        ),
      ),
    )
    const { onOpenChange } = renderDialog()

    await fillValidForm(user)
    await user.click(screen.getByRole('button', { name: 'Créer le placement' }))

    expect(
      await screen.findByText('Un placement porte déjà ce nom pour ce sportif (même version).'),
    ).toBeInTheDocument()
    expect(onOpenChange).not.toHaveBeenCalledWith(false)
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  // Interactions Radix + userEvent : test lent, tolérance allongée sous charge.
  it('niveau détaillé : champs de position affichés et transmis dans le corps', async () => {
    const user = userEvent.setup()
    let putBody: unknown = null
    mockEditorDependencies()
    server.use(
      http.post(`${O}/api/v1/setups/`, () =>
        HttpResponse.json(makeSetup({ id: NEW_ID, name: 'Placement test' }), { status: 201 }),
      ),
      http.put(`${O}/api/v1/setups/${NEW_ID}/channels/`, async ({ request }) => {
        putBody = await request.json()
        return HttpResponse.json(paginated([makeChannel()]))
      }),
    )
    renderDialog()

    // Niveau simple par défaut : pas de champ détaillé.
    expect(screen.queryByLabelText('Note de position')).not.toBeInTheDocument()

    await user.click(await screen.findByRole('radio', { name: /Détaillé/ }))
    expect(screen.getByLabelText('Note de position')).toBeInTheDocument()

    await fillValidForm(user)
    await user.type(screen.getByLabelText('Note de position'), 'Point saillant')
    await user.click(screen.getByRole('button', { name: 'Créer le placement' }))

    // Pas d'assertion sur le toast ici : le store global de sonner rejoue les
    // toasts des tests précédents (durée 5 s) et rendrait la recherche ambiguë.
    expect(putBody).toEqual({
      channels: [
        {
          device: null,
          channel_id: 1,
          muscle: BICEPS_ID,
          side: 'na',
          position_x: null,
          position_y: null,
          body_view: null,
          position_note: 'Point saillant',
          inter_electrode_distance_mm: null,
          skin_prep_done: null,
        },
      ],
    })
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  }, 15000)

  it('muscle manquant : erreur de ligne, aucun appel au backend', async () => {
    // Le nom est valide ici : le schéma Zod passe et la validation des lignes
    // (dans `onSubmit`) peut s'exprimer. Nom vide seul → erreur Zod uniquement.
    const user = userEvent.setup()
    let postHits = 0
    mockEditorDependencies()
    server.use(
      http.post(`${O}/api/v1/setups/`, () => {
        postHits += 1
        return HttpResponse.json(makeSetup({ id: NEW_ID }), { status: 201 })
      }),
    )
    renderDialog()

    await user.type(screen.getByLabelText('Nom du placement'), 'Placement test')
    await user.click(screen.getByRole('button', { name: 'Créer le placement' }))

    expect(await screen.findByText('Chaque canal doit référencer un muscle.')).toBeInTheDocument()
    expect(postHits).toBe(0)
  })
})
