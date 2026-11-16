import { http, HttpResponse } from 'msw'
import { screen, within, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { TEST_API_ORIGIN } from '@/test/api-origin'
import { renderWithProviders } from '@/test/render'
import { server } from '@/test/server'
import { useActiveAthleteStore } from '@/stores/activeAthleteStore'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

const { MyAthletesPanel } = await import('./MyAthletesPanel')

const O = TEST_API_ORIGIN

/** Profil « soi » : `email` renseigné (marqueur de propriété côté backend). */
const OWN = {
  id: '11111111-1111-4111-8111-111111111111',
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

/** Sportif partagé (lecture/écriture) : libellé = sport. */
const SHARED_RW = {
  id: '22222222-2222-4222-8222-222222222222',
  email: null,
  date_of_birth: '1992-05-05',
  sex: 'male',
  height_cm: 175,
  weight_kg: 74,
  dominant_side: 'left',
  sport: 'Football',
  notes: null,
  created_at: '2026-01-02T00:00:00Z',
  updated_at: '2026-01-02T00:00:00Z',
}

/** Sportif partagé (lecture seule), sans sport → repli sur l'ID tronqué. */
const SHARED_RO = {
  ...SHARED_RW,
  id: '33333333-3333-4333-8333-333333333333',
  sport: '',
}

function grant(athleteId: string, scopes: string[], status = 'active') {
  return {
    id: `grant-${athleteId.slice(0, 8)}`,
    athlete_id: athleteId,
    granted_by_id: '99999999-9999-4999-8999-999999999999',
    grantee_type: 'coach',
    grantee_coach_id: '44444444-4444-4444-8444-444444444444',
    grantee_team_id: null,
    scopes,
    status,
    granted_at: '2026-11-01T00:00:00Z',
    revoked_at: null,
    expires_at: null,
    created_at: '2026-11-01T00:00:00Z',
  }
}

function mockLists(athletes: object[], grants: object[]) {
  server.use(
    http.get(`${O}/api/v1/athletes/`, () =>
      HttpResponse.json({ count: athletes.length, next: null, previous: null, results: athletes }),
    ),
    http.get(`${O}/api/v1/access-grants/`, () =>
      HttpResponse.json({ count: grants.length, next: null, previous: null, results: grants }),
    ),
  )
}

/** Panel + routeur mémoire avec un marqueur « dashboard » pour vérifier la navigation. */
function renderPanel() {
  return renderWithProviders(
    [
      { path: '/app/athletes/my-athletes', element: <MyAthletesPanel /> },
      { path: '/app', element: <div data-testid="dashboard-marker">Tableau de bord</div> },
    ],
    { initialEntries: ['/app/athletes/my-athletes'] },
  )
}

describe('Mes sportifs (F07)', () => {
  beforeEach(() => {
    useActiveAthleteStore.setState({ activeAthleteId: null })
  })

  it('liste les sportifs partagés avec leur niveau d’accès, sans le propre profil', async () => {
    mockLists(
      [OWN, SHARED_RW, SHARED_RO],
      [
        grant(SHARED_RW.id, ['sessions:read', 'sessions:write']),
        grant(SHARED_RO.id, ['sessions:read']),
      ],
    )
    renderPanel()

    // Le propre profil (Rugby) n'est pas listé.
    expect(await screen.findByText('Football')).toBeInTheDocument()
    expect(screen.getByText('#33333333')).toBeInTheDocument()
    expect(screen.queryByText('Rugby')).not.toBeInTheDocument()

    // Niveaux d'accès : lecture/écriture pour le premier, lecture seule pour le second.
    expect(screen.getByText('Lecture / écriture')).toBeInTheDocument()
    expect(screen.getByText('Lecture', { exact: true })).toBeInTheDocument()
  })

  it('« Consulter ses données » définit l’athlète actif et ouvre son tableau de bord', async () => {
    mockLists([OWN, SHARED_RW], [grant(SHARED_RW.id, ['sessions:read'])])
    const user = userEvent.setup()
    renderPanel()

    const row = (await screen.findByText('Football')).closest('li') as HTMLElement
    await user.click(within(row).getByRole('button', { name: 'Consulter ses données' }))

    await waitFor(() => expect(useActiveAthleteStore.getState().activeAthleteId).toBe(SHARED_RW.id))
    // Accès rapide : redirection vers le tableau de bord (données de l'athlète actif).
    expect(await screen.findByTestId('dashboard-marker')).toBeInTheDocument()
  })

  it('affiche un état vide quand aucun sportif n’a partagé', async () => {
    mockLists([OWN], [])
    renderPanel()

    expect(await screen.findByText('Aucun sportif pour le moment')).toBeInTheDocument()
    expect(screen.getByText(/partagera ses données avec vous/)).toBeInTheDocument()
  })

  it('affiche l’état d’erreur avec « Réessayer » si la liste échoue', async () => {
    server.use(
      http.get(`${O}/api/v1/athletes/`, () => HttpResponse.error()),
      http.get(`${O}/api/v1/access-grants/`, () =>
        HttpResponse.json({ count: 0, next: null, previous: null, results: [] }),
      ),
    )
    renderPanel()

    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Réessayer' })).toBeInTheDocument()
  })
})
