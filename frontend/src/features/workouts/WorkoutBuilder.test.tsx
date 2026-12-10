import { http, HttpResponse } from 'msw'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import type { Exercise, ExerciseFacets } from '@/features/exercises/exerciseApi'
import { TEST_API_ORIGIN } from '@/test/api-origin'
import { renderWithProviders } from '@/test/render'
import { server } from '@/test/server'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

// Import dynamique APRÈS le stub : le client d'API résout l'origine au chargement du module.
const { WorkoutBuilder } = await import('./WorkoutBuilder')
type Workout = import('./workoutApi').Workout

const O = TEST_API_ORIGIN
const WORKOUT_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'

const EX1 = { id: 'ex-0001', name: 'Développé couché', movement_type: 'compound' as const }

/** Exercice complet de la bibliothèque (picker du constructeur). */
const EX_FULL: Exercise = {
  id: 'ex-squat',
  name: 'Squat barre',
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
  body_part: 'legs',
  category: 'strength',
  editable: false,
  created_at: '2026-11-16T08:00:00Z',
  updated_at: '2026-11-16T08:00:00Z',
}

/** Facettes du picker (`GET /exercises/facets/`, schéma `ExerciseFacets`). */
const FACETS: ExerciseFacets = {
  body_parts: ['back', 'chest', 'legs'],
  equipment: ['barbell'],
  categories: ['strength'],
}

/** Plan existant avec la prescription openGym. */
const WORKOUT: Workout = {
  id: WORKOUT_ID,
  name: 'Push — semaine 3',
  athlete: null,
  notes: '',
  exercises: [
    {
      id: 'line-1',
      exercise: EX1,
      order: 1,
      target_sets: 4,
      target_reps: 8,
      target_seconds: null,
      target_weight: null,
      rest_seconds: 90,
      parameters: null,
    },
  ],
  editable: true,
  created_at: '2026-11-16T08:00:00Z',
  updated_at: '2026-11-16T09:00:00Z',
}

/** Handlers d'enregistrement : PATCH méta + PUT de remplacement (corps capturé). */
function saveHandlers(onReplaced: (exercises: unknown[]) => void) {
  return [
    http.patch(`${O}/api/v1/workouts/:id/`, () => HttpResponse.json(WORKOUT)),
    http.put(`${O}/api/v1/workouts/:id/exercises/`, async ({ request }) => {
      const body = (await request.json()) as { exercises: unknown[] }
      onReplaced(body.exercises)
      return HttpResponse.json(WORKOUT.exercises)
    }),
  ]
}

function renderBuilder(workout: Workout = WORKOUT, onBack = vi.fn()) {
  server.use(
    // Le constructeur charge les sportifs autorisés (sélecteur « sans sportif »).
    http.get(`${O}/api/v1/athletes/`, () =>
      HttpResponse.json({ count: 0, next: null, previous: null, results: [] }),
    ),
  )
  renderWithProviders([
    { path: '*', element: <WorkoutBuilder workout={workout} onBack={onBack} /> },
  ])
  return { onBack }
}

const builderTitle = () => screen.findByText('Constructeur d’entraînement')

describe('WorkoutBuilder (F08 — prescription openGym)', () => {
  it('charge un plan existant : mode temps, durée, poids et repos reflétés', async () => {
    const workout: Workout = {
      ...WORKOUT,
      exercises: [
        {
          id: 'line-1',
          exercise: EX1,
          order: 1,
          target_sets: 3,
          target_reps: null,
          target_seconds: 40,
          target_weight: 20.5,
          rest_seconds: 120,
          parameters: null,
        },
      ],
    }
    renderBuilder(workout)

    await builderTitle()
    // Mode « temps » : la ligne existante porte une durée (target_seconds).
    expect(screen.getByRole('radio', { name: 'Temps' })).toBeChecked()
    expect(screen.getByRole('radio', { name: 'Répétitions' })).not.toBeChecked()
    // Le champ reps est absent en mode temps ; les autres champs reflètent le plan.
    expect(
      screen.queryByLabelText('Répétitions cibles de Développé couché'),
    ).not.toBeInTheDocument()
    expect(screen.getByLabelText('Durée cible (secondes) de Développé couché')).toHaveValue(40)
    expect(screen.getByLabelText('Poids cible (kg) de Développé couché')).toHaveValue(20.5)
    expect(screen.getByLabelText('Repos (secondes) de Développé couché')).toHaveValue(120)
    expect(screen.getByLabelText('Séries cibles de Développé couché')).toHaveValue(3)
  })

  it('édition séries / poids / repos : le PUT envoie les 4 champs (nombre ou null)', async () => {
    let replaced: unknown[] | null = null
    server.use(...saveHandlers((exercises) => (replaced = exercises)))
    const { onBack } = renderBuilder()
    await builderTitle()
    const user = userEvent.setup()

    // Séries et poids : fireEvent.change (valeurs déterministes — les états
    // intermédiaires des inputs number contrôlés ne sont pas fiables via
    // userEvent sous jsdom, surtout après un `clear` qui re-rend à « 0 »).
    fireEvent.change(screen.getByLabelText('Séries cibles de Développé couché'), {
      target: { value: '5' },
    })
    fireEvent.change(screen.getByLabelText('Poids cible (kg) de Développé couché'), {
      target: { value: '22.5' },
    })
    const rest = screen.getByLabelText('Repos (secondes) de Développé couché')
    await user.clear(rest)
    await user.type(rest, '60')

    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))

    await waitFor(() =>
      expect(replaced).toEqual([
        {
          exercise: EX1.id,
          target_sets: 5,
          target_reps: 8,
          target_seconds: null,
          target_weight: 22.5,
          rest_seconds: 60,
        },
      ]),
    )
    expect(onBack).toHaveBeenCalled()
  })

  it('bascule de mode reps → temps : XOR garanti (reps vidés, durée saisie)', async () => {
    let replaced: unknown[] | null = null
    server.use(...saveHandlers((exercises) => (replaced = exercises)))
    renderBuilder()
    await builderTitle()
    const user = userEvent.setup()

    // Mode reps par défaut : 8 répétitions présentes.
    expect(screen.getByLabelText('Répétitions cibles de Développé couché')).toHaveValue(8)

    await user.click(screen.getByRole('radio', { name: 'Temps' }))

    // Bascule : le champ reps est remplacé par le champ durée, VIDE (XOR).
    expect(
      screen.queryByLabelText('Répétitions cibles de Développé couché'),
    ).not.toBeInTheDocument()
    const seconds = screen.getByLabelText('Durée cible (secondes) de Développé couché')
    expect(seconds).toHaveValue(null)
    await user.type(seconds, '45')

    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))

    await waitFor(() =>
      expect(replaced).toEqual([
        {
          exercise: EX1.id,
          target_sets: 4,
          target_reps: null,
          target_seconds: 45,
          target_weight: null,
          rest_seconds: 90,
        },
      ]),
    )
  })

  it('bascule de mode temps → reps : la durée est vidée (XOR dans l’autre sens)', async () => {
    const workout: Workout = {
      ...WORKOUT,
      exercises: [
        {
          id: 'line-1',
          exercise: EX1,
          order: 1,
          target_sets: 3,
          target_reps: null,
          target_seconds: 40,
          target_weight: null,
          rest_seconds: null,
          parameters: null,
        },
      ],
    }
    let replaced: unknown[] | null = null
    server.use(...saveHandlers((exercises) => (replaced = exercises)))
    renderBuilder(workout)
    await builderTitle()
    const user = userEvent.setup()

    await user.click(screen.getByRole('radio', { name: 'Répétitions' }))

    // La durée est remplacée par le champ reps, vide.
    expect(
      screen.queryByLabelText('Durée cible (secondes) de Développé couché'),
    ).not.toBeInTheDocument()
    expect(screen.getByLabelText('Répétitions cibles de Développé couché')).toHaveValue(null)

    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))

    await waitFor(() =>
      expect(replaced).toEqual([
        {
          exercise: EX1.id,
          target_sets: 3,
          target_reps: null,
          target_seconds: null,
          target_weight: null,
          rest_seconds: null,
        },
      ]),
    )
  })

  it('effacer un champ optionnel envoie null (reps et repos)', async () => {
    let replaced: unknown[] | null = null
    server.use(...saveHandlers((exercises) => (replaced = exercises)))
    renderBuilder()
    await builderTitle()
    const user = userEvent.setup()

    await user.clear(screen.getByLabelText('Répétitions cibles de Développé couché'))
    await user.clear(screen.getByLabelText('Repos (secondes) de Développé couché'))

    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))

    // « Séries seules » : reps/temps/poids/repos à null (contrat : autorisé).
    await waitFor(() =>
      expect(replaced).toEqual([
        {
          exercise: EX1.id,
          target_sets: 4,
          target_reps: null,
          target_seconds: null,
          target_weight: null,
          rest_seconds: null,
        },
      ]),
    )
  })

  const invalidCases: Array<[label: string, value: string, message: string]> = [
    ['Séries cibles de Développé couché', '11', 'Chaque ligne doit prévoir entre 1 et 10 séries.'],
    [
      'Répétitions cibles de Développé couché',
      '101',
      'Les répétitions d’une ligne doivent être comprises entre 1 et 100',
    ],
    [
      'Poids cible (kg) de Développé couché',
      '10000',
      'Le poids d’une ligne doit être compris entre 0 et 9 999,99 kg',
    ],
    [
      'Repos (secondes) de Développé couché',
      '3601',
      'Le repos d’une ligne doit être compris entre 0 et 3 600 secondes',
    ],
  ]

  it.each(invalidCases)('validation bloquante : %s = %s', async (label, value, message) => {
    let putSent = false
    server.use(
      http.patch(`${O}/api/v1/workouts/:id/`, () => HttpResponse.json(WORKOUT)),
      http.put(`${O}/api/v1/workouts/:id/exercises/`, () => {
        putSent = true
        return HttpResponse.json([])
      }),
    )
    renderBuilder()
    await builderTitle()
    const user = userEvent.setup()

    const input = screen.getByLabelText(label)
    await user.clear(input)
    await user.type(input, value)
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(message)
    expect(putSent).toBe(false)
  })

  it('validation bloquante : durée hors plage (4 s < 5) en mode temps', async () => {
    let putSent = false
    server.use(
      http.patch(`${O}/api/v1/workouts/:id/`, () => HttpResponse.json(WORKOUT)),
      http.put(`${O}/api/v1/workouts/:id/exercises/`, () => {
        putSent = true
        return HttpResponse.json([])
      }),
    )
    renderBuilder()
    await builderTitle()
    const user = userEvent.setup()

    await user.click(screen.getByRole('radio', { name: 'Temps' }))
    await user.type(screen.getByLabelText('Durée cible (secondes) de Développé couché'), '4')
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'La durée d’une ligne doit être comprise entre 5 et 3600 secondes',
    )
    expect(putSent).toBe(false)
  })

  it('validation bloquante : répétitions ET durée simultanées (données incohérentes)', async () => {
    const workout: Workout = {
      ...WORKOUT,
      exercises: [
        {
          id: 'line-1',
          exercise: EX1,
          order: 1,
          target_sets: 3,
          target_reps: 8,
          target_seconds: 40,
          target_weight: null,
          rest_seconds: null,
          parameters: null,
        },
      ],
    }
    let putSent = false
    server.use(
      http.patch(`${O}/api/v1/workouts/:id/`, () => HttpResponse.json(WORKOUT)),
      http.put(`${O}/api/v1/workouts/:id/exercises/`, () => {
        putSent = true
        return HttpResponse.json([])
      }),
    )
    renderBuilder(workout)
    await builderTitle()
    const user = userEvent.setup()

    // La donnée chargée est incohérente mais inchangée : le contrôle « dirty »
    // désactive Enregistrer. On modifie les séries (fireEvent.change : valeur
    // déterministe, sans ambiguïté de curseur après re-render à « 0 ») pour
    // activer la sauvegarde — la validation XOR doit alors bloquer l'envoi.
    fireEvent.change(screen.getByLabelText('Séries cibles de Développé couché'), {
      target: { value: '4' },
    })
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Une ligne ne peut pas prescrire à la fois des répétitions et une durée.',
    )
    expect(putSent).toBe(false)
  })

  it('le contrôle « dirty » inclut les nouveaux champs', async () => {
    renderBuilder()
    await builderTitle()
    const save = screen.getByRole('button', { name: 'Enregistrer' })
    expect(save).toBeDisabled()
    expect(screen.queryByText('Modifications non enregistrées')).not.toBeInTheDocument()

    // Modifier uniquement le poids (champ nouveau) suffit à activer.
    fireEvent.change(screen.getByLabelText('Poids cible (kg) de Développé couché'), {
      target: { value: '10' },
    })

    expect(save).toBeEnabled()
    expect(screen.getByText('Modifications non enregistrées')).toBeInTheDocument()
  })

  it('ajout depuis le picker : ligne créée avec les défauts openGym (3/10/repos 90)', async () => {
    server.use(
      http.get(`${O}/api/v1/exercises/`, () =>
        HttpResponse.json({ count: 1, next: null, previous: null, results: [EX_FULL] }),
      ),
      http.get(`${O}/api/v1/exercises/facets/`, () => HttpResponse.json(FACETS)),
    )
    renderBuilder({ ...WORKOUT, exercises: [] })
    await builderTitle()
    const user = userEvent.setup()

    await user.click(screen.getByRole('button', { name: /Ajouter un exercice/ }))
    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: /Squat barre/ }))

    // La ligne apparaît avec les défauts openGym du contrat.
    expect(screen.getByText('Squat barre')).toBeInTheDocument()
    expect(screen.getByLabelText('Séries cibles de Squat barre')).toHaveValue(3)
    expect(screen.getByLabelText('Répétitions cibles de Squat barre')).toHaveValue(10)
    expect(screen.getByLabelText('Repos (secondes) de Squat barre')).toHaveValue(90)
    expect(screen.getByLabelText('Poids cible (kg) de Squat barre')).toHaveValue(null)
    // Le dialogue s'est fermé après la sélection.
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('vider le plan : le PUT remplace par une liste vide', async () => {
    let replaced: unknown[] | null = null
    server.use(...saveHandlers((exercises) => (replaced = exercises)))
    renderBuilder()
    await builderTitle()
    const user = userEvent.setup()

    await user.click(screen.getByRole('button', { name: /Retirer Développé couché du plan/ }))
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))

    await waitFor(() => expect(replaced).toEqual([]))
  })
})
