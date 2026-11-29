import { http, HttpResponse } from 'msw'
import { screen, within, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { TEST_API_ORIGIN } from '@/test/api-origin'
import { renderWithProviders } from '@/test/render'
import { server } from '@/test/server'
import type { SessionUser } from '@/features/authentication/sessionStore'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

/** État simulé de `useAuth`, partagé avec le mock hoisté. */
const state = vi.hoisted(() => ({
  user: null as SessionUser | null,
}))

vi.mock('@/features/authentication/useAuth', () => ({
  useAuth: () => ({
    status: 'authenticated' as const,
    user: state.user,
    isEmailVerified: true,
    login: vi.fn(),
    register: vi.fn(),
    logout: vi.fn(),
  }),
}))

const { TeamsPanel } = await import('./TeamsPanel')

const O = TEST_API_ORIGIN

const USER: SessionUser = {
  id: '11111111-1111-4111-8111-111111111111',
  email: 'athlete@demo.local',
  first_name: 'Sportif',
  last_name: 'Démo',
  is_active: true,
  date_joined: '2026-11-01T00:00:00Z',
  email_verified_at: '2026-11-01T00:00:00Z',
  photo: null,
  locale: 'fr',
  timezone: 'Europe/Paris',
}

const TEAM_ALPHA = {
  id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  name: 'Équipe Alpha',
  owner_id: USER.id,
  owner_email: USER.email,
  created_at: '2026-11-01T00:00:00Z',
  updated_at: '2026-11-01T00:00:00Z',
}

const TEAM_BETA = {
  id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  name: 'Équipe Beta',
  owner_id: USER.id,
  owner_email: USER.email,
  created_at: '2026-11-02T00:00:00Z',
  updated_at: '2026-11-02T00:00:00Z',
}

const COACH_USER_ID = '22222222-2222-4222-8222-222222222222'

function membership(overrides: Record<string, unknown> = {}) {
  return {
    id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    user_id: USER.id,
    email: USER.email,
    role: 'owner' as const,
    status: 'active' as const,
    created_at: '2026-11-01T00:00:00Z',
    ...overrides,
  }
}

const COACH_MEMBERSHIP = membership({
  id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
  user_id: COACH_USER_ID,
  email: 'coach@demo.local',
  role: 'coach',
  status: 'pending',
})

const NEW_MEMBER_ID = '33333333-3333-4333-8333-333333333333'
const UNKNOWN_USER_ID = '66666666-6666-4666-8666-666666666666'

/** Résultats de recherche d'utilisateurs (un compte sans nom affiché). */
function userSearchResults() {
  return [
    { id: NEW_MEMBER_ID, display_name: 'Nadia Nageuse' },
    { id: UNKNOWN_USER_ID, display_name: null },
  ]
}

function paginated(results: object[]) {
  return { count: results.length, next: null, previous: null, results }
}

/** Membres par équipe : Alpha → propriétaire + coach en attente ; Beta → vide. */
function mockMembers() {
  server.use(
    http.get(`${O}/api/v1/teams/${TEAM_ALPHA.id}/members/`, () =>
      HttpResponse.json(paginated([membership(), COACH_MEMBERSHIP])),
    ),
    http.get(`${O}/api/v1/teams/${TEAM_BETA.id}/members/`, () => HttpResponse.json(paginated([]))),
  )
}

function renderPanel() {
  return renderWithProviders([{ path: '/app/athletes/teams', element: <TeamsPanel /> }], {
    initialEntries: ['/app/athletes/teams'],
  })
}

describe('Équipes (F07)', () => {
  it('liste mes équipes, sélectionne la première et permet de changer de sélection', async () => {
    state.user = USER
    server.use(
      http.get(`${O}/api/v1/teams/`, () => HttpResponse.json(paginated([TEAM_ALPHA, TEAM_BETA]))),
    )
    mockMembers()
    const user = userEvent.setup()
    renderPanel()

    expect(await screen.findByRole('button', { name: /Équipe Alpha/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    // Détail de la première équipe : membres résolus.
    expect(await screen.findByText('coach@demo.local')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Équipe Beta/ })).toHaveAttribute(
      'aria-pressed',
      'false',
    )

    // Changer de sélection bascule le détail.
    await user.click(screen.getByRole('button', { name: /Équipe Beta/ }))
    expect(await screen.findByText('Aucun membre pour le moment.')).toBeInTheDocument()
    expect(screen.queryByText('coach@demo.local')).not.toBeInTheDocument()
  })

  it('affiche les membres avec rôle et statut ; le propriétaire retire n’importe qui', async () => {
    state.user = USER
    server.use(http.get(`${O}/api/v1/teams/`, () => HttpResponse.json(paginated([TEAM_ALPHA]))))
    mockMembers()
    renderPanel()

    await screen.findByText('coach@demo.local')
    expect(screen.getByText('Propriétaire')).toBeInTheDocument()
    expect(screen.getByText('Coach')).toBeInTheDocument()
    expect(screen.getByText('Actif')).toBeInTheDocument()
    expect(screen.getByText('En attente')).toBeInTheDocument()
    // Propriétaire : retrait possible sur les deux lignes.
    expect(screen.getAllByRole('button', { name: 'Retirer' })).toHaveLength(2)
  })

  it('un membre non propriétaire ne retire que lui-même', async () => {
    state.user = { ...USER, id: COACH_USER_ID, email: 'coach@demo.local' }
    const team = {
      ...TEAM_ALPHA,
      owner_id: '99999999-9999-4999-8999-999999999999',
      owner_email: 'owner@demo.local',
    }
    server.use(
      http.get(`${O}/api/v1/teams/`, () => HttpResponse.json(paginated([team]))),
      http.get(`${O}/api/v1/teams/${TEAM_ALPHA.id}/members/`, () =>
        HttpResponse.json(
          paginated([
            membership({ user_id: team.owner_id, email: 'owner@demo.local' }),
            membership({
              id: COACH_MEMBERSHIP.id,
              user_id: COACH_USER_ID,
              email: 'coach@demo.local',
              role: 'coach',
              status: 'active',
            }),
          ]),
        ),
      ),
    )
    renderPanel()

    // Un seul bouton « Retirer », sur la ligne du membre lui-même.
    const buttons = await screen.findAllByRole('button', { name: 'Retirer' })
    expect(buttons).toHaveLength(1)
    expect(buttons[0].closest('tr')).toHaveTextContent('coach@demo.local')
  })

  it('retrait : confirmation, DELETE et rechargement des membres', async () => {
    state.user = USER
    const deletedPaths: string[] = []
    let memberListCalls = 0
    server.use(
      http.get(`${O}/api/v1/teams/`, () => HttpResponse.json(paginated([TEAM_ALPHA]))),
      http.get(`${O}/api/v1/teams/${TEAM_ALPHA.id}/members/`, () => {
        memberListCalls += 1
        // Après invalidation : le coach n'est plus membre.
        return HttpResponse.json(
          paginated(memberListCalls === 1 ? [membership(), COACH_MEMBERSHIP] : [membership()]),
        )
      }),
      http.delete(`${O}/api/v1/teams/${TEAM_ALPHA.id}/members/:user_id/`, ({ request }) => {
        deletedPaths.push(new URL(request.url).pathname)
        return new HttpResponse(null, { status: 204 })
      }),
    )
    const user = userEvent.setup()
    renderPanel()

    await screen.findByText('coach@demo.local')
    const row = screen.getByText('coach@demo.local').closest('tr') as HTMLElement
    await user.click(within(row).getByRole('button', { name: 'Retirer' }))

    expect(await screen.findByText('Retirer ce membre ?')).toBeInTheDocument()
    expect(
      screen.getByText(/coach@demo\.local ne fera plus partie de l’équipe Équipe Alpha\./),
    ).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Retirer le membre' }))

    await waitFor(() =>
      expect(deletedPaths).toEqual([`/api/v1/teams/${TEAM_ALPHA.id}/members/${COACH_USER_ID}/`]),
    )
    // Invalidation : la liste des membres est rechargée sans le coach.
    await waitFor(() => expect(screen.queryByText('coach@demo.local')).not.toBeInTheDocument())
  })

  it('retrait refusé (403) : message dédié, dialogue conservé puis fermé', async () => {
    state.user = USER
    server.use(
      http.get(`${O}/api/v1/teams/`, () => HttpResponse.json(paginated([TEAM_ALPHA]))),
      http.get(`${O}/api/v1/teams/${TEAM_ALPHA.id}/members/`, () =>
        HttpResponse.json(paginated([membership(), COACH_MEMBERSHIP])),
      ),
      http.delete(`${O}/api/v1/teams/${TEAM_ALPHA.id}/members/:user_id/`, () =>
        HttpResponse.json(
          { error: { code: 'forbidden', message: 'Accès refusé.' } },
          { status: 403 },
        ),
      ),
    )
    const user = userEvent.setup()
    renderPanel()

    await screen.findByText('coach@demo.local')
    const row = screen.getByText('coach@demo.local').closest('tr') as HTMLElement
    await user.click(within(row).getByRole('button', { name: 'Retirer' }))
    await user.click(screen.getByRole('button', { name: 'Retirer le membre' }))

    expect(
      await screen.findByText('Vous n’avez pas les droits pour effectuer cette action.'),
    ).toBeInTheDocument()
    // Le message brut du serveur n’apparaît jamais.
    expect(screen.queryByText('Accès refusé.')).not.toBeInTheDocument()
    // Deux boutons « Fermer » : le pied du dialogue, puis le « X » de Radix
    // (rendu après les enfants dans `DialogContent`) → premier en ordre DOM.
    const [closeButton] = screen.getAllByRole('button', { name: 'Fermer' })
    await user.click(closeButton)
    expect(screen.queryByText('Retirer ce membre ?')).not.toBeInTheDocument()
  })

  it('création : nom trop court refusé côté client, aucun appel POST', async () => {
    state.user = USER
    let postCalls = 0
    server.use(
      http.get(`${O}/api/v1/teams/`, () => HttpResponse.json(paginated([TEAM_ALPHA]))),
      http.post(`${O}/api/v1/teams/`, () => {
        postCalls += 1
        return HttpResponse.json(TEAM_BETA, { status: 201 })
      }),
    )
    mockMembers()
    const user = userEvent.setup()
    renderPanel()

    await screen.findByRole('button', { name: /Équipe Alpha/ })
    await user.click(screen.getByRole('button', { name: 'Nouvelle équipe' }))
    const dialog = await screen.findByRole('dialog')
    await user.type(within(dialog).getByLabelText('Nom de l’équipe'), 'A')
    await user.click(within(dialog).getByRole('button', { name: 'Créer l’équipe' }))

    expect(
      await screen.findByText('Le nom d’équipe doit contenir au moins 2 caractères.'),
    ).toBeInTheDocument()
    expect(postCalls).toBe(0)
  })

  it('création : POST, sélection de la nouvelle équipe et rechargement de la liste', async () => {
    state.user = USER
    let postedName: string | null = null
    const nova = { ...TEAM_BETA, id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', name: 'Équipe Nova' }
    server.use(
      http.get(`${O}/api/v1/teams/`, () =>
        HttpResponse.json(paginated(postedName ? [TEAM_ALPHA, nova] : [TEAM_ALPHA])),
      ),
      http.post(`${O}/api/v1/teams/`, async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>
        postedName = String(body.name)
        return HttpResponse.json(nova, { status: 201 })
      }),
      http.get(`${O}/api/v1/teams/${nova.id}/members/`, () => HttpResponse.json(paginated([]))),
    )
    mockMembers()
    const user = userEvent.setup()
    renderPanel()

    await screen.findByRole('button', { name: /Équipe Alpha/ })
    await user.click(screen.getByRole('button', { name: 'Nouvelle équipe' }))
    const dialog = await screen.findByRole('dialog')
    await user.type(within(dialog).getByLabelText('Nom de l’équipe'), 'Équipe Nova')
    await user.click(within(dialog).getByRole('button', { name: 'Créer l’équipe' }))

    expect(postedName).toBe('Équipe Nova')
    // La nouvelle équipe est sélectionnée et sa fiche détail s'affiche.
    const novaButton = await screen.findByRole('button', { name: /Équipe Nova/ })
    expect(novaButton).toHaveAttribute('aria-pressed', 'true')
    expect(await screen.findByText('Aucun membre pour le moment.')).toBeInTheDocument()
  })

  it('création refusée par le backend (400 validation) : message dédié', async () => {
    state.user = USER
    server.use(
      http.get(`${O}/api/v1/teams/`, () => HttpResponse.json(paginated([TEAM_ALPHA]))),
      http.post(`${O}/api/v1/teams/`, () =>
        HttpResponse.json(
          { error: { code: 'validation', message: 'Nom invalide.' } },
          { status: 400 },
        ),
      ),
    )
    mockMembers()
    const user = userEvent.setup()
    renderPanel()

    await screen.findByRole('button', { name: /Équipe Alpha/ })
    await user.click(screen.getByRole('button', { name: 'Nouvelle équipe' }))
    const dialog = await screen.findByRole('dialog')
    await user.type(within(dialog).getByLabelText('Nom de l’équipe'), 'XX')
    await user.click(within(dialog).getByRole('button', { name: 'Créer l’équipe' }))

    expect(
      await screen.findByText('Le nom d’équipe doit contenir au moins 2 caractères.'),
    ).toBeInTheDocument()
    // Le message brut du serveur n’apparaît jamais.
    expect(screen.queryByText('Nom invalide.')).not.toBeInTheDocument()
  })

  it('état vide sans aucune équipe', async () => {
    state.user = USER
    server.use(http.get(`${O}/api/v1/teams/`, () => HttpResponse.json(paginated([]))))
    renderPanel()

    expect(await screen.findByText('Aucune équipe pour le moment')).toBeInTheDocument()
  })

  it('état d’erreur avec « Réessayer » qui recharge la liste', async () => {
    state.user = USER
    let listCalls = 0
    server.use(
      http.get(`${O}/api/v1/teams/`, () => {
        listCalls += 1
        if (listCalls === 1) {
          return HttpResponse.json({ error: { code: 'server', message: 'boom' } }, { status: 500 })
        }
        return HttpResponse.json(paginated([TEAM_ALPHA]))
      }),
    )
    mockMembers()
    const user = userEvent.setup()
    renderPanel()

    expect(await screen.findByRole('alert')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Réessayer' }))
    expect(await screen.findByRole('button', { name: /Équipe Alpha/ })).toBeInTheDocument()
  })

  it('ajout d’un membre : la recherche affiche les comptes et le rôle par défaut', async () => {
    state.user = USER
    let searchCalls = 0
    server.use(
      http.get(`${O}/api/v1/teams/`, () => HttpResponse.json(paginated([TEAM_ALPHA]))),
      http.get(`${O}/api/v1/users/search/`, () => {
        searchCalls += 1
        return HttpResponse.json(userSearchResults())
      }),
    )
    mockMembers()
    const user = userEvent.setup()
    renderPanel()

    await screen.findByText('coach@demo.local')
    await user.type(screen.getByLabelText('Rechercher un utilisateur'), 'nadia')

    expect(await screen.findByRole('button', { name: 'Nadia Nageuse' })).toBeInTheDocument()
    // Compte sans nom affiché : repli neutre.
    expect(screen.getByRole('button', { name: 'Utilisateur' })).toBeInTheDocument()
    expect(searchCalls).toBe(1)

    await user.click(screen.getByRole('button', { name: 'Nadia Nageuse' }))
    // Le rôle par défaut est « Sportif » ; « Coach » reste proposé.
    expect(await screen.findByRole('radio', { name: 'Sportif' })).toBeChecked()
    expect(screen.getByRole('radio', { name: 'Coach' })).not.toBeChecked()
  })

  it('ajout d’un membre : recherche sans résultat', async () => {
    state.user = USER
    server.use(
      http.get(`${O}/api/v1/teams/`, () => HttpResponse.json(paginated([TEAM_ALPHA]))),
      http.get(`${O}/api/v1/users/search/`, () => HttpResponse.json([])),
    )
    mockMembers()
    const user = userEvent.setup()
    renderPanel()

    await screen.findByText('coach@demo.local')
    await user.type(screen.getByLabelText('Rechercher un utilisateur'), 'zzz')

    expect(
      await screen.findByText('Aucun utilisateur ne correspond à cette recherche.'),
    ).toBeInTheDocument()
  })

  it('ajout d’un membre : terme trop court, aucun appel de recherche', async () => {
    state.user = USER
    let searchCalls = 0
    server.use(
      http.get(`${O}/api/v1/teams/`, () => HttpResponse.json(paginated([TEAM_ALPHA]))),
      http.get(`${O}/api/v1/users/search/`, () => {
        searchCalls += 1
        return HttpResponse.json([])
      }),
    )
    mockMembers()
    const user = userEvent.setup()
    renderPanel()

    await screen.findByText('coach@demo.local')
    await user.type(screen.getByLabelText('Rechercher un utilisateur'), 'n')
    // Le debounce (~300 ms) a eu le temps de se déclencher : rien ne part.
    await new Promise((resolve) => setTimeout(resolve, 450))

    expect(searchCalls).toBe(0)
    expect(
      screen.queryByText('Aucun utilisateur ne correspond à cette recherche.'),
    ).not.toBeInTheDocument()
  })

  it('ajout d’un membre : invitation avec le rôle choisi, rechargement des membres', async () => {
    state.user = USER
    let postedBody: Record<string, unknown> | null = null
    server.use(
      http.get(`${O}/api/v1/teams/`, () => HttpResponse.json(paginated([TEAM_ALPHA]))),
      http.get(`${O}/api/v1/users/search/`, () => HttpResponse.json(userSearchResults())),
      http.get(`${O}/api/v1/teams/${TEAM_ALPHA.id}/members/`, () => {
        const base = [membership(), COACH_MEMBERSHIP]
        if (postedBody === null) return HttpResponse.json(paginated(base))
        return HttpResponse.json(
          paginated([
            ...base,
            membership({
              id: '55555555-5555-4555-8555-555555555555',
              user_id: String(postedBody.user_id),
              email: 'nadia@demo.local',
              role: postedBody.role,
              status: 'pending',
            }),
          ]),
        )
      }),
      http.post(`${O}/api/v1/teams/${TEAM_ALPHA.id}/members/`, async ({ request }) => {
        postedBody = (await request.json()) as Record<string, unknown>
        return HttpResponse.json(
          membership({
            id: '55555555-5555-4555-8555-555555555555',
            user_id: String(postedBody.user_id),
            email: 'nadia@demo.local',
            role: postedBody.role,
            status: 'pending',
          }),
          { status: 201 },
        )
      }),
    )
    const user = userEvent.setup()
    renderPanel()

    await screen.findByText('coach@demo.local')
    await user.type(screen.getByLabelText('Rechercher un utilisateur'), 'nadia')
    await user.click(await screen.findByRole('button', { name: 'Nadia Nageuse' }))
    // Le rôle par défaut « Sportif » est remplacé par « Coach ».
    await user.click(screen.getByRole('radio', { name: 'Coach' }))
    await user.click(screen.getByRole('button', { name: 'Inviter' }))

    await waitFor(() => expect(postedBody).toEqual({ user_id: NEW_MEMBER_ID, role: 'coach' }))
    // Invalidation : la liste des membres est rechargée avec le nouveau membre.
    expect(await screen.findByText('nadia@demo.local')).toBeInTheDocument()
  })

  it('ajout d’un membre : invitation refusée (403), message dédié sans fuite brute', async () => {
    state.user = USER
    server.use(
      http.get(`${O}/api/v1/teams/`, () => HttpResponse.json(paginated([TEAM_ALPHA]))),
      http.get(`${O}/api/v1/users/search/`, () => HttpResponse.json(userSearchResults())),
      http.post(`${O}/api/v1/teams/${TEAM_ALPHA.id}/members/`, () =>
        HttpResponse.json(
          { error: { code: 'forbidden', message: 'Accès refusé.' } },
          { status: 403 },
        ),
      ),
    )
    mockMembers()
    const user = userEvent.setup()
    renderPanel()

    await screen.findByText('coach@demo.local')
    await user.type(screen.getByLabelText('Rechercher un utilisateur'), 'nadia')
    await user.click(await screen.findByRole('button', { name: 'Nadia Nageuse' }))
    await user.click(screen.getByRole('button', { name: 'Inviter' }))

    expect(
      await screen.findByText('Vous n’avez pas les droits pour effectuer cette action.'),
    ).toBeInTheDocument()
    // Le message brut du serveur n’apparaît jamais.
    expect(screen.queryByText('Accès refusé.')).not.toBeInTheDocument()
  })

  it('ajout d’un membre : compte déjà membre (409), message dédié', async () => {
    state.user = USER
    server.use(
      http.get(`${O}/api/v1/teams/`, () => HttpResponse.json(paginated([TEAM_ALPHA]))),
      http.get(`${O}/api/v1/users/search/`, () => HttpResponse.json(userSearchResults())),
      http.post(`${O}/api/v1/teams/${TEAM_ALPHA.id}/members/`, () =>
        HttpResponse.json(
          { error: { code: 'conflict', message: 'Already a member' } },
          { status: 409 },
        ),
      ),
    )
    mockMembers()
    const user = userEvent.setup()
    renderPanel()

    await screen.findByText('coach@demo.local')
    await user.type(screen.getByLabelText('Rechercher un utilisateur'), 'nadia')
    await user.click(await screen.findByRole('button', { name: 'Nadia Nageuse' }))
    await user.click(screen.getByRole('button', { name: 'Inviter' }))

    expect(await screen.findByText('Ce compte est déjà membre de l’équipe.')).toBeInTheDocument()
    expect(screen.queryByText(/Already a member/)).not.toBeInTheDocument()
  })
})
