import { delay, http, HttpResponse } from 'msw'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import type { Exercise, ExerciseFacets } from '@/features/exercises/exerciseApi'
import { TEST_API_ORIGIN } from '@/test/api-origin'
import { renderWithProviders } from '@/test/render'
import { server } from '@/test/server'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

// Import dynamique APRÈS le stub : le client d'API résout l'origine au chargement du module.
const { ExercisePickerDialog } = await import('./ExercisePickerDialog')

const O = TEST_API_ORIGIN

/** Exercice complet (contrat `Exercise` du schéma généré) avec sa taxonomie. */
function exerciseFixture(overrides: Partial<Exercise> & { id: string; name: string }): Exercise {
  return {
    description: '',
    movement_type: 'compound',
    is_global: true,
    is_archived: false,
    muscles: [],
    image_url: null,
    image_library_slug: null,
    animation_url: null,
    instructions: [],
    equipment: 'barbell',
    body_part: 'chest',
    category: 'strength',
    editable: false,
    created_at: '2026-11-16T08:00:00Z',
    updated_at: '2026-11-16T08:00:00Z',
    ...overrides,
  }
}

const EX_SQUAT = exerciseFixture({ id: 'ex-squat', name: 'Squat barre' })
const EX_PUSH = exerciseFixture({ id: 'ex-push', name: 'Développé couché' })
const EX_ROW = exerciseFixture({
  id: 'ex-row',
  name: 'Rowing',
  body_part: 'back',
  movement_type: 'isolation',
})

const ALL_EXERCISES = [EX_SQUAT, EX_PUSH, EX_ROW]

/** Facettes backend (`GET /exercises/facets/`, schéma `ExerciseFacets`). */
const FACETS: ExerciseFacets = {
  body_parts: ['back', 'chest'],
  equipment: ['barbell', 'body weight'],
  categories: ['calisthenics', 'strength'],
}

function facetsHandler() {
  return http.get(`${O}/api/v1/exercises/facets/`, () => HttpResponse.json(FACETS))
}

/**
 * Bibliothèque paginée simulée : 2 exercices par page, `next` tant qu'il en
 * reste (le composant demande `page_size=50`, la fixture pagine plus serré
 * pour couvrir « Charger plus »). Filtre la recherche texte côté serveur.
 */
function listHandler({ onQuery }: { onQuery?: (params: URLSearchParams) => void } = {}) {
  return http.get(`${O}/api/v1/exercises/`, ({ request }) => {
    const url = new URL(request.url)
    onQuery?.(url.searchParams)
    const page = Number(url.searchParams.get('page') ?? '1')
    const search = url.searchParams.get('search')
    let results = ALL_EXERCISES
    if (search) {
      const needle = search.toLowerCase()
      results = results.filter((exercise) => exercise.name.toLowerCase().includes(needle))
    }
    const start = (page - 1) * 2
    const pageResults = results.slice(start, start + 2)
    const hasNext = start + 2 < results.length
    return HttpResponse.json({
      count: results.length,
      next: hasNext ? `${O}/api/v1/exercises/?page=${page + 1}` : null,
      previous: null,
      results: pageResults,
    })
  })
}

interface RenderPickerOptions {
  open?: boolean
  addedExerciseIds?: readonly string[]
  onSelect?: (exercise: Exercise) => void
  onOpenChange?: (open: boolean) => void
}

function renderPicker({
  open = true,
  addedExerciseIds = [],
  onSelect = vi.fn(),
  onOpenChange = vi.fn(),
}: RenderPickerOptions = {}) {
  return renderWithProviders([
    {
      path: '*',
      element: (
        <ExercisePickerDialog
          open={open}
          onOpenChange={onOpenChange}
          addedExerciseIds={addedExerciseIds}
          onSelect={onSelect}
        />
      ),
    },
  ])
}

const searchBox = () => screen.getByRole('searchbox', { name: 'Rechercher un exercice' })

describe('ExercisePickerDialog (F08 — prescription openGym)', () => {
  it('ouvre sur la bibliothèque : page_size 50, non archivés, total affiché', async () => {
    const seen: URLSearchParams[] = []
    server.use(listHandler({ onQuery: (params) => seen.push(params) }), facetsHandler())
    renderPicker()

    // La fixture pagine à 2 par page : la première page affiche 2 exercices.
    expect(await screen.findByText('Squat barre')).toBeInTheDocument()
    expect(screen.getByText('Développé couché')).toBeInTheDocument()
    expect(screen.getByText('3 exercice(s)')).toBeInTheDocument()

    const first = seen[0]
    expect(first.get('page')).toBe('1')
    expect(first.get('page_size')).toBe('50')
    expect(first.get('is_archived')).toBe('false')
  })

  it('recherche côté serveur avec anti-rebond : un seul appel par saisie', async () => {
    const seenSearches: (string | null)[] = []
    server.use(
      listHandler({ onQuery: (params) => seenSearches.push(params.get('search')) }),
      facetsHandler(),
    )
    renderPicker()
    await screen.findByText('Squat barre')
    const user = userEvent.setup()

    await user.type(searchBox(), 'squat')

    // Après l'anti-rebond (~300 ms), le backend a reçu le terme complet.
    await waitFor(() => expect(seenSearches).toContain('squat'))
    // L'anti-rebond ne transmet pas les préfixes intermédiaires ('s', 'sq', …).
    expect(seenSearches.filter((term) => term === 's' || term === 'sq')).toHaveLength(0)
    // La liste filtrée remplace la précédente (`keepPreviousData` pendant le vol).
    expect(screen.getByText('Squat barre')).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByText('Développé couché')).not.toBeInTheDocument())
    expect(screen.getByText('1 exercice(s)')).toBeInTheDocument()
  })

  it('filtre par zone corporelle : option issue des facettes, paramètre `body_part`', async () => {
    const seen: URLSearchParams[] = []
    server.use(listHandler({ onQuery: (params) => seen.push(params) }), facetsHandler())
    renderPicker()
    await screen.findByText('Squat barre')
    const user = userEvent.setup()

    await user.click(screen.getByRole('combobox', { name: 'Zone corporelle' }))
    await user.click(await screen.findByRole('option', { name: 'back' }))

    await waitFor(() =>
      expect(seen.some((params) => params.get('body_part') === 'back')).toBe(true),
    )
  })

  it('« Charger plus » accumule la page suivante et conserve le total', async () => {
    const seenPages: (string | null)[] = []
    server.use(
      listHandler({ onQuery: (params) => seenPages.push(params.get('page')) }),
      facetsHandler(),
    )
    renderPicker()
    await screen.findByText('Squat barre')
    expect(screen.getByText('3 exercice(s)')).toBeInTheDocument()
    const user = userEvent.setup()

    await user.click(screen.getByRole('button', { name: 'Charger plus' }))

    // La page 2 s'ajoute à la page 1 (accumulation), le total reste 3.
    expect(await screen.findByText('Rowing')).toBeInTheDocument()
    expect(screen.getByText('Squat barre')).toBeInTheDocument()
    expect(screen.getByText('Développé couché')).toBeInTheDocument()
    expect(screen.getByText('3 exercice(s)')).toBeInTheDocument()
    expect(seenPages).toContain('2')
    // Plus de page suivante : le bouton disparaît.
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Charger plus' })).not.toBeInTheDocument(),
    )
  })

  it('sélection (clic puis Entrée) : émet l’exercice et ferme le dialogue', async () => {
    server.use(listHandler(), facetsHandler())
    const onSelect = vi.fn()
    const onOpenChange = vi.fn()
    renderPicker({ onSelect, onOpenChange })
    await screen.findByText('Squat barre')
    const user = userEvent.setup()

    await user.click(screen.getByRole('button', { name: /Squat barre/ }))

    expect(onSelect).toHaveBeenCalledTimes(1)
    expect(onSelect.mock.calls[0][0]).toMatchObject({ id: 'ex-squat', name: 'Squat barre' })
    expect(onOpenChange).toHaveBeenCalledWith(false)

    // Entrée sur un autre exercice : même comportement (bouton natif).
    const pushButton = screen.getByRole('button', { name: /Développé couché/ })
    pushButton.focus()
    await user.keyboard('{Enter}')
    expect(onSelect).toHaveBeenCalledTimes(2)
    expect(onSelect.mock.calls[1][0]).toMatchObject({ id: 'ex-push' })
  })

  it('exercice déjà ajouté : ligne désactivée avec le badge « déjà ajouté »', async () => {
    server.use(listHandler(), facetsHandler())
    const onSelect = vi.fn()
    renderPicker({ addedExerciseIds: ['ex-squat'], onSelect })
    await screen.findByText('Squat barre')
    const user = userEvent.setup()

    const squatItem = screen.getByRole('button', { name: /Squat barre/ })
    expect(squatItem).toBeDisabled()
    expect(within(squatItem).getByText('déjà ajouté')).toBeInTheDocument()

    // Les autres exercices restent sélectionnables.
    await user.click(screen.getByRole('button', { name: /Développé couché/ }))
    expect(onSelect).toHaveBeenCalledTimes(1)
    expect(onSelect.mock.calls[0][0]).toMatchObject({ id: 'ex-push' })
  })

  it('état vide : message explicite quand aucun résultat', async () => {
    server.use(listHandler(), facetsHandler())
    renderPicker()
    await screen.findByText('Squat barre')
    const user = userEvent.setup()

    await user.type(searchBox(), 'zzz-aucun-resultat')

    expect(
      await screen.findByText('Aucun exercice ne correspond à cette recherche.'),
    ).toBeInTheDocument()
    expect(screen.getByText('0 exercice(s)')).toBeInTheDocument()
  })

  it('état de chargement : squelettes tant que la première page n’est pas résolue', async () => {
    server.use(
      http.get(`${O}/api/v1/exercises/`, async () => {
        await delay(150)
        return HttpResponse.json({
          count: 1,
          next: null,
          previous: null,
          results: [EX_SQUAT],
        })
      }),
      facetsHandler(),
    )
    renderPicker()

    const results = screen.getByTestId('exercise-picker-results')
    expect(results).toHaveAttribute('aria-busy', 'true')
    expect(screen.getByText('Chargement des exercices…')).toBeInTheDocument()

    expect(await screen.findByText('Squat barre')).toBeInTheDocument()
    expect(results).toHaveAttribute('aria-busy', 'false')
  })

  it('erreur : message + « Réessayer » relance la requête', async () => {
    let shouldFail = true
    server.use(
      http.get(`${O}/api/v1/exercises/`, () => {
        if (shouldFail) {
          return HttpResponse.json(
            { error: { code: 'server_error', message: 'Erreur interne.' } },
            { status: 500 },
          )
        }
        return HttpResponse.json({
          count: 1,
          next: null,
          previous: null,
          results: [EX_SQUAT],
        })
      }),
      facetsHandler(),
    )
    renderPicker()

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Impossible de charger les exercices.',
    )
    const user = userEvent.setup()
    shouldFail = false
    await user.click(screen.getByRole('button', { name: 'Réessayer' }))

    expect(await screen.findByText('Squat barre')).toBeInTheDocument()
  })

  it('média du résultat : boucle vidéo quand l’exercice a une animation', async () => {
    server.use(
      http.get(`${O}/api/v1/exercises/`, () =>
        HttpResponse.json({
          count: 2,
          next: null,
          previous: null,
          results: [
            exerciseFixture({
              id: 'ex-anim',
              name: 'Rowing animé',
              animation_url: '/media/exercise-media/clip/x.mp4',
            }),
            // Sans média : placeholder neutre (aucune image inventée).
            EX_SQUAT,
          ],
        }),
      ),
      facetsHandler(),
    )
    renderPicker()

    // Animation présente → vidéo en boucle (composant F08 réutilisé tel quel).
    expect(await screen.findByLabelText('Image de l’exercice « Rowing animé »')).toBeInTheDocument()
    expect(document.querySelectorAll('video')).toHaveLength(1)
    // Exercice sans média : pas de vidéo dans sa ligne.
    const squatItem = screen.getByRole('button', { name: /Squat barre/ })
    expect(squatItem.querySelector('video')).toBeNull()
  })
})
