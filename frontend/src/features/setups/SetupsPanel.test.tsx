import { http, HttpResponse } from 'msw'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { TEST_API_ORIGIN } from '@/test/api-origin'
import { renderWithProviders } from '@/test/render'
import { server } from '@/test/server'
import { useActiveAthleteStore } from '@/stores/activeAthleteStore'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

// Import dynamique APRÈS le stub : le client d’API résout l’origine au chargement du module.
const { SetupsPanel } = await import('./SetupsPanel')

import {
  ATHLETE_ID,
  makeChannel,
  makeSetup,
  mockDevices,
  mockMuscleCatalog,
  mockTargetAthlete,
  paginated,
} from './testFixtures'

const O = TEST_API_ORIGIN
const SHARED_ID = '22222222-2222-4222-8222-222222222222'

const OWN_PROFILE = {
  id: ATHLETE_ID,
  email: 'athlete@demo.local',
  date_of_birth: '1990-01-01',
  sex: 'male',
  height_cm: 180,
  weight_kg: 80,
  dominant_side: 'right',
  sport: 'Rugby',
  notes: null,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
}

const SHARED_PROFILE = { ...OWN_PROFILE, id: SHARED_ID, email: null }

function grant(athleteId: string, scopes: string[]) {
  return {
    id: `grant-${athleteId.slice(0, 8)}`,
    athlete_id: athleteId,
    granted_by_id: ATHLETE_ID,
    grantee_type: 'coach',
    grantee_coach_id: '44444444-4444-4444-8444-444444444444',
    grantee_team_id: null,
    scopes,
    status: 'active',
    granted_at: '2026-11-01T00:00:00Z',
    revoked_at: null,
    expires_at: null,
    created_at: '2026-11-01T00:00:00Z',
  }
}

/**
 * Mocks de base d'un rendu du panneau : résolution du sportif cible (propre
 * profil) + listes tirées par le dialogue de création toujours monté
 * (capteurs, catalogue musculaire) + liste des versions courantes.
 */
function mockBaseline(setupsPage: object, athleteId: string = ATHLETE_ID) {
  const athletes = athleteId === ATHLETE_ID ? [OWN_PROFILE] : [OWN_PROFILE, SHARED_PROFILE]
  mockTargetAthlete(athletes)
  mockMuscleCatalog()
  mockDevices()
  server.use(
    http.get(`${O}/api/v1/athletes/${athleteId}/setups/current/`, () =>
      HttpResponse.json(setupsPage),
    ),
  )
}

function renderPanel() {
  return renderWithProviders([{ path: '*', element: <SetupsPanel /> }])
}

describe('SetupsPanel (F09)', () => {
  beforeEach(() => {
    useActiveAthleteStore.setState({ activeAthleteId: null })
  })

  it('affiche la liste : nom, version, niveau, canaux, badge figé et compteur', async () => {
    const current = makeSetup({ channels: [makeChannel(), makeChannel({ channel_id: 2 })] })
    const frozen = makeSetup({ name: 'Placement utilisé', is_used: true, editable: false })
    mockBaseline(paginated([current, frozen]))
    renderPanel()

    expect(await screen.findByText('Placement démo')).toBeInTheDocument()
    // Les deux placements sont en v1 « simple » : libellés dupliqués.
    expect(screen.getAllByText('Version 1')).toHaveLength(2)
    expect(screen.getAllByText('Simple')).toHaveLength(2)
    expect(screen.getByText('2 canal(s)')).toBeInTheDocument()
    expect(screen.getByText('Figé')).toBeInTheDocument()
    expect(screen.getByText('2 placement(s) en version courante')).toBeInTheDocument()
  })

  it('aucun placement : état vide avec action de création', async () => {
    mockBaseline(paginated([]))
    renderPanel()

    expect(await screen.findByText('Aucun placement déclaré')).toBeInTheDocument()
    expect(screen.getByText('0 placement(s) en version courante')).toBeInTheDocument()
    // Deux entrées vers le même dialogue (en-tête + état vide).
    expect(screen.getAllByRole('button', { name: 'Nouveau placement' })).toHaveLength(2)
  })

  it('erreur de chargement : message + « Réessayer » relance la requête', async () => {
    server.use(
      http.get(`${O}/api/v1/athletes/${ATHLETE_ID}/setups/current/`, () =>
        HttpResponse.json({ detail: 'Erreur' }, { status: 500 }),
      ),
    )
    mockTargetAthlete([OWN_PROFILE])
    mockMuscleCatalog()
    mockDevices()
    const user = userEvent.setup()
    renderPanel()

    expect(await screen.findByRole('alert')).toBeInTheDocument()
    server.use(
      http.get(`${O}/api/v1/athletes/${ATHLETE_ID}/setups/current/`, () =>
        HttpResponse.json(paginated([makeSetup()])),
      ),
    )
    await user.click(screen.getByRole('button', { name: 'Réessayer' }))

    expect(await screen.findByText('Placement démo')).toBeInTheDocument()
  })

  it('pagination : « Page suivante » demande la page 2 au backend', async () => {
    const seenPages: string[] = []
    mockTargetAthlete([OWN_PROFILE])
    mockMuscleCatalog()
    mockDevices()
    server.use(
      http.get(`${O}/api/v1/athletes/${ATHLETE_ID}/setups/current/`, ({ request }) => {
        seenPages.push(new URL(request.url).searchParams.get('page') ?? '(aucun)')
        const page = new URL(request.url).searchParams.get('page')
        return HttpResponse.json(
          page === '1'
            ? paginated([makeSetup()], '/api/v1/athletes/x/setups/current/?page=2')
            : paginated([]),
        )
      }),
    )
    const user = userEvent.setup()
    renderPanel()

    await screen.findByText('Placement démo')
    await user.click(screen.getByRole('button', { name: 'Page suivante' }))

    await waitFor(() => expect(seenPages).toContain('2'))
  })

  it('onglets : « Comparer » et « Calibrations » changent la vue', async () => {
    mockBaseline(paginated([makeSetup()]))
    server.use(
      http.get(`${O}/api/v1/athletes/${ATHLETE_ID}/calibrations/`, () =>
        HttpResponse.json(paginated([])),
      ),
    )
    const user = userEvent.setup()
    renderPanel()

    await screen.findByText('Placement démo')
    await user.click(screen.getByRole('tab', { name: 'Comparer' }))
    expect(await screen.findByText('Premier placement')).toBeInTheDocument()
    expect(
      screen.getByText('Sélectionnez les deux placements pour lancer la comparaison.'),
    ).toBeInTheDocument()

    await user.click(screen.getByRole('tab', { name: 'Calibrations' }))
    expect(
      await screen.findByText(/n’est valable que pour un placement précis/),
    ).toBeInTheDocument()
  })

  it('« Nouveau placement » ouvre l’assistant de création', async () => {
    mockBaseline(paginated([makeSetup()]))
    const user = userEvent.setup()
    renderPanel()

    await screen.findByText('Placement démo')
    await user.click(screen.getByRole('button', { name: 'Nouveau placement' }))

    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent('Nouveau placement')
  })

  it('sans athlète cible : état vide dédié, pas de squelette éternel', async () => {
    // Coach sans athlète actif et sans propre profil dans la liste : la requête
    // des setups est désactivée (isPending resterait vrai à jamais) — l'état
    // vide doit s'afficher plutôt qu'un squelette en attente d'une requête qui
    // ne partira jamais.
    mockTargetAthlete([SHARED_PROFILE])
    mockMuscleCatalog()
    mockDevices()
    renderPanel()

    expect(await screen.findByText('Aucun athlète sélectionné')).toBeInTheDocument()
    expect(screen.queryByTestId('setups-loading')).not.toBeInTheDocument()
  })

  it('coach en lecture seule : aucune action de création', async () => {
    useActiveAthleteStore.setState({ activeAthleteId: SHARED_ID })
    mockTargetAthlete([OWN_PROFILE, SHARED_PROFILE], [grant(SHARED_ID, ['setups:read'])])
    mockMuscleCatalog()
    mockDevices()
    server.use(
      http.get(`${O}/api/v1/athletes/${SHARED_ID}/setups/current/`, () =>
        HttpResponse.json(
          paginated([makeSetup({ athlete: { id: SHARED_ID, sport: 'Football' } })]),
        ),
      ),
    )
    renderPanel()

    expect(await screen.findByText('Placement démo')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Nouveau placement' })).not.toBeInTheDocument()
    // Lecture seule : pas d'onglet de placement visuel.
    expect(screen.queryByRole('tab', { name: 'Schéma du corps' })).not.toBeInTheDocument()
  })

  it('onglet « Schéma du corps » : ouvre l’éditeur de placement visuel', async () => {
    mockBaseline(paginated([]))
    renderPanel()

    await userEvent.click(await screen.findByRole('tab', { name: 'Schéma du corps' }))
    expect(
      await screen.findByText(
        'Aucun capteur posé : cliquez sur le schéma (ou utilisez le repli clavier).',
      ),
    ).toBeInTheDocument()
    // L'assistant de création existant reste disponible (onglets + en-tête).
    expect(screen.getByRole('tab', { name: 'Placements' })).toBeInTheDocument()
  })
})
