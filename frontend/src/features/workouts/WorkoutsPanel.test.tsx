import { http, HttpResponse } from 'msw'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { TEST_API_ORIGIN } from '@/test/api-origin'
import { renderWithProviders } from '@/test/render'
import { server } from '@/test/server'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

// Import dynamique APRÈS le stub : le client d’API résout l’origine au chargement du module.
const { WorkoutsPanel } = await import('./WorkoutsPanel')

const O = TEST_API_ORIGIN
const WORKOUT_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'

const EX1 = {
  id: 'ex-0001',
  name: 'Développé couché',
  movement_type: 'compound' as const,
  image_url: null,
  animation_url: null,
}
const EX2 = {
  id: 'ex-0002',
  name: 'Rowing',
  movement_type: 'isolation' as const,
  image_url: null,
  animation_url: null,
}

/**
 * Détail d'un exercice (`GET /exercises/{id}/`) : seul le bloc `muscles`
 * intéresse la page détail — le schéma anatomique replie le groupe
 * (`muscle_group.code`) sur les slugs du mapping F13.
 */
const EX1_DETAIL = {
  ...EX1,
  muscles: [
    {
      id: 'em-1',
      muscle: {
        id: 'm-pec',
        code: 'pectoralis_major',
        name: 'Pectoral majeur',
        latin_name: 'Pectoralis major',
        muscle_group: { id: 'g-chest', code: 'chest', name: 'Pectoraux' },
        region: 'face antérieure',
        side_relevant: true,
      },
      role: 'primary' as const,
    },
  ],
}
const EX2_DETAIL = {
  ...EX2,
  muscles: [
    {
      id: 'em-2',
      muscle: {
        id: 'm-dors',
        code: 'latissimus_dorsi',
        name: 'Grand dorsal',
        latin_name: 'Latissimus dorsi',
        muscle_group: { id: 'g-back', code: 'back', name: 'Dos' },
        region: 'dos',
        side_relevant: true,
      },
      role: 'primary' as const,
    },
  ],
}

/** Détail d'exercice : acheminé par id (le schéma en requiert un par ligne). */
function exerciseDetailHandler() {
  return http.get(`${O}/api/v1/exercises/:id/`, ({ request }) => {
    const id = new URL(request.url).pathname.split('/').at(-2)
    return HttpResponse.json(id === EX2.id ? EX2_DETAIL : EX1_DETAIL)
  })
}

/**
 * Forme réelle observée : `athlete` est `null` pour un plan sans sportif.
 * Lignes avec la prescription openGym (`target_seconds`, `target_weight`,
 * `rest_seconds`, « pyramid sets ») — schéma généré à jour.
 */
const WORKOUT = {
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
    {
      id: 'line-2',
      exercise: EX2,
      order: 2,
      target_sets: 3,
      target_reps: 10,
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
      parameters: null,
    },
  ],
  editable: true,
  created_at: '2026-11-16T08:00:00Z',
  updated_at: '2026-11-16T09:00:00Z',
}

/**
 * Plan avec « pyramid sets » : cellules 0 = repli sur la valeur uniforme de la
 * ligne (poids 50 kg, repos non prescrit → défaut 90 s), dernière série en
 * « max » — vérifiées dans le détail en lecture seule.
 */
const WORKOUT_PYRAMID = {
  id: 'dddddddd-eeee-4fff-8aaa-bbbbbbbbbbbb',
  name: 'Push — pyramide',
  athlete: null,
  notes: 'Consignes du coach.',
  exercises: [
    {
      id: 'line-p1',
      exercise: EX1,
      order: 1,
      target_sets: 3,
      target_reps: 10,
      target_seconds: null,
      target_weight: 50,
      rest_seconds: null,
      pyramid: [12, 10, 'max'],
      pyramid_weight: [60, 0, 40],
      pyramid_rest: [120, 0, 0],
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
  updated_at: '2026-11-16T09:30:00Z',
}

/**
 * Plan avec un CIRCUIT (openGym) : deux lignes consécutives partageant le
 * même jeton et la même configuration (mode circuit, 3 tours, enchaînement
 * sans pause entre exercices, repos 90 s entre tours) — affichées dans le
 * détail en lecture seule. Séries et repos sont PORTÉS par le circuit : le
 * détail n'affiche que la cible PAR TOUR (reps) ; les valeurs stockées
 * (séries 3 ici, donnée legacy tolérée) sont masquées.
 */
const WORKOUT_CIRCUIT = {
  id: 'cccccccc-dddd-4eee-8fff-00000000000c',
  name: 'Full body — circuit',
  athlete: null,
  notes: '',
  exercises: [
    {
      id: 'line-c1',
      exercise: EX1,
      order: 1,
      target_sets: 3,
      target_reps: 10,
      target_seconds: null,
      target_weight: null,
      rest_seconds: null,
      pyramid: null,
      pyramid_weight: null,
      pyramid_rest: null,
      circuit: 'circ-1',
      circuit_mode: 'circuit',
      circuit_rounds: 3,
      circuit_gap: 0,
      circuit_rest: 90,
      circuit_every: null,
      circuit_count: null,
      circuit_cap: null,
      parameters: null,
    },
    {
      id: 'line-c2',
      exercise: EX2,
      order: 2,
      target_sets: 3,
      target_reps: 12,
      target_seconds: null,
      target_weight: null,
      rest_seconds: null,
      pyramid: null,
      pyramid_weight: null,
      pyramid_rest: null,
      circuit: 'circ-1',
      circuit_mode: 'circuit',
      circuit_rounds: 3,
      circuit_gap: 0,
      circuit_rest: 90,
      circuit_every: null,
      circuit_count: null,
      circuit_cap: null,
      parameters: null,
    },
  ],
  editable: true,
  created_at: '2026-11-16T08:00:00Z',
  updated_at: '2026-11-16T09:45:00Z',
}

function paginated(results: object[]) {
  return { count: results.length, next: null, previous: null, results }
}

function listHandler() {
  return http.get(`${O}/api/v1/workouts/`, () => HttpResponse.json(paginated([WORKOUT])))
}

function renderPanel() {
  return renderWithProviders([{ path: '*', element: <WorkoutsPanel /> }])
}

describe('WorkoutsPanel (F08)', () => {
  it('affiche la liste : nom, sportif (ou absence), nombre d’exercices', async () => {
    server.use(listHandler())
    renderPanel()

    expect(await screen.findByText('Push — semaine 3')).toBeInTheDocument()
    expect(screen.getByText('Sans sportif')).toBeInTheDocument()
    expect(screen.getByText('2 exercice(s)')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Modifier' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Supprimer' })).toBeInTheDocument()
  })

  it('aucun plan : état vide avec action de création', async () => {
    server.use(http.get(`${O}/api/v1/workouts/`, () => HttpResponse.json(paginated([]))))
    renderPanel()

    expect(await screen.findByText('Aucun entraînement pour le moment')).toBeInTheDocument()
    // Deux entrées vers le même dialogue (en-tête + état vide).
    expect(screen.getAllByRole('button', { name: 'Nouvel entraînement' })).toHaveLength(2)
  })

  it('ouverture du constructeur : détail chargé, lignes ordonnées affichées', async () => {
    server.use(
      listHandler(),
      http.get(`${O}/api/v1/workouts/:id/`, ({ request }) => {
        expect(new URL(request.url).pathname).toBe(`/api/v1/workouts/${WORKOUT_ID}/`)
        return HttpResponse.json(WORKOUT)
      }),
      // Le constructeur charge aussi les sportifs autorisés (la bibliothèque
      // n'est requêtée qu'à l'ouverture du picker d'exercices).
      http.get(`${O}/api/v1/athletes/`, () => HttpResponse.json(paginated([]))),
    )
    const user = userEvent.setup()
    renderPanel()

    await screen.findByText('Push — semaine 3')
    await user.click(screen.getByRole('button', { name: 'Modifier' }))

    expect(await screen.findByText('Constructeur d’entraînement')).toBeInTheDocument()
    // Lignes du plan (ordre conservé).
    expect(screen.getByText('Développé couché')).toBeInTheDocument()
    expect(screen.getByText('Rowing')).toBeInTheDocument()
  })

  it('suppression confirmée : DELETE envoyé puis liste actualisée', async () => {
    const deletedPaths: string[] = []
    let isDeleted = false
    server.use(
      http.get(`${O}/api/v1/workouts/`, () =>
        HttpResponse.json(paginated(isDeleted ? [] : [WORKOUT])),
      ),
      http.delete(`${O}/api/v1/workouts/:id/`, ({ request }) => {
        deletedPaths.push(new URL(request.url).pathname)
        isDeleted = true
        return new HttpResponse(null, { status: 204 })
      }),
    )
    const user = userEvent.setup()
    renderPanel()

    await screen.findByText('Push — semaine 3')
    await user.click(screen.getByRole('button', { name: 'Supprimer' }))

    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent('Supprimer cet entraînement ?')
    await user.click(screen.getByRole('button', { name: 'Supprimer l’entraînement' }))

    expect(deletedPaths).toEqual([`/api/v1/workouts/${WORKOUT_ID}/`])
    // L’invalidation recharge la liste : le plan a disparu.
    await waitFor(() => expect(screen.queryByText('Push — semaine 3')).not.toBeInTheDocument())
    expect(screen.getByText('Aucun entraînement pour le moment')).toBeInTheDocument()
  })

  it('enregistrement dans le constructeur : PATCH + PUT envoyés, liste actualisée', async () => {
    let replaced: unknown[] | null = null
    server.use(
      // La liste est « en retard » (0 exercice) jusqu'au PUT de remplacement.
      http.get(`${O}/api/v1/workouts/`, () =>
        HttpResponse.json(paginated([replaced ? WORKOUT : { ...WORKOUT, exercises: [] }])),
      ),
      http.get(`${O}/api/v1/workouts/:id/`, () => HttpResponse.json(WORKOUT)),
      // Le constructeur charge aussi les sportifs autorisés (la bibliothèque
      // n'est requêtée qu'à l'ouverture du picker d'exercices).
      http.get(`${O}/api/v1/athletes/`, () => HttpResponse.json(paginated([]))),
      http.patch(`${O}/api/v1/workouts/:id/`, () => HttpResponse.json(WORKOUT)),
      http.put(`${O}/api/v1/workouts/:id/exercises/`, async ({ request }) => {
        const body = (await request.json()) as { exercises: unknown[] }
        replaced = body.exercises
        // Le backend renvoie un tableau simple (et non paginé).
        return HttpResponse.json(WORKOUT.exercises)
      }),
    )
    const user = userEvent.setup()
    renderPanel()

    await screen.findByText('Push — semaine 3')
    expect(screen.getByText('0 exercice(s)')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Modifier' }))
    await screen.findByText('Constructeur d’entraînement')

    // Rendre le plan modifiable (série cible), puis enregistrer.
    const sets = screen.getByLabelText('Séries cibles de Développé couché')
    await user.clear(sets)
    await user.type(sets, '5')
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))

    // Le PUT remplace les lignes dans l'ordre du constructeur, avec la
    // prescription openGym complète (champs présents ou `null`, y compris les
    // « pyramid sets » — non prescrits ici).
    expect(replaced).toEqual([
      {
        exercise: EX1.id,
        target_sets: 5,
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
      },
      {
        exercise: EX2.id,
        target_sets: 3,
        target_reps: 10,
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
    ])
    // L'invalidation recharge la liste : le compte d'exercices est à jour.
    await waitFor(() => expect(screen.getByText('2 exercice(s)')).toBeInTheDocument())
  })

  it('clic sur un entraînement : page de détail en lecture seule — prescription uniforme', async () => {
    server.use(
      http.get(`${O}/api/v1/workouts/`, () =>
        HttpResponse.json(paginated([WORKOUT, WORKOUT_PYRAMID])),
      ),
      // Le schéma des muscles sollicités requiert le détail de chaque exercice.
      exerciseDetailHandler(),
    )
    const user = userEvent.setup()
    renderPanel()

    await screen.findByText('Push — semaine 3')
    await user.click(screen.getByRole('button', { name: 'Push — semaine 3' }))

    // La liste est remplacée par la page détail (pleine page, pas de dialogue).
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Push — semaine 3' }),
    ).toBeInTheDocument()
    expect(screen.queryByText('2 plan(s) visible(s)')).not.toBeInTheDocument()
    // Repos prescrit tel quel ; repos `null` = défaut plateforme 90 s affiché.
    expect(screen.getByText('4 séries × 8 reps · repos 90 s')).toBeInTheDocument()
    expect(screen.getByText('3 séries × 10 reps · repos 90 s (défaut)')).toBeInTheDocument()
    // Schéma anatomique : un résumé accessible (liste des muscles) par exercice.
    expect(
      await screen.findByRole('img', { name: 'Muscles sollicités : Pectoral majeur' }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('img', { name: 'Muscles sollicités : Grand dorsal' }),
    ).toBeInTheDocument()
    // Lecture seule : aucun champ éditable sur la page.
    expect(document.querySelector('input, select, textarea')).toBeNull()

    // Le bouton retour ramène à la liste.
    await user.click(screen.getByRole('button', { name: 'Retour à la liste' }))
    expect(await screen.findByText('2 plan(s) visible(s)')).toBeInTheDocument()
  })

  it('détail : pyramide — valeurs effectives par série (« Max », replis, défaut repos)', async () => {
    server.use(
      http.get(`${O}/api/v1/workouts/`, () =>
        HttpResponse.json(paginated([WORKOUT, WORKOUT_PYRAMID])),
      ),
      exerciseDetailHandler(),
    )
    const user = userEvent.setup()
    renderPanel()

    await screen.findByText('Push — pyramide')
    await user.click(screen.getByRole('button', { name: 'Push — pyramide' }))

    expect(await screen.findByRole('heading', { name: 'Push — pyramide' })).toBeInTheDocument()
    expect(screen.getByText('Consignes du coach.')).toBeInTheDocument()
    // Schéma anatomique : muscle du plan (groupe « chest » → accent).
    expect(
      await screen.findByRole('img', { name: 'Muscles sollicités : Pectoral majeur' }),
    ).toBeInTheDocument()
    // Série 1 : cellules propres. Série 2 : poids 0 → repli uniforme (50 kg),
    // repos 0 → repli `null` → défaut 90 s. Série 3 : « max », poids 40 kg.
    expect(screen.getByText('Série 1 : 12 reps · 60 kg · repos 120 s')).toBeInTheDocument()
    expect(screen.getByText('Série 2 : 10 reps · 50 kg · repos 90 s (défaut)')).toBeInTheDocument()
    expect(screen.getByText('Série 3 : Max · 40 kg · repos 90 s (défaut)')).toBeInTheDocument()
    expect(document.querySelector('input, select, textarea')).toBeNull()
  })

  it('page détail → « Modifier » : le constructeur s’ouvre', async () => {
    server.use(
      http.get(`${O}/api/v1/workouts/`, () => HttpResponse.json(paginated([WORKOUT_PYRAMID]))),
      http.get(`${O}/api/v1/workouts/:id/`, () => HttpResponse.json(WORKOUT_PYRAMID)),
      // Le détail requiert le schéma des muscles ; le constructeur aussi les sportifs.
      exerciseDetailHandler(),
      http.get(`${O}/api/v1/athletes/`, () => HttpResponse.json(paginated([]))),
    )
    const user = userEvent.setup()
    renderPanel()

    await screen.findByText('Push — pyramide')
    await user.click(screen.getByRole('button', { name: 'Push — pyramide' }))
    await screen.findByRole('heading', { name: 'Push — pyramide' })
    await user.click(screen.getByRole('button', { name: 'Modifier' }))

    expect(await screen.findByText('Constructeur d’entraînement')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Push — pyramide' })).not.toBeInTheDocument()
  })

  it('« Modifier » n’ouvre pas le détail (propagation stoppée)', async () => {
    server.use(
      http.get(`${O}/api/v1/workouts/`, () => HttpResponse.json(paginated([WORKOUT]))),
      http.get(`${O}/api/v1/workouts/:id/`, () => HttpResponse.json(WORKOUT)),
      http.get(`${O}/api/v1/athletes/`, () => HttpResponse.json(paginated([]))),
    )
    const user = userEvent.setup()
    renderPanel()

    await screen.findByText('Push — semaine 3')
    await user.click(screen.getByRole('button', { name: 'Modifier' }))
    await screen.findByText('Constructeur d’entraînement')
    await user.click(screen.getByRole('button', { name: 'Retour à la liste' }))

    expect(await screen.findByText('Push — semaine 3')).toBeInTheDocument()
    // Sans `stopPropagation`, la page détail s'ouvrirait en même temps que le
    // constructeur et réapparaîtrait au retour à la liste.
    expect(screen.queryByRole('heading', { name: 'Push — semaine 3' })).not.toBeInTheDocument()
  })

  it('détail : circuit — badge du mode et configuration sur chaque membre', async () => {
    server.use(
      http.get(`${O}/api/v1/workouts/`, () => HttpResponse.json(paginated([WORKOUT_CIRCUIT]))),
      // Le schéma des muscles sollicités requiert le détail de chaque exercice.
      exerciseDetailHandler(),
    )
    const user = userEvent.setup()
    renderPanel()

    await screen.findByText('Full body — circuit')
    await user.click(screen.getByRole('button', { name: 'Full body — circuit' }))

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Full body — circuit' }),
    ).toBeInTheDocument()
    // Badge sur les DEUX membres (configuration identique — modèle du groupe)
    // + résumé lisible : 3 tours, enchaînement (gap 0), repos 90 s entre tours.
    expect(screen.getAllByText('Circuit')).toHaveLength(2)
    expect(screen.getAllByText('3 tour(s) · enchaînement · 90 s entre tours')).toHaveLength(2)
    // Prescription PAR TOUR uniquement : séries et repos vivent au niveau du
    // circuit — masqués même si la donnée legacy les porte (séries 3, repos).
    expect(screen.getAllByText('10 reps')).toHaveLength(1)
    expect(screen.getAllByText('12 reps')).toHaveLength(1)
    expect(screen.queryByText('3 séries × 10 reps')).not.toBeInTheDocument()
    expect(screen.queryByText(/repos/)).not.toBeInTheDocument()
    // Lecture seule : aucun champ éditable sur la page.
    expect(document.querySelector('input, select, textarea')).toBeNull()
  })
})
