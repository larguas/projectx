import { http, HttpResponse } from 'msw'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { Toaster } from '@/components/ui/sonner'
import { TEST_API_ORIGIN } from '@/test/api-origin'
import { renderWithProviders } from '@/test/render'
import { server } from '@/test/server'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

// jsdom n’implémente pas `URL.createObjectURL` (utilisé pour l’aperçu d’upload).
let mockObjectUrl = 0
Object.defineProperty(URL, 'createObjectURL', {
  value: vi.fn(() => `blob:mock-preview-${mockObjectUrl++}`),
  configurable: true,
})
Object.defineProperty(URL, 'revokeObjectURL', { value: vi.fn(), configurable: true })

// Import dynamique APRÈS le stub : le client d’API résout l’origine au chargement du module.
const { ExerciseFormDialog } = await import('./ExerciseFormDialog')

const O = TEST_API_ORIGIN
const EXERCISE_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'
const MUSCLE_ID = '12345678-9abc-4def-8012-3456789abcdef'
const LIBRARY_ENTRY = {
  id: '11111111-2222-3333-4444-555555555555',
  slug: 'barbell-squat',
  label: 'Squat barre',
  order: 10,
  url: '/media/exercise-images/library/barbell-squat.webp',
}
const LIBRARY_ENTRY_2 = {
  id: '66666666-7777-8888-9999-000000000000',
  slug: 'dumbbell-bicep-curl',
  label: 'Curl haltère',
  order: 20,
  url: '/media/exercise-images/library/dumbbell-bicep-curl.webp',
}

function paginated(results: object[]) {
  return { count: results.length, next: null, previous: null, results }
}

const GROUP = {
  id: 'fedcba87-6543-4321-89ab-cdef01234567',
  code: 'lower_limb',
  name: 'Jambe',
  body_region: 'lower_limb',
}
const MUSCLE = {
  id: MUSCLE_ID,
  code: 'quadriceps',
  name: 'Quadriceps',
  latin_name: 'Quadriceps femoris',
  muscle_group: GROUP,
  region: 'face antérieure de la cuisse',
  side_relevant: true,
}

/** Catalogue musculaire (requis par le muscleSelector du formulaire). */
function mockMuscleCatalog() {
  return [
    http.get(`${O}/api/v1/muscles/`, () => HttpResponse.json(paginated([MUSCLE]))),
    http.get(`${O}/api/v1/muscle-groups/`, () => HttpResponse.json(paginated([GROUP]))),
  ]
}

function imageLibraryHandler() {
  return http.get(`${O}/api/v1/exercises/images/library/`, () =>
    HttpResponse.json([LIBRARY_ENTRY, LIBRARY_ENTRY_2]),
  )
}

function baseExercise(overrides: Record<string, unknown> = {}) {
  return {
    id: EXERCISE_ID,
    name: 'Squat barre',
    description: 'Développé jambes.',
    movement_type: 'compound' as const,
    default_parameters: { target_reps: 10 },
    is_global: false,
    is_archived: false,
    muscles: [],
    image_url: null,
    image_library_slug: null,
    animation_url: null,
    instructions: [],
    equipment: '',
    body_part: '',
    category: '',
    editable: true,
    created_at: '2026-11-16T08:00:00Z',
    updated_at: '2026-11-16T08:00:00Z',
    ...overrides,
  }
}

function renderDialog(exercise: ReturnType<typeof baseExercise> | null) {
  const onOpenChange = vi.fn()
  renderWithProviders([
    {
      path: '*',
      element: (
        <>
          <ExerciseFormDialog open onOpenChange={onOpenChange} exercise={exercise} />
          <Toaster />
        </>
      ),
    },
  ])
  return { onOpenChange }
}

/** Mocks du POST exercice (création) + du POST image (choix/retrait) ; renvoie les enregistrements. */
function mountHttpMocks({
  logImageCalls = undefined,
  logCreateCalls = undefined,
}: {
  logImageCalls?: Record<string, unknown>[]
  logCreateCalls?: Record<string, unknown>[]
} = {}) {
  server.use(
    ...mockMuscleCatalog(),
    imageLibraryHandler(),
    http.post(`${O}/api/v1/exercises/`, async ({ request }) => {
      const body = (await request.json()) as Record<string, unknown>
      logCreateCalls?.push(body)
      return HttpResponse.json({ ...baseExercise(), ...body, id: EXERCISE_ID }, { status: 201 })
    }),
    http.patch(`${O}/api/v1/exercises/:id/`, () => HttpResponse.json(baseExercise())),
    http.post(`${O}/api/v1/exercises/:id/image/`, async ({ request }) => {
      const contentType = request.headers.get('content-type') ?? ''
      let body: unknown
      if (contentType.startsWith('multipart/form-data')) {
        // Ne PAS lire le corps multipart (bloque sous MSW/Node) — le transport
        // est vérifié via le Content-Type et `buildImageUploadForm`.
        body = { multipart: true, contentType }
      } else {
        body = await request.json()
      }
      logImageCalls?.push(body as Record<string, unknown>)
      return HttpResponse.json(baseExercise())
    }),
  )
}

async function fillName(user: ReturnType<typeof userEvent.setup>, name = 'Curl biceps') {
  await user.type(screen.getByLabelText('Nom de l’exercice'), name)
}

describe('ExerciseFormDialog (F08 — photo d’exercice)', () => {
  it('création : choisit la photo de bibliothèque → POST exercice + POST image avec library_slug', async () => {
    const imageCalls: Record<string, unknown>[] = []
    const createCalls: Record<string, unknown>[] = []
    mountHttpMocks({ logImageCalls: imageCalls, logCreateCalls: createCalls })
    const { onOpenChange } = renderDialog(null)
    const user = userEvent.setup()

    await fillName(user)
    await user.click(
      await screen.findByRole('button', { name: 'Choisir la photo « Squat barre »' }),
    )
    await user.click(screen.getByRole('button', { name: 'Créer l’exercice' }))

    await waitFor(() => expect(imageCalls).toEqual([{ library_slug: 'barbell-squat' }]))
    expect(createCalls).toHaveLength(1)
    expect((await screen.findAllByText('Exercice créé.')).length).toBeGreaterThan(0)
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it('création : fichier trop volumineux → erreur inline, aucun appel réseau de photo', async () => {
    const createCalls: Record<string, unknown>[] = []
    const imageCalls: Record<string, unknown>[] = []
    mountHttpMocks({ logCreateCalls: createCalls, logImageCalls: imageCalls })
    renderDialog(null)
    const user = userEvent.setup()

    await fillName(user)
    const bigFile = new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'trop-gros.jpg', {
      type: 'image/jpeg',
    })
    await user.upload(screen.getByLabelText(/uploader une photo/i), bigFile)

    expect(await screen.findByText('Photo trop volumineuse (5 Mo maximum).')).toBeInTheDocument()
    expect(createCalls).toHaveLength(0)
    expect(imageCalls).toHaveLength(0)
  })

  it('création : type de fichier non supporté → erreur inline', async () => {
    mountHttpMocks({})
    renderDialog(null)
    const user = userEvent.setup()

    await fillName(user)
    const pdfFile = new File(['fake'], 'document.pdf', { type: 'application/pdf' })
    // fireEvent contourne le filtre `accept` — test l'auto-validation du handler
    // (défense en profondeur, pas le filtre navigateur).
    fireEvent.change(screen.getByLabelText(/uploader une photo/i), {
      target: { files: [pdfFile] },
    })

    expect(
      await screen.findByText('Type de photo non supporté : attendu JPEG, PNG ou WebP.'),
    ).toBeInTheDocument()
  })

  it('édition : photo de bibliothèque inchangée → aucun appel image (update seul)', async () => {
    const imageCalls: Record<string, unknown>[] = []
    mountHttpMocks({ logImageCalls: imageCalls })
    renderDialog(
      baseExercise({ image_url: LIBRARY_ENTRY.url, image_library_slug: 'barbell-squat' }),
    )
    const user = userEvent.setup()

    // La photo courante est affichée ; la galerie marque la photo courante.
    expect((await screen.findByAltText('Photo de l’exercice')).getAttribute('src')).toBe(
      LIBRARY_ENTRY.url,
    )

    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))

    await waitFor(() => expect(imageCalls).toHaveLength(0))
    expect((await screen.findAllByText('Exercice mis à jour.')).length).toBeGreaterThan(0)
  })

  it('édition : nouvelle photo de bibliothèque → POST image avec le slug choisi', async () => {
    const imageCalls: Record<string, unknown>[] = []
    mountHttpMocks({ logImageCalls: imageCalls })
    renderDialog(
      baseExercise({ image_url: LIBRARY_ENTRY.url, image_library_slug: 'barbell-squat' }),
    )
    const user = userEvent.setup()

    // On choisit une AUTRE photo de la bibliothèque (le slug change).
    await user.click(
      await screen.findByRole('button', { name: 'Choisir la photo « Curl haltère »' }),
    )
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))

    await waitFor(() => expect(imageCalls).toEqual([{ library_slug: 'dumbbell-bicep-curl' }]))
  })

  it('édition : retirer la photo → POST image avec library_slug null', async () => {
    const imageCalls: Record<string, unknown>[] = []
    mountHttpMocks({ logImageCalls: imageCalls })
    renderDialog(
      baseExercise({ image_url: LIBRARY_ENTRY.url, image_library_slug: 'barbell-squat' }),
    )
    const user = userEvent.setup()

    await user.click(await screen.findByRole('button', { name: 'Retirer la photo actuelle' }))
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))

    await waitFor(() => expect(imageCalls).toEqual([{ library_slug: null }]))
  })

  it('édition : photo upload conservée → aucun appel image au submit', async () => {
    const imageCalls: Record<string, unknown>[] = []
    mountHttpMocks({ logImageCalls: imageCalls })
    renderDialog(
      baseExercise({
        image_url: '/media/exercise-images/upload/abc.jpg',
        image_library_slug: null,
        animation_url: null,
        instructions: [],
        equipment: '',
        body_part: '',
        category: '',
      }),
    )
    const user = userEvent.setup()

    // La photo actuelle s’affiche, la note « photo conservée » est visible.
    expect(await screen.findByText('La photo actuelle sera conservée.')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))

    await waitFor(() => expect(imageCalls).toHaveLength(0))
    expect((await screen.findAllByText('Exercice mis à jour.')).length).toBeGreaterThan(0)
  })

  it('édition : upload multipart → POST image multipart (Transport : FormData)', async () => {
    const imageCalls: Record<string, unknown>[] = []
    mountHttpMocks({ logImageCalls: imageCalls })
    renderDialog(
      baseExercise({
        image_url: '/media/exercise-images/upload/abc.jpg',
        image_library_slug: null,
        animation_url: null,
        instructions: [],
        equipment: '',
        body_part: '',
        category: '',
      }),
    )
    const user = userEvent.setup()

    const file = new File(['fake-image'], 'squat-perso.jpg', { type: 'image/jpeg' })
    await user.upload(screen.getByLabelText(/uploader une photo/i), file)

    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))

    await waitFor(() => expect(imageCalls.length).toBe(1))
    expect(imageCalls[0]).toMatchObject({ multipart: true })
    expect(imageCalls[0]).toHaveProperty(
      'contentType',
      expect.stringContaining('multipart/form-data'),
    )
  })
})
