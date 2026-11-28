import { http, HttpResponse } from 'msw'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { TEST_API_ORIGIN } from '@/test/api-origin'
import { renderWithProviders } from '@/test/render'
import { server } from '@/test/server'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

const O = TEST_API_ORIGIN

const ENTRY_SQUAT = {
  id: '11111111-1111-4111-8111-111111111111',
  slug: 'squat-peak',
  label: 'Barbell Back Squat (peak)',
  order: 1,
  url: '/media/exercise-images/library/squat-peak.webp',
}
const ENTRY_DEADLIFT = {
  id: '22222222-2222-4222-8222-222222222222',
  slug: 'deadlift-peak',
  label: 'Barbell Deadlift (peak)',
  order: 2,
  url: '/media/exercise-images/library/deadlift-peak.webp',
}
const ENTRY_PULLUP = {
  id: '33333333-3333-4333-8333-333333333333',
  slug: 'pull-up-peak',
  label: 'Pull-Up (peak)',
  order: 3,
  url: '/media/exercise-images/library/pull-up-peak.webp',
}

const ALL_ENTRIES = [ENTRY_SQUAT, ENTRY_DEADLIFT, ENTRY_PULLUP]

function libraryHandler({ onSearch }: { onSearch?: (search: string | null) => void } = {}) {
  return http.get(`${O}/api/v1/exercises/images/library/`, ({ request }) => {
    const search = new URL(request.url).searchParams.get('search')
    onSearch?.(search)
    if (!search) return HttpResponse.json(ALL_ENTRIES)
    const needle = search.toLowerCase()
    return HttpResponse.json(
      ALL_ENTRIES.filter(
        (entry) =>
          entry.label.toLowerCase().includes(needle) || entry.slug.toLowerCase().includes(needle),
      ),
    )
  })
}

interface RenderPickerOptions {
  value?: ExerciseImageDraft
  currentUrl?: string | null
  currentLibrarySlug?: string | null
  onChange?: (next: ExerciseImageDraft) => void
}

function renderPicker({
  value = { kind: 'none' },
  currentUrl = null,
  currentLibrarySlug = null,
  onChange = vi.fn(),
}: RenderPickerOptions = {}) {
  renderWithProviders([
    {
      path: '*',
      element: (
        <ExerciseImagePicker
          currentUrl={currentUrl}
          currentLibrarySlug={currentLibrarySlug}
          value={value}
          onChange={onChange}
        />
      ),
    },
  ])
  return { onChange }
}

// Import dynamique APRÈS le stub d'environnement : le client d'API résout l'origine au chargement.
const { ExerciseImagePicker } = await import('./ExerciseImagePicker')
type ExerciseImageDraft = import('./ExerciseImagePicker').ExerciseImageDraft

describe('ExerciseImagePicker (F08 — browse/recherche de la bibliothèque)', () => {
  it('parcourt toute la bibliothèque sans recherche', async () => {
    server.use(libraryHandler())
    renderPicker()

    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Choisir la photo « Barbell Back Squat (peak) »' }),
      ).toBeInTheDocument(),
    )
    expect(
      screen.getByRole('button', { name: 'Choisir la photo « Barbell Deadlift (peak) »' }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Choisir la photo « Pull-Up (peak) »' }),
    ).toBeInTheDocument()
    expect(screen.getByText('3 photos')).toBeInTheDocument()
  })

  it('recherche côté backend : transmet ?search= et filtre la grille', async () => {
    const seenSearches: (string | null)[] = []
    server.use(libraryHandler({ onSearch: (search) => seenSearches.push(search) }))
    renderPicker()
    const user = userEvent.setup()

    await user.type(screen.getByRole('searchbox', { name: 'Rechercher une photo' }), 'squat')

    // `placeholderData: keepPreviousData` conserve la grille précédente : on
    // attend que la grille filtre (autres entrées absentes) AVANT les assertions.
    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: 'Choisir la photo « Barbell Deadlift (peak) »' }),
      ).not.toBeInTheDocument(),
    )
    expect(
      screen.getByRole('button', { name: 'Choisir la photo « Barbell Back Squat (peak) »' }),
    ).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Choisir la photo « Pull-Up (peak) »' }),
    ).not.toBeInTheDocument()
    // Le backend a reçu le texte recherché (pas seulement le frontend).
    expect(seenSearches).toContain('squat')
    expect(screen.getByText('1 photo')).toBeInTheDocument()
  })

  it('requête sans résultat : état vide explicite avec le terme recherché', async () => {
    server.use(libraryHandler())
    renderPicker()
    const user = userEvent.setup()

    await user.type(
      screen.getByRole('searchbox', { name: 'Rechercher une photo' }),
      'zzz-aucun-resultat',
    )

    await waitFor(() =>
      expect(
        screen.getByText('Aucune photo ne correspond à « zzz-aucun-resultat ».'),
      ).toBeInTheDocument(),
    )
  })

  it('bouton effacer : remet la liste complète', async () => {
    server.use(libraryHandler())
    renderPicker()
    const user = userEvent.setup()

    await user.type(screen.getByRole('searchbox', { name: 'Rechercher une photo' }), 'squat')
    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: 'Choisir la photo « Pull-Up (peak) »' }),
      ).not.toBeInTheDocument(),
    )

    await user.click(screen.getByRole('button', { name: 'Effacer la recherche' }))

    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Choisir la photo « Pull-Up (peak) »' }),
      ).toBeInTheDocument(),
    )
    expect(screen.getByText('3 photos')).toBeInTheDocument()
  })

  it('sélection après filtrage : le clic émet kind library avec le slug', async () => {
    server.use(libraryHandler())
    const { onChange } = renderPicker()
    const user = userEvent.setup()

    await user.type(screen.getByRole('searchbox', { name: 'Rechercher une photo' }), 'squat')
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Choisir la photo « Barbell Back Squat (peak) »' }),
      ).toBeInTheDocument(),
    )
    await user.click(
      screen.getByRole('button', { name: 'Choisir la photo « Barbell Back Squat (peak) »' }),
    )
    expect(onChange).toHaveBeenCalledWith({ kind: 'library', slug: 'squat-peak' })
  })

  it('désélection d’une entrée cochée : kind none', async () => {
    server.use(libraryHandler())
    const { onChange } = renderPicker({
      value: { kind: 'library', slug: 'pull-up-peak' },
      currentUrl: ENTRY_PULLUP.url,
      currentLibrarySlug: 'pull-up-peak',
    })
    const user = userEvent.setup()

    const button = await screen.findByRole('button', {
      name: 'Choisir la photo « Pull-Up (peak) »',
    })
    await user.click(button)
    expect(onChange).toHaveBeenCalledWith({ kind: 'none' })
  })

  it('erreur de chargement : affiche le message d’erreur', async () => {
    server.use(
      http.get(`${O}/api/v1/exercises/images/library/`, () =>
        HttpResponse.json({ detail: 'boom' }, { status: 500 }),
      ),
    )
    renderPicker()

    expect(
      await screen.findByText(
        'Impossible de charger la bibliothèque — vous pouvez uploader une photo.',
      ),
    ).toBeInTheDocument()
  })

  it('bibliothèque vide (sans recherche) : état vide neutre', async () => {
    server.use(http.get(`${O}/api/v1/exercises/images/library/`, () => HttpResponse.json([])))
    renderPicker()

    expect(await screen.findByText('Aucune photo dans la bibliothèque.')).toBeInTheDocument()
  })
})
