import { http, HttpResponse } from 'msw'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { TEST_API_ORIGIN } from '@/test/api-origin'
import { renderWithProviders } from '@/test/render'
import { server } from '@/test/server'
import { useActiveAthleteStore } from '@/stores/activeAthleteStore'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

const { AthleteSelector } = await import('./AthleteSelector')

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

/** Athlète partagé (lecture/écriture) : pas de nom côté backend → libellé = sport. */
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

/** Athlète partagé (lecture seule) sans sport → repli sur l'ID tronqué. */
const SHARED_RO = {
  ...SHARED_RW,
  id: '33333333-3333-4333-8333-333333333333',
  sport: '',
}

function grant(athleteId: string, scopes: string[], status = 'active') {
  return {
    id: `grant-${athleteId.slice(0, 8)}`,
    athlete_id: athleteId,
    granted_by_id: OWN.id,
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

function mockLists(athletes: object[] = [OWN, SHARED_RW, SHARED_RO], grants: object[] = []) {
  server.use(
    http.get(`${O}/api/v1/athletes/`, () =>
      HttpResponse.json({ count: athletes.length, next: null, previous: null, results: athletes }),
    ),
    http.get(`${O}/api/v1/access-grants/`, () =>
      HttpResponse.json({ count: grants.length, next: null, previous: null, results: grants }),
    ),
  )
}

function renderSelector() {
  return renderWithProviders([{ path: '/app', element: <AthleteSelector /> }], {
    initialEntries: ['/app'],
  })
}

// Le libellé accessible contient un espace insécable (« Athlète actif\u00A0: »).
const TRIGGER = /Athlète actif/

/** Ouvre le menu et renvoie son contenu. */
async function openMenu(user: ReturnType<typeof userEvent.setup>) {
  const trigger = await screen.findByRole('button', { name: TRIGGER })
  await user.click(trigger)
  return screen.getByRole('menu')
}

describe('sélecteur d’athlète actif (F07)', () => {
  beforeEach(() => {
    useActiveAthleteStore.setState({ activeAthleteId: null })
  })

  it('liste uniquement les sportifs autorisés, avec le niveau d’accès de chacun', async () => {
    mockLists(
      [OWN, SHARED_RW, SHARED_RO],
      [
        grant(SHARED_RW.id, ['sessions:read', 'sessions:write']),
        grant(SHARED_RO.id, ['sessions:read']),
      ],
    )
    const user = userEvent.setup()
    renderSelector()

    // Par défaut : « Moi » (le propre profil).
    expect(await screen.findByRole('button', { name: /Athlète actif.*Moi/ })).toBeTruthy()

    const menu = await openMenu(user)
    expect(within(menu).getByRole('menuitemradio', { name: 'Moi' })).toBeTruthy()
    // Athlète partagé lecture/écriture : libellé sport + badge.
    expect(
      within(menu).getByRole('menuitemradio', { name: /Football.*Lecture \/ écriture/ }),
    ).toBeTruthy()
    // Sans sport : repli sur l'ID tronqué, badge lecture seule.
    expect(within(menu).getByRole('menuitemradio', { name: /#33333333.*Lecture/ })).toBeTruthy()
  })

  it('persiste la sélection dans le store et met à jour le libellé du déclencheur', async () => {
    mockLists([OWN, SHARED_RW], [grant(SHARED_RW.id, ['sessions:read'])])
    const user = userEvent.setup()
    renderSelector()

    const menu = await openMenu(user)
    await user.click(within(menu).getByRole('menuitemradio', { name: /Football/ }))

    expect(useActiveAthleteStore.getState().activeAthleteId).toBe(SHARED_RW.id)
    expect(await screen.findByRole('button', { name: /Athlète actif.*Football/ })).toBeTruthy()
  })

  it('retourne sur soi quand l’athlète persisté n’est plus autorisé (partage révoqué)', async () => {
    // L'athlète a été choisi avant la révocation ; la liste ne le contient plus.
    useActiveAthleteStore.setState({ activeAthleteId: SHARED_RW.id })
    mockLists([OWN, SHARED_RO])
    renderSelector()

    await waitFor(() => expect(useActiveAthleteStore.getState().activeAthleteId).toBeNull())
    // De retour sur « Moi ».
    expect(await screen.findByRole('button', { name: /Athlète actif.*Moi/ })).toBeTruthy()
  })

  it('gère le 403 sans erreur brute (message d’état + « Réessayer »)', async () => {
    server.use(
      http.get(`${O}/api/v1/athletes/`, () =>
        HttpResponse.json(
          { error: { code: 'forbidden', message: 'Accès refusé.' } },
          { status: 403 },
        ),
      ),
      http.get(`${O}/api/v1/access-grants/`, () =>
        HttpResponse.json(
          { error: { code: 'forbidden', message: 'Accès refusé.' } },
          { status: 403 },
        ),
      ),
    )
    const user = userEvent.setup()
    renderSelector()

    // Le déclencheur reste actif pour laisser voir l'état d'erreur.
    const menu = await openMenu(user)
    expect(
      within(menu).getByText(
        'Impossible de charger ces données. Vérifiez votre connexion puis réessayez.',
      ),
    ).toBeTruthy()
    expect(within(menu).getByRole('button', { name: 'Réessayer' })).toBeTruthy()
    // Pas de fuite du message brut du serveur dans l'interface.
    expect(screen.queryByText(/Accès refusé/)).toBeNull()
  })

  it('désactive le déclencheur quand aucun athlète n’est autorisé', async () => {
    mockLists([], [])
    renderSelector()

    const trigger = await screen.findByRole('button', { name: TRIGGER })
    expect(trigger).toBeDisabled()
  })
})
