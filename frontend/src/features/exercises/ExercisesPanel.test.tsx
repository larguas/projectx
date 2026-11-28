import { http, HttpResponse } from 'msw'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { TEST_API_ORIGIN } from '@/test/api-origin'
import { renderWithProviders } from '@/test/render'
import { server } from '@/test/server'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

// Import dynamique APRÈS le stub : le client d’API résout l’origine au chargement du module.
const { ExercisesPanel } = await import('./ExercisesPanel')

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
  image_url: null,
  image_library_slug: null,
  editable: true,
  created_at: '2026-11-16T08:00:00Z',
  updated_at: '2026-11-16T08:00:00Z',
}

function paginated(results: object[]) {
  return { count: results.length, next: null, previous: null, results }
}

/** Catalogue simulé (requis par le panneau : filtre de groupe + affichage des muscles). */
function catalogHandlers() {
  return [
    http.get(`${O}/api/v1/muscles/`, () => HttpResponse.json(paginated([MUSCLE]))),
    http.get(`${O}/api/v1/muscle-groups/`, () => HttpResponse.json(paginated([GROUP]))),
  ]
}

function renderPanel() {
  return renderWithProviders([{ path: '*', element: <ExercisesPanel /> }])
}

describe('ExercisesPanel (F08)', () => {
  it('affiche la liste : nom, portée, type de mouvement et muscles (muscle imbriqué)', async () => {
    server.use(
      ...catalogHandlers(),
      http.get(`${O}/api/v1/exercises/`, () => HttpResponse.json(paginated([EXERCISE]))),
    )
    renderPanel()

    expect(await screen.findByText('Curl biceps barre EZ')).toBeInTheDocument()
    expect(screen.getByText('Personnel')).toBeInTheDocument()
    expect(screen.getByText('Isolation')).toBeInTheDocument()
    // Le muscle arrive imbriqué : le nom est lu directement, sans join côté client.
    expect(screen.getByText('Biceps brachial')).toBeInTheDocument()
  })

  it('le filtre « muscle » envoie l’id du muscle au backend (paramètre `muscle`)', async () => {
    const seen: string[] = []
    server.use(
      ...catalogHandlers(),
      http.get(`${O}/api/v1/exercises/`, ({ request }) => {
        seen.push(new URL(request.url).searchParams.get('muscle') ?? '(aucun)')
        return HttpResponse.json(paginated([EXERCISE]))
      }),
    )
    const user = userEvent.setup()
    renderPanel()

    await screen.findByText('Curl biceps barre EZ')
    await user.click(screen.getByRole('combobox', { name: 'Filtrer par muscle' }))
    await user.click(await screen.findByRole('option', { name: 'Biceps brachial' }))

    await waitFor(() => expect(seen).toContain(MUSCLE_ID))
  })

  it('la recherche est synchronisée avec l’URL et transmise au backend', async () => {
    const seen: string[] = []
    server.use(
      ...catalogHandlers(),
      http.get(`${O}/api/v1/exercises/`, ({ request }) => {
        seen.push(new URL(request.url).searchParams.get('search') ?? '(aucun)')
        return HttpResponse.json(paginated([EXERCISE]))
      }),
    )
    const user = userEvent.setup()
    renderPanel()

    await screen.findByText('Curl biceps barre EZ')
    await user.type(screen.getByRole('searchbox', { name: 'Rechercher un exercice' }), 'curl')

    await waitFor(() => expect(seen).toContain('curl'))
  })

  it('exercice global : lecture seule, aucune action d’édition', async () => {
    const globalExercise = { ...EXERCISE, is_global: true, editable: false }
    server.use(
      ...catalogHandlers(),
      http.get(`${O}/api/v1/exercises/`, () => HttpResponse.json(paginated([globalExercise]))),
    )
    renderPanel()

    await screen.findByText('Curl biceps barre EZ')
    expect(screen.getByText('Global')).toBeInTheDocument()
    const row = screen.getByRole('row', { name: /Curl biceps barre EZ/ })
    expect(within(row).queryByRole('button', { name: 'Modifier' })).not.toBeInTheDocument()
    expect(within(row).queryByRole('button', { name: 'Archiver' })).not.toBeInTheDocument()
    expect(within(row).queryByRole('button', { name: 'Supprimer' })).not.toBeInTheDocument()
  })

  it('le détail affiche la description et les muscles de l’exercice', async () => {
    server.use(
      ...catalogHandlers(),
      http.get(`${O}/api/v1/exercises/`, () => HttpResponse.json(paginated([EXERCISE]))),
    )
    const user = userEvent.setup()
    renderPanel()

    await screen.findByText('Curl biceps barre EZ')
    await user.click(screen.getByRole('button', { name: 'Détail' }))

    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent('Isolation du biceps.')
    // Nom lu directement dans le muscle imbriqué, rôle traduit côté UI.
    expect(within(dialog).getByText('Biceps brachial')).toBeInTheDocument()
    expect(within(dialog).getByText('(Principal)')).toBeInTheDocument()
  })

  it('affiche la photo réelle d’un exercice (vignette + détail, servie backend)', async () => {
    const withPhoto = {
      ...EXERCISE,
      name: 'Squat',
      is_global: true,
      editable: false,
      image_url: '/media/exercise-images/library/barbell-squat.webp',
      image_library_slug: 'barbell-squat',
    }
    server.use(
      ...catalogHandlers(),
      http.get(`${O}/api/v1/exercises/`, () => HttpResponse.json(paginated([withPhoto]))),
    )
    const user = userEvent.setup()
    renderPanel()

    await screen.findByText('Squat')
    const thumbnail = screen.getByAltText('Image de l’exercice « Squat »')
    expect(thumbnail).toHaveAttribute('src', '/media/exercise-images/library/barbell-squat.webp')

    await user.click(screen.getByRole('button', { name: 'Détail' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByAltText('Image de l’exercice « Squat »')).toBeInTheDocument()
  })

  it('affiche le placeholder (aucune image) pour un exercice non couvert', async () => {
    server.use(
      ...catalogHandlers(),
      http.get(`${O}/api/v1/exercises/`, () => HttpResponse.json(paginated([EXERCISE]))),
    )
    renderPanel()

    await screen.findByText('Curl biceps barre EZ')
    expect(screen.queryByAltText('Image de l’exercice')).not.toBeInTheDocument()
    expect(screen.queryByRole('img')).not.toBeInTheDocument()
  })

  it('le bouton « effacer » vise la recherche (accessible quand du texte est saisi)', async () => {
    server.use(
      ...catalogHandlers(),
      http.get(`${O}/api/v1/exercises/`, () => HttpResponse.json(paginated([EXERCISE]))),
    )
    const user = userEvent.setup()
    renderPanel()

    await screen.findByText('Curl biceps barre EZ')
    expect(screen.queryByRole('button', { name: 'Effacer la recherche' })).not.toBeInTheDocument()

    const searchbox = screen.getByRole('searchbox', { name: 'Rechercher un exercice' })
    await user.type(searchbox, 'squat')
    await user.click(screen.getByRole('button', { name: 'Effacer la recherche' }))

    expect(searchbox).toHaveValue('')
    expect(screen.queryByRole('button', { name: 'Effacer la recherche' })).not.toBeInTheDocument()
  })

  it('archivage confirmé : PATCH `is_archived` puis liste actualisée (badge « Archivé »)', async () => {
    const patchBodies: unknown[] = []
    let isArchived = false
    server.use(
      ...catalogHandlers(),
      http.get(`${O}/api/v1/exercises/`, () =>
        HttpResponse.json(paginated([{ ...EXERCISE, is_archived: isArchived }])),
      ),
      http.patch(`${O}/api/v1/exercises/:id/`, async ({ request }) => {
        patchBodies.push(await request.json())
        isArchived = true
        return HttpResponse.json({ ...EXERCISE, is_archived: true })
      }),
    )
    const user = userEvent.setup()
    renderPanel()

    await screen.findByText('Curl biceps barre EZ')
    await user.click(screen.getByRole('button', { name: 'Archiver' }))

    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent('Archiver cet exercice ?')
    await user.click(screen.getByRole('button', { name: 'Archiver l’exercice' }))

    expect(patchBodies).toEqual([{ is_archived: true }])
    expect(await screen.findByText('Archivé')).toBeInTheDocument()
  })
})
