import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { http, HttpResponse } from 'msw'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { queryKeys } from '@/api/queryKeys'
import { ThemeProvider } from '@/components/theme/ThemeProvider'
import { TEST_API_ORIGIN } from '@/test/api-origin'
import { server } from '@/test/server'
import { useActiveAthleteStore } from '@/stores/activeAthleteStore'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

const { useAthleteAccess } = await import('./useAthleteAccess')

const O = TEST_API_ORIGIN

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

const SHARED = {
  ...OWN,
  id: '22222222-2222-4222-8222-222222222222',
  email: null,
  sport: 'Football',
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

function renderAccessHook(queryClient: QueryClient) {
  function Wrapper({ children }: { children: ReactNode }) {
    return (
      <ThemeProvider>
        <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
      </ThemeProvider>
    )
  }
  return renderHook(() => useAthleteAccess(), { wrapper: Wrapper })
}

async function waitLoaded(queryClient: QueryClient) {
  await waitFor(() =>
    expect(queryClient.getQueryData(queryKeys.athletes.authorized())).toBeTruthy(),
  )
}

describe('useAthleteAccess (F07)', () => {
  beforeEach(() => {
    useActiveAthleteStore.setState({ activeAthleteId: null })
  })

  it('propre profil : accès complet, sans partage', async () => {
    mockLists([OWN], [])
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const { result } = renderAccessHook(queryClient)

    await waitLoaded(queryClient)

    expect(result.current).toMatchObject({
      activeAthleteId: null,
      isOwnProfile: true,
      hasRead: true,
      hasWrite: true,
    })
  })

  it('athlète partagé avec scope d’écriture : hasWrite vrai', async () => {
    useActiveAthleteStore.setState({ activeAthleteId: SHARED.id })
    mockLists([OWN, SHARED], [grant(SHARED.id, ['sessions:read', 'sessions:write'])])
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const { result } = renderAccessHook(queryClient)

    await waitLoaded(queryClient)

    expect(result.current).toMatchObject({
      activeAthleteId: SHARED.id,
      isOwnProfile: false,
      scopes: ['sessions:read', 'sessions:write'],
      hasRead: true,
      hasWrite: true,
    })
  })

  it('athlète partagé en lecture seule : hasWrite faux', async () => {
    useActiveAthleteStore.setState({ activeAthleteId: SHARED.id })
    mockLists([OWN, SHARED], [grant(SHARED.id, ['sessions:read', 'analytics:read'])])
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const { result } = renderAccessHook(queryClient)

    await waitLoaded(queryClient)

    expect(result.current).toMatchObject({
      isOwnProfile: false,
      scopes: ['sessions:read', 'analytics:read'],
      hasRead: true,
      hasWrite: false,
    })
  })

  it('partage non lisible (adressé à une équipe) : lecture seule supposée', async () => {
    // L'équipe a un partage actif, mais il n'apparaît pas dans la liste du membre.
    useActiveAthleteStore.setState({ activeAthleteId: SHARED.id })
    mockLists([OWN, SHARED], [])
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const { result } = renderAccessHook(queryClient)

    await waitLoaded(queryClient)

    expect(result.current).toMatchObject({
      isOwnProfile: false,
      scopes: [],
      hasRead: true,
      hasWrite: false,
    })
  })

  it('un partage révoqué ne donne pas d’accès en écriture', async () => {
    useActiveAthleteStore.setState({ activeAthleteId: SHARED.id })
    mockLists([OWN, SHARED], [grant(SHARED.id, ['sessions:write'], 'revoked')])
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const { result } = renderAccessHook(queryClient)

    await waitLoaded(queryClient)

    expect(result.current).toMatchObject({ isOwnProfile: false, hasWrite: false })
  })
})
