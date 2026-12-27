import { http, HttpResponse } from 'msw'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { Toaster } from '@/components/ui/sonner'
import type { Exercise, ExerciseFacets } from '@/features/exercises/exerciseApi'
import { TEST_API_ORIGIN } from '@/test/api-origin'
import { renderWithProviders } from '@/test/render'
import { server } from '@/test/server'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

// Import dynamique APRÈS le stub : le client d'API résout l'origine au chargement du module.
const { WorkoutBuilder } = await import('./WorkoutBuilder')
type Workout = import('./workoutApi').Workout
type WorkoutExercise = import('./workoutApi').WorkoutExercise

const O = TEST_API_ORIGIN
const WORKOUT_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'

const EX1 = {
  id: 'ex-0001',
  name: 'Développé couché',
  movement_type: 'compound' as const,
  image_url: null,
  animation_url: null,
}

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
      pyramid: null,
      pyramid_weight: null,
      pyramid_rest: null,
      circuit: null,
      circuit_mode: null,
      circuit_rounds: null,
      circuit_gap: null,
      circuit_rest: null,
      circuit_every: null,
      circuit_count: null,
      circuit_cap: null,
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
          pyramid: null,
          pyramid_weight: null,
          pyramid_rest: null,
          circuit: null,
          circuit_mode: null,
          circuit_rounds: null,
          circuit_gap: null,
          circuit_rest: null,
          circuit_every: null,
          circuit_count: null,
          circuit_cap: null,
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
          pyramid: null,
          pyramid_weight: null,
          pyramid_rest: null,
          circuit: null,
          circuit_mode: null,
          circuit_rounds: null,
          circuit_gap: null,
          circuit_rest: null,
          circuit_every: null,
          circuit_count: null,
          circuit_cap: null,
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
          pyramid: null,
          pyramid_weight: null,
          pyramid_rest: null,
          circuit: null,
          circuit_mode: null,
          circuit_rounds: null,
          circuit_gap: null,
          circuit_rest: null,
          circuit_every: null,
          circuit_count: null,
          circuit_cap: null,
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
          pyramid: null,
          pyramid_weight: null,
          pyramid_rest: null,
          circuit: null,
          circuit_mode: null,
          circuit_rounds: null,
          circuit_gap: null,
          circuit_rest: null,
          circuit_every: null,
          circuit_count: null,
          circuit_cap: null,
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
          pyramid: null,
          pyramid_weight: null,
          pyramid_rest: null,
          circuit: null,
          circuit_mode: null,
          circuit_rounds: null,
          circuit_gap: null,
          circuit_rest: null,
          circuit_every: null,
          circuit_count: null,
          circuit_cap: null,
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
          pyramid: null,
          pyramid_weight: null,
          pyramid_rest: null,
          circuit: null,
          circuit_mode: null,
          circuit_rounds: null,
          circuit_gap: null,
          circuit_rest: null,
          circuit_every: null,
          circuit_count: null,
          circuit_cap: null,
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
          pyramid: null,
          pyramid_weight: null,
          pyramid_rest: null,
          circuit: null,
          circuit_mode: null,
          circuit_rounds: null,
          circuit_gap: null,
          circuit_rest: null,
          circuit_every: null,
          circuit_count: null,
          circuit_cap: null,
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

describe('WorkoutBuilder (F08 — « pyramid sets » openGym)', () => {
  /** Bascule « Pyramide » de la ligne (mode reps uniquement). */
  const pyramidSwitch = () =>
    screen.getByRole('switch', {
      name: 'Prescrire les répétitions série par série — Développé couché',
    })
  const repsCell = (n: number) =>
    screen.getByLabelText(`Répétitions de la série ${n} — Développé couché`)
  const weightCell = (n: number) =>
    screen.getByLabelText(`Poids (kg) de la série ${n} — Développé couché`)
  const restCell = (n: number) =>
    screen.getByLabelText(`Repos (s) de la série ${n} — Développé couché`)
  const maxButton = (n: number) =>
    screen.getByRole('button', {
      name: `Série ${n} : autant de répétitions que possible (Développé couché)`,
    })

  it('activation : la table par série apparaît, pré-remplie avec les reps uniformes', async () => {
    renderBuilder()
    await builderTitle()
    const user = userEvent.setup()

    expect(
      screen.queryByLabelText('Répétitions de la série 1 — Développé couché'),
    ).not.toBeInTheDocument()

    await user.click(pyramidSwitch())

    // 4 séries (target_sets du plan) → 4 cellules de reps pré-remplies avec 8.
    for (const n of [1, 2, 3, 4]) {
      expect(repsCell(n)).toHaveValue(8)
    }
    expect(
      screen.queryByLabelText('Répétitions de la série 5 — Développé couché'),
    ).not.toBeInTheDocument()
    expect(pyramidSwitch()).toBeChecked()
  })

  it('édition par série : reps, poids et repos partent dans le PUT (cellules vides = 0 / repli)', async () => {
    let replaced: unknown[] | null = null
    server.use(...saveHandlers((exercises) => (replaced = exercises)))
    renderBuilder()
    await builderTitle()
    const user = userEvent.setup()

    await user.click(pyramidSwitch())
    fireEvent.change(repsCell(1), { target: { value: '12' } })
    fireEvent.change(weightCell(1), { target: { value: '60' } })
    fireEvent.change(restCell(1), { target: { value: '120' } })

    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))

    // Cellules vides → 0 (« pas de plan », repli sur l'uniforme — openGym) ;
    // les champs uniformes restent envoyés (base du repli).
    await waitFor(() =>
      expect(replaced).toEqual([
        {
          exercise: EX1.id,
          target_sets: 4,
          target_reps: 8,
          target_seconds: null,
          target_weight: null,
          rest_seconds: 90,
          pyramid: [12, 8, 8, 8],
          pyramid_weight: [60, 0, 0, 0],
          pyramid_rest: [120, 0, 0, 0],
          circuit: null,
          circuit_mode: null,
          circuit_rounds: null,
          circuit_gap: null,
          circuit_rest: null,
          circuit_every: null,
          circuit_count: null,
          circuit_cap: null,
        },
      ]),
    )
  })

  it('« Max » par cellule : la cible vaut "max" dans le PUT', async () => {
    let replaced: unknown[] | null = null
    server.use(...saveHandlers((exercises) => (replaced = exercises)))
    renderBuilder()
    await builderTitle()
    const user = userEvent.setup()

    await user.click(pyramidSwitch())
    await user.click(maxButton(2))

    // La cellule bascule en « Max » : saisie numérique désactivée, bouton pressé.
    expect(repsCell(2)).toBeDisabled()
    expect(maxButton(2)).toHaveAttribute('aria-pressed', 'true')

    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))

    await waitFor(() =>
      expect(replaced).toEqual([expect.objectContaining({ pyramid: [8, 'max', 8, 8] })]),
    )
  })

  it('presets : remplissent les reps par série et ajustent le nombre de séries', async () => {
    let replaced: unknown[] | null = null
    server.use(...saveHandlers((exercises) => (replaced = exercises)))
    renderBuilder()
    await builderTitle()
    const user = userEvent.setup()

    await user.click(pyramidSwitch())
    await user.click(screen.getByRole('button', { name: 'Presets' }))
    await user.click(await screen.findByRole('menuitem', { name: '12 · 8 · 6 · Max · 12' }))

    // Le preset ajuste les séries à sa longueur (5) et remplit les cellules.
    expect(screen.getByLabelText('Séries cibles de Développé couché')).toHaveValue(5)
    expect(repsCell(1)).toHaveValue(12)
    expect(repsCell(5)).toHaveValue(12)
    expect(maxButton(4)).toHaveAttribute('aria-pressed', 'true')

    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))

    await waitFor(() =>
      expect(replaced).toEqual([
        expect.objectContaining({ target_sets: 5, pyramid: [12, 8, 6, 'max', 12] }),
      ]),
    )
  })

  it('changement de séries : la table se redimensionne (troncature + replis à null)', async () => {
    let replaced: unknown[] | null = null
    server.use(...saveHandlers((exercises) => (replaced = exercises)))
    renderBuilder()
    await builderTitle()
    const user = userEvent.setup()

    await user.click(pyramidSwitch())
    fireEvent.change(repsCell(1), { target: { value: '12' } })
    fireEvent.change(screen.getByLabelText('Séries cibles de Développé couché'), {
      target: { value: '2' },
    })

    // 4 → 2 séries : les cellules 3/4 sont tronquées.
    expect(repsCell(2)).toBeInTheDocument()
    expect(
      screen.queryByLabelText('Répétitions de la série 3 — Développé couché'),
    ).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))

    // Poids/repos par série vides → tout à zéro → null (« all zeros is no
    // field at all ») ; les séries uniformes portent la prescription.
    await waitFor(() =>
      expect(replaced).toEqual([
        {
          exercise: EX1.id,
          target_sets: 2,
          target_reps: 8,
          target_seconds: null,
          target_weight: null,
          rest_seconds: 90,
          pyramid: [12, 8],
          pyramid_weight: null,
          pyramid_rest: null,
          circuit: null,
          circuit_mode: null,
          circuit_rounds: null,
          circuit_gap: null,
          circuit_rest: null,
          circuit_every: null,
          circuit_count: null,
          circuit_cap: null,
        },
      ]),
    )
  })

  it('désactivation : retour au plat — pyramide null, poids/repos par série conservés', async () => {
    let replaced: unknown[] | null = null
    server.use(...saveHandlers((exercises) => (replaced = exercises)))
    renderBuilder()
    await builderTitle()
    const user = userEvent.setup()

    await user.click(pyramidSwitch())
    fireEvent.change(weightCell(1), { target: { value: '60' } })
    await user.click(pyramidSwitch())

    // Table masquée, toggle relâché.
    expect(
      screen.queryByLabelText('Poids (kg) de la série 1 — Développé couché'),
    ).not.toBeInTheDocument()
    expect(pyramidSwitch()).not.toBeChecked()

    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))

    // Contrairement à openGym, la désactivation NE PERD PAS les poids/repos
    // par série (le contrat API les accepte indépendamment de la pyramide).
    await waitFor(() =>
      expect(replaced).toEqual([
        expect.objectContaining({
          pyramid: null,
          pyramid_weight: [60, 0, 0, 0],
        }),
      ]),
    )
  })

  it('mode temps : bascule masquée et pyramide désactivée (réservée au mode reps)', async () => {
    let replaced: unknown[] | null = null
    server.use(...saveHandlers((exercises) => (replaced = exercises)))
    renderBuilder()
    await builderTitle()
    const user = userEvent.setup()

    await user.click(pyramidSwitch())
    await user.click(screen.getByRole('radio', { name: 'Temps' }))

    // La bascule disparaît en mode temps (contrat : pyramide interdite avec
    // une durée) et la pyramide active a été désactivée.
    expect(
      screen.queryByRole('switch', { name: /Prescrire les répétitions/ }),
    ).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))

    await waitFor(() =>
      expect(replaced).toEqual([
        expect.objectContaining({ target_reps: null, target_seconds: null, pyramid: null }),
      ]),
    )
  })

  it('validation bloquante : cellule de reps non renseignée', async () => {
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

    await user.click(pyramidSwitch())
    await user.clear(repsCell(1))
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Chaque série de la pyramide doit prévoir entre 1 et 100 répétitions',
    )
    expect(putSent).toBe(false)
  })

  it('chargement : pyramide existante reflétée, miniature de la ligne, dirty check', async () => {
    const workout: Workout = {
      ...WORKOUT,
      exercises: [
        {
          id: 'line-1',
          exercise: { ...EX1, animation_url: '/media/exercise-media/clip/line-1.mp4' },
          order: 1,
          target_sets: 4,
          target_reps: 12,
          target_seconds: null,
          target_weight: 60,
          rest_seconds: 120,
          pyramid: [12, 10, 8, 6],
          pyramid_weight: [60, 55, 50, 0],
          pyramid_rest: [120, 90, 60, 0],
          circuit: null,
          circuit_mode: null,
          circuit_rounds: null,
          circuit_gap: null,
          circuit_rest: null,
          circuit_every: null,
          circuit_count: null,
          circuit_cap: null,
          parameters: null,
        },
      ],
    }
    renderBuilder(workout)
    await builderTitle()

    // Toggle actif, cellules reflétées (reps, poids, repos par série).
    expect(pyramidSwitch()).toBeChecked()
    expect(repsCell(1)).toHaveValue(12)
    expect(repsCell(4)).toHaveValue(6)
    expect(weightCell(1)).toHaveValue(60)
    expect(weightCell(3)).toHaveValue(50)
    expect(restCell(2)).toHaveValue(90)
    // Enregistrer désactivé : l'état chargé est inchangé (comparaison normalisée).
    expect(screen.getByRole('button', { name: 'Enregistrer' })).toBeDisabled()
    // Miniature de la ligne : animation de l'exercice (référence compacte enrichie).
    expect(
      document.querySelector('video[src="/media/exercise-media/clip/line-1.mp4"]'),
    ).not.toBeNull()
  })

  it('dirty : activer la pyramide suffit à activer Enregistrer', async () => {
    renderBuilder()
    await builderTitle()
    const user = userEvent.setup()

    const save = screen.getByRole('button', { name: 'Enregistrer' })
    expect(save).toBeDisabled()

    await user.click(pyramidSwitch())

    expect(save).toBeEnabled()
    expect(screen.getByText('Modifications non enregistrées')).toBeInTheDocument()
  })
})

describe('WorkoutBuilder (F08 — « circuits » openGym)', () => {
  const EX2 = {
    id: 'ex-0002',
    name: 'Rowing',
    movement_type: 'isolation' as const,
    image_url: null,
    animation_url: null,
  }
  const EX3 = {
    id: 'ex-0003',
    name: 'Squat barre',
    movement_type: 'compound' as const,
    image_url: null,
    animation_url: null,
  }

  /** Ligne de plan complète (8 clés circuit toujours présentes — contrat de lecture). */
  function circuitLine(
    id: string,
    order: number,
    exercise: WorkoutExercise['exercise'],
    overrides: Partial<WorkoutExercise> = {},
  ): WorkoutExercise {
    return {
      id,
      exercise,
      order,
      target_sets: 3,
      target_reps: 10,
      target_seconds: null,
      target_weight: null,
      rest_seconds: 90,
      pyramid: null,
      pyramid_weight: null,
      pyramid_rest: null,
      circuit: null,
      circuit_mode: null,
      circuit_rounds: null,
      circuit_gap: null,
      circuit_rest: null,
      circuit_every: null,
      circuit_count: null,
      circuit_cap: null,
      parameters: null,
      ...overrides,
    }
  }

  /** Configuration partagée d'un circuit 2 lignes (mode circuit, 3 tours, enchaînement, repos 90 s). */
  const CIRCUIT_CONFIG = {
    circuit: 'circ-1',
    circuit_mode: 'circuit' as const,
    circuit_rounds: 3,
    circuit_gap: 0,
    circuit_rest: 90,
  }

  /** Plan à 3 lignes, hors circuit (sélection, création, réparation). */
  const WORKOUT_3: Workout = {
    id: WORKOUT_ID,
    name: 'Circuits — test',
    athlete: null,
    notes: '',
    exercises: [
      circuitLine('line-1', 1, EX1),
      circuitLine('line-2', 2, EX2),
      circuitLine('line-3', 3, EX3),
    ],
    editable: true,
    created_at: '2026-11-16T08:00:00Z',
    updated_at: '2026-11-16T09:00:00Z',
  }

  /** Plan à 2 lignes déjà en circuit. */
  const WORKOUT_CIRCUIT: Workout = {
    ...WORKOUT_3,
    exercises: [
      circuitLine('line-1', 1, EX1, CIRCUIT_CONFIG),
      circuitLine('line-2', 2, EX2, CIRCUIT_CONFIG),
    ],
  }

  /** Plan à 1 ligne : le circuit exige ≥ 2 exercices → bouton désactivé. */
  const WORKOUT_1: Workout = {
    ...WORKOUT_3,
    exercises: [circuitLine('line-1', 1, EX1)],
  }

  /** Plan à 3 lignes dans le même circuit. */
  const WORKOUT_CIRCUIT_3: Workout = {
    ...WORKOUT_3,
    exercises: [
      circuitLine('line-1', 1, EX1, CIRCUIT_CONFIG),
      circuitLine('line-2', 2, EX2, CIRCUIT_CONFIG),
      circuitLine('line-3', 3, EX3, CIRCUIT_CONFIG),
    ],
  }

  /** Circuit BRISÉ : lignes 1 et 3 partagent le jeton (non consécutives). */
  const WORKOUT_BROKEN: Workout = {
    ...WORKOUT_3,
    exercises: [
      circuitLine('line-1', 1, EX1, CIRCUIT_CONFIG),
      circuitLine('line-2', 2, EX2),
      circuitLine('line-3', 3, EX3, CIRCUIT_CONFIG),
    ],
  }

  /** Rendu du constructeur sur un plan donné, avec capture du PUT de lignes. */
  function renderCircuit(workout: Workout, onReplaced: (exercises: unknown[]) => void) {
    server.use(
      http.get(`${O}/api/v1/athletes/`, () =>
        HttpResponse.json({ count: 0, next: null, previous: null, results: [] }),
      ),
      http.patch(`${O}/api/v1/workouts/:id/`, () => HttpResponse.json(workout)),
      http.put(`${O}/api/v1/workouts/:id/exercises/`, async ({ request }) => {
        const body = (await request.json()) as { exercises: unknown[] }
        onReplaced(body.exercises)
        return HttpResponse.json(workout.exercises)
      }),
    )
    // <Toaster /> monté avec le composant (convention des tests sonner, cf.
    // SessionCreateDialog.test.tsx) : les messages toast sont alors rendus.
    renderWithProviders([
      {
        path: '*',
        element: (
          <>
            <WorkoutBuilder workout={workout} onBack={vi.fn()} />
            <Toaster />
          </>
        ),
      },
    ])
  }

  const selectCheckbox = (exercise: string) =>
    screen.getByRole('checkbox', { name: `Sélectionner ${exercise} pour un circuit` })

  it('création : bouton « Créer un circuit » → dialogue tout coché → décocher exclut, payload envoyé', async () => {
    let rows: Array<Record<string, unknown>> = []
    renderCircuit(WORKOUT_3, (exercises) => {
      rows = exercises as Array<Record<string, unknown>>
    })
    await builderTitle()
    const user = userEvent.setup()

    // Entrée unique du geste : le bouton du haut ouvre le dialogue (aucune
    // case à cocher à connaître dans la liste des lignes).
    await user.click(screen.getByRole('button', { name: 'Créer un circuit' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('Créer un circuit')).toBeInTheDocument()

    // Défaut : TOUS les exercices du plan cochés ; la bulle d'information
    // explique le geste (décocher exclut).
    expect(
      within(dialog).getByText(
        'Tous les exercices du plan sont cochés par défaut — décochez ceux à exclure du circuit.',
      ),
    ).toBeInTheDocument()
    const boxes = within(dialog).getAllByRole('checkbox')
    expect(boxes).toHaveLength(3)
    for (const box of boxes) expect(box).toHaveAttribute('aria-checked', 'true')

    // Décocher le 3e exercice l'exclut du circuit ; défauts openGym (circuit,
    // 3 tours, enchaînement, repos 90 s) → tours portés à 5.
    await user.click(selectCheckbox('Squat barre'))
    expect(selectCheckbox('Squat barre')).toHaveAttribute('aria-checked', 'false')
    const rounds = within(dialog).getByLabelText('Tours')
    await user.clear(rounds)
    await user.type(rounds, '5')
    await user.click(within(dialog).getByRole('button', { name: 'Créer le circuit' }))

    // Badge sur les DEUX lignes cochées + résumé lisible.
    expect(screen.getAllByText('Circuit')).toHaveLength(2)
    expect(screen.getAllByText('5 tour(s) · enchaînement · 90 s entre tours')).toHaveLength(2)

    // Saving : jeton partagé par les 2 lignes, config recopiée ; la 3e ligne
    // reste hors circuit (champs à `null`).
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(rows).not.toHaveLength(0))
    const [first, second, third] = rows
    expect(first.exercise).toBe(EX1.id)
    expect(typeof first.circuit).toBe('string')
    expect(first.circuit).toBe(second.circuit)
    expect(first.circuit_mode).toBe('circuit')
    expect(first.circuit_rounds).toBe(5)
    expect(first.circuit_gap).toBe(0)
    expect(first.circuit_rest).toBe(90)
    // Ligne circuit « circuit » : 1 série par tour — `target_sets` suit les
    // TOURS (5 ici), repos 0 (séries/repos portés par le circuit ; l'état
    // local 3/90 est préservé mais pas envoyé).
    expect(first.target_sets).toBe(5)
    expect(first.rest_seconds).toBe(0)
    expect(third.circuit).toBeNull()
    expect(third.circuit_mode).toBeNull()
    // Ligne hors circuit : valeurs saisies telles quelles.
    expect(third.target_sets).toBe(3)
    expect(third.rest_seconds).toBe(90)
    // Parcours complet (sélection → dialogue → saisie → saving) : la marge
    // évite un timeout sous forte charge (précédent : SetupCreateDialog.test).
  }, 15000)

  it('lignes circuit : séries, repos et pyramide masqués — payload forcé (1 série par tour, repos 0)', async () => {
    let rows: Array<Record<string, unknown>> = []
    renderCircuit(WORKOUT_CIRCUIT, (exercises) => {
      rows = exercises as Array<Record<string, unknown>>
    })
    await builderTitle()
    const user = userEvent.setup()

    // Les DEUX lignes sont membres : aucun contrôle séries / repos / pyramide
    // (le nombre de passages est porté par les tours, la pause entre les tours).
    expect(screen.queryByLabelText('Séries cibles de Développé couché')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Repos (secondes) de Développé couché')).not.toBeInTheDocument()
    expect(
      screen.queryByLabelText('Prescrire les répétitions série par série — Développé couché'),
    ).not.toBeInTheDocument()
    // La cible PAR TOUR et le poids restent éditables.
    expect(screen.getByLabelText('Répétitions cibles de Développé couché')).toBeInTheDocument()
    expect(screen.getByLabelText('Poids cible (kg) de Développé couché')).toBeInTheDocument()

    // Dirty (sinon le saving est désactivé) : la cible par tour est éditable.
    const reps = screen.getByLabelText('Répétitions cibles de Développé couché')
    await user.clear(reps)
    await user.type(reps, '12')
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(rows).not.toHaveLength(0))

    const [first, second] = rows as Array<Record<string, unknown>>
    // Mode « circuit » : `target_sets` = nombre de tours (3), repos 0, pyramide null.
    expect(first.target_sets).toBe(3)
    expect(first.rest_seconds).toBe(0)
    expect(first.pyramid).toBeNull()
    expect(second.target_sets).toBe(3)
    expect(second.rest_seconds).toBe(0)
  }, 15000)

  it('bouton « Créer un circuit » : désactivé sous 2 exercices (taille minimale du circuit)', async () => {
    renderCircuit(WORKOUT_1, () => {})
    await builderTitle()

    expect(screen.getByRole('button', { name: 'Créer un circuit' })).toBeDisabled()
  })

  it('création : sélection non contiguë refusée DANS le dialogue (message explicite)', async () => {
    renderCircuit(WORKOUT_3, () => {})
    await builderTitle()
    const user = userEvent.setup()

    await user.click(screen.getByRole('button', { name: 'Créer un circuit' }))
    const dialog = await screen.findByRole('dialog')

    // Décocher le milieu : les deux restantes ne sont plus consécutives.
    await user.click(selectCheckbox('Rowing'))
    await user.click(within(dialog).getByRole('button', { name: 'Créer le circuit' }))

    expect(
      within(dialog).getByText(
        'Les exercices cochés doivent être consécutifs dans le plan (au moins 2).',
      ),
    ).toBeInTheDocument()
    // Rien n'est appliqué au plan : aucun résumé de circuit sur les lignes
    // (le seul « Circuit » visible est le mode du dialogue), et le dialogue
    // reste ouvert pour corriger la sélection.
    expect(
      screen.queryByText('3 tour(s) · enchaînement · 90 s entre tours'),
    ).not.toBeInTheDocument()
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it('édition : la configuration s’applique à tous les membres du groupe (AMRAP)', async () => {
    let rows: Array<Record<string, unknown>> = []
    renderCircuit(WORKOUT_CIRCUIT, (exercises) => {
      rows = exercises as Array<Record<string, unknown>>
    })
    await builderTitle()
    const user = userEvent.setup()

    expect(screen.getAllByText('Circuit')).toHaveLength(2)
    expect(screen.getAllByText('3 tour(s) · enchaînement · 90 s entre tours')).toHaveLength(2)

    await user.click(
      screen.getByRole('button', {
        name: 'Modifier la configuration du circuit — Développé couché',
      }),
    )
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('Modifier le circuit')).toBeInTheDocument()
    // Édition : la liste d'inclusion est masquée (les membres du groupe sont
    // figés — seule la configuration change).
    expect(within(dialog).queryAllByRole('checkbox')).toHaveLength(0)

    // Bascule AMRAP : les champs « circuit » laissent place au temps imparti.
    await user.click(within(dialog).getByRole('radio', { name: 'AMRAP' }))
    expect(within(dialog).queryByLabelText('Tours')).not.toBeInTheDocument()
    const cap = within(dialog).getByLabelText('Temps imparti (s)')
    await user.type(cap, '600')
    await user.click(within(dialog).getByRole('button', { name: 'Enregistrer' }))

    expect(screen.getAllByText('AMRAP')).toHaveLength(2)
    expect(screen.getAllByText('600 s')).toHaveLength(2)

    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(rows).not.toHaveLength(0))
    const [first, second] = rows
    expect(first.circuit_mode).toBe('amrap')
    expect(first.circuit_cap).toBe(600)
    // Les champs d'un autre mode sont remis à `null` (contrat backend) ; le
    // gap du mode circuit (0, enchaînement) ne vit plus qu'en circuit.
    expect(first.circuit_rounds).toBeNull()
    expect(first.circuit_gap).toBeNull()
    // Lignes circuit : payload forcé — EMOM/AMRAP n'ont pas de tours : 1
    // série par station, repos 0.
    expect(first.target_sets).toBe(1)
    expect(first.rest_seconds).toBe(0)
    expect(second.circuit).toBe(first.circuit)
    expect(second.circuit_mode).toBe('amrap')
  }, 15000)

  it('retrait du circuit : tous les membres perdent jeton et configuration', async () => {
    let rows: Array<Record<string, unknown>> = []
    renderCircuit(WORKOUT_CIRCUIT, (exercises) => {
      rows = exercises as Array<Record<string, unknown>>
    })
    await builderTitle()
    const user = userEvent.setup()

    await user.click(screen.getByRole('button', { name: 'Retirer Développé couché du circuit' }))

    expect(screen.queryByText('Circuit')).not.toBeInTheDocument()
    expect(
      screen.queryByText('3 tour(s) · enchaînement · 90 s entre tours'),
    ).not.toBeInTheDocument()
    // Les contrôles séries / repos REAPPARAISSENT : l'état local a été
    // préservé pendant que la ligne était membre (3 séries, repos 90).
    expect(screen.getByLabelText('Séries cibles de Développé couché')).toBeInTheDocument()
    expect(screen.getByLabelText('Repos (secondes) de Développé couché')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))
    await waitFor(() => expect(rows).not.toHaveLength(0))
    const [first, second] = rows
    expect(first.circuit).toBeNull()
    expect(first.circuit_mode).toBeNull()
    expect(second.circuit).toBeNull()
    // Hors circuit : les valeurs locales repartent telles quelles (plus de
    // forçage 1 série / repos 0).
    expect(first.target_sets).toBe(3)
    expect(first.rest_seconds).toBe(90)
  })

  it('suppression : le groupe survit tant qu’il garde ≥ 2 lignes consécutives, sinon il est défait', async () => {
    renderCircuit(WORKOUT_CIRCUIT_3, () => {})
    await builderTitle()
    const user = userEvent.setup()

    // Retrait de la ligne du milieu : les lignes 1 et 3 redeviennent
    // consécutives — le circuit reste (2 membres).
    await user.click(screen.getByRole('button', { name: 'Retirer Rowing du plan' }))
    expect(screen.getAllByText('Circuit')).toHaveLength(2)

    // Retrait d'un des deux : le membre restant perd son jeton (pas de
    // circuit orphelin — le backend exigerait ≥ 2 lignes).
    await user.click(screen.getByRole('button', { name: 'Retirer Développé couché du plan' }))
    expect(screen.queryByText('Circuit')).not.toBeInTheDocument()
  })

  it('saving : circuit brisé (groupe non consécutif) refusé avec un message explicite', async () => {
    let replaced: unknown[] | null = null
    renderCircuit(WORKOUT_BROKEN, (exercises) => (replaced = exercises))
    await builderTitle()
    const user = userEvent.setup()

    // Rendre le plan dirty (sinon le saving est désactivé) : séries de la
    // ligne 2 — HORS circuit (les lignes circuit ne portent plus de contrôle
    // séries, masqué par le regroupement).
    const sets = screen.getByLabelText('Séries cibles de Rowing')
    await user.clear(sets)
    await user.type(sets, '4')
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Un circuit doit regrouper au moins 2 exercices consécutifs',
    )
    expect(replaced).toBeNull()
  })

  it('dialogue : validation locale des plages propres à chaque mode', async () => {
    renderCircuit(WORKOUT_3, () => {})
    await builderTitle()
    const user = userEvent.setup()

    await user.click(screen.getByRole('button', { name: 'Créer un circuit' }))
    const dialog = await screen.findByRole('dialog')

    // Pas de champ « repos entre exercices » : un circuit s'enchaîne (gap
    // forcé à 0) — la pause se règle entre les tours.
    expect(within(dialog).queryByLabelText('Repos entre exercices (s)')).not.toBeInTheDocument()
    expect(within(dialog).getByLabelText('Repos entre tours (s)')).toBeInTheDocument()

    // Mode circuit : les tours sont requis (entier 1–50).
    const rounds = within(dialog).getByLabelText('Tours')
    await user.clear(rounds)
    await user.click(within(dialog).getByRole('button', { name: 'Créer le circuit' }))
    expect(within(dialog).getByRole('alert')).toHaveTextContent(
      'Le nombre de tours doit être un entier entre 1 et 50.',
    )

    // Mode EMOM : marque de temps (10–600 s) et minutes (1–99), toutes deux requises.
    await user.click(within(dialog).getByRole('radio', { name: 'EMOM' }))
    expect(within(dialog).getByLabelText('Marque de temps (s)')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Créer le circuit' }))
    expect(within(dialog).getByRole('alert')).toHaveTextContent(
      'La marque de temps doit être un entier entre 10 et 600 secondes.',
    )

    // Annuler : rien n'est appliqué (pas de badge, pas de dialogue).
    await user.click(within(dialog).getByRole('button', { name: 'Annuler' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.queryByText('Circuit')).not.toBeInTheDocument()
  }, 15000)
})
