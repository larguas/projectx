import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { components } from '@/api/schema'
import { TEST_API_ORIGIN } from '@/test/api-origin'
import { renderWithProviders } from '@/test/render'
import { server } from '@/test/server'
import { useActiveAthleteStore } from '@/stores/activeAthleteStore'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

/** Dépendances auxiliaires (catalogue, sportifs autorisés) — pilotées par test. */
const deps = vi.hoisted(() => ({
  muscles: null as components['schemas']['Muscle'][] | null,
  athletes: null as components['schemas']['AthleteProfile'][] | null,
}))

vi.mock('@/features/exercises/useMuscleCatalog', () => ({
  useMuscleCatalog: () => ({
    data: deps.muscles ? { muscles: deps.muscles, groups: [] } : undefined,
  }),
}))

vi.mock('@/features/athletes/useAuthorizedAthletes', () => ({
  useAuthorizedAthletes: () => ({ data: deps.athletes }),
}))

const { AssistantPanel } = await import('./AssistantPanel')
const {
  activityEvolutionFixture,
  assistantAnswerFixture,
  assistantStatusFixture,
  balancePeriodFixture,
  medicalRefusalFixture,
  MOCK_MUSCLES,
  unsupportedFixture,
} = await import('./fixtures')

const O = TEST_API_ORIGIN
const SESSION_ID = 'd79d9adb-359c-4679-8a7e-1cb0178916b9'
const STATUS_URL = `${O}/api/v1/assistant/`
const QUERY_URL = `${O}/api/v1/assistant/query/`

const OWN_PROFILE: components['schemas']['AthleteProfile'] = {
  id: 'aaaa0000-1111-4222-8333-cccc00000001',
  email: 'athlete@demo.local',
  display_name: 'Athlète Démo',
  date_of_birth: '1990-05-10',
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
  photo: null,
}

const SHARED_PROFILE: components['schemas']['AthleteProfile'] = {
  id: 'bbbb0000-1111-4222-8333-dddd00000002',
  email: null,
  display_name: 'Sportif Partagé',
  date_of_birth: '1992-03-22',
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-01-01T00:00:00Z',
  photo: null,
}

function renderPanel() {
  return renderWithProviders([{ path: '*', element: <AssistantPanel sessionId={SESSION_ID} /> }])
}

/** Statut actif par défaut + catalogue ; les tests surchargent `POST /query/`. */
beforeEach(() => {
  deps.muscles = MOCK_MUSCLES
  deps.athletes = [OWN_PROFILE]
  useActiveAthleteStore.setState({ activeAthleteId: null })
  server.use(http.get(STATUS_URL, () => HttpResponse.json(assistantStatusFixture())))
})

afterEach(() => {
  deps.muscles = null
  deps.athletes = null
})

describe('AssistantPanel — absence de la fonctionnalité', () => {
  it('GET /assistant/ en 404 : le panneau ne rend RIEN (ni placeholder, ni erreur)', async () => {
    let statusResolved = false
    server.use(
      http.get(STATUS_URL, () => {
        statusResolved = true
        return HttpResponse.json(
          { error: { code: 'not_found', message: 'Assistant indisponible.' } },
          { status: 404 },
        )
      }),
    )

    const { container } = renderPanel()
    await waitFor(() => expect(statusResolved).toBe(true))

    expect(container).toBeEmptyDOMElement()
    expect(screen.queryByText('Assistant')).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})

describe('AssistantPanel — réponses', () => {
  it('suggestion → réponse structurée avec sources et réserves visibles', async () => {
    const posted: { body?: Record<string, unknown> } = {}
    server.use(
      http.post(QUERY_URL, async ({ request }) => {
        posted.body = (await request.json()) as Record<string, unknown>
        return HttpResponse.json(assistantAnswerFixture())
      }),
    )

    renderPanel()
    const user = userEvent.setup()
    await user.click(
      await screen.findByRole('button', { name: 'Quels muscles ont été les plus sollicités ?' }),
    )

    // Corps de la réponse (noms du catalogue, valeurs du backend).
    expect(await screen.findByText('Biceps brachial')).toBeInTheDocument()
    expect(screen.getByText('Deltoïde antérieur')).toBeInTheDocument()
    // Sources + réserves toujours affichées.
    expect(screen.getByText('Sources des données')).toBeInTheDocument()
    expect(screen.getByText('Séance')).toBeInTheDocument()
    expect(screen.getByText('Insights')).toBeInTheDocument()
    expect(screen.getByText(/Aucune calibration applicable/i)).toBeInTheDocument()

    // Contexte séance par défaut : `session_id` envoyé, pas de `period`.
    expect(posted.body).toBeDefined()
    expect(posted.body?.session_id).toBe(SESSION_ID)
    expect(posted.body?.period).toBeUndefined()
  })

  it('contexte période : bornes ISO envoyées (défaut backend 30 jours)', async () => {
    const posted: { body?: Record<string, unknown> } = {}
    server.use(
      http.post(QUERY_URL, async ({ request }) => {
        posted.body = (await request.json()) as Record<string, unknown>
        return HttpResponse.json(activityEvolutionFixture())
      }),
    )

    renderPanel()
    const user = userEvent.setup()
    await user.click(await screen.findByRole('radio', { name: '30 derniers jours' }))
    await user.click(
      await screen.findByRole('button', { name: 'Comment mon activité a-t-elle évolué ?' }),
    )

    expect(await screen.findByText('Séances analysées : 12')).toBeInTheDocument()
    expect(screen.getByText(/16[.,]9 %/)).toBeInTheDocument() // variation, signe explicite
    expect(posted.body?.session_id).toBeUndefined()
    const period = posted.body?.period as { from: string; to: string } | undefined
    expect(period?.from).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(period?.to).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })

  it('réponse équilibre sur période : valeurs par côté, écart seulement si comparable', async () => {
    server.use(http.post(QUERY_URL, () => HttpResponse.json(balancePeriodFixture())))

    renderPanel()
    const user = userEvent.setup()
    await user.click(await screen.findByRole('radio', { name: '30 derniers jours' }))
    await user.click(
      await screen.findByRole('button', { name: 'Mon équilibre gauche/droite est-il bon ?' }),
    )

    expect(await screen.findByText('Biceps brachial')).toBeInTheDocument()
    const row = screen.getByText(
      (_content, element) => element?.tagName === 'DD' && /Écart/.test(element.textContent ?? ''),
    )
    expect(row).toHaveTextContent(/Gauche 41[.,]2/)
    expect(row).toHaveTextContent(/Droit 39[.,]8/)
    expect(row).toHaveTextContent(/Écart \+3[.,]2 %/)
    expect(screen.getByText('Équilibre')).toBeInTheDocument() // source `balance`
  })

  it('refus médical : message dédié, jamais d’erreur technique', async () => {
    server.use(http.post(QUERY_URL, () => HttpResponse.json(medicalRefusalFixture())))

    renderPanel()
    const user = userEvent.setup()
    await user.click(
      await screen.findByRole('button', { name: 'Quels muscles ont été les plus sollicités ?' }),
    )

    expect(
      await screen.findByText(/ne peux pas répondre aux questions de santé/i),
    ).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.queryByText('Réessayer')).not.toBeInTheDocument()
  })

  it('hors périmètre : message dédié (pas de réponse, pas d’erreur)', async () => {
    server.use(http.post(QUERY_URL, () => HttpResponse.json(unsupportedFixture())))

    renderPanel()
    const user = userEvent.setup()
    await user.click(
      await screen.findByRole('button', { name: 'Quels muscles ont été les plus sollicités ?' }),
    )

    expect(
      await screen.findByText(/Je ne réponds qu’aux questions sur vos données/i),
    ).toBeInTheDocument()
  })

  it('erreur réseau : message + « Réessayer » ; la nouvelle tentative réussit', async () => {
    let fail = true
    server.use(
      http.post(QUERY_URL, () =>
        fail ? HttpResponse.error() : HttpResponse.json(assistantAnswerFixture()),
      ),
    )

    renderPanel()
    const user = userEvent.setup()
    await user.click(
      await screen.findByRole('button', { name: 'Quels muscles ont été les plus sollicités ?' }),
    )

    expect(await screen.findByText('Votre question n’a pas pu être traitée.')).toBeInTheDocument()
    fail = false
    await user.click(screen.getByRole('button', { name: 'Réessayer' }))

    expect(await screen.findByText('Biceps brachial')).toBeInTheDocument()
    expect(screen.getByText('Séance')).toBeInTheDocument()
  })
})

describe('AssistantPanel — confidentialité (F07)', () => {
  it('athlète actif ≠ propre profil : rappel « vous interrogez les données de… »', async () => {
    deps.athletes = [OWN_PROFILE, SHARED_PROFILE]
    useActiveAthleteStore.setState({ activeAthleteId: SHARED_PROFILE.id })

    renderPanel()

    expect(
      await screen.findByText('Vous interrogez les données de Sportif Partagé, pas les vôtres.'),
    ).toBeInTheDocument()
  })

  it('propre profil actif : aucun rappel', async () => {
    deps.athletes = [OWN_PROFILE]
    useActiveAthleteStore.setState({ activeAthleteId: null })

    renderPanel()

    expect(await screen.findByText('Assistant')).toBeInTheDocument()
    expect(screen.queryByText(/pas les vôtres/i)).not.toBeInTheDocument()
  })
})
