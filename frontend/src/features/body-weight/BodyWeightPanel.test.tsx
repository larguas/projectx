/**
 * Tests du panneau de suivi pondéral (F22) — MSW typé sur le schéma généré.
 *
 * Couvre : résolution du profil « soi », affichage (bandeau d'invitation,
 * synthèse, historique), état vide sans profil sportif, création de pesée
 * (dialogue + POST), suppression (confirmation en deux temps + DELETE) et
 * configuration du plan (liste des fréquences + PUT complet).
 */

import { http, HttpResponse } from 'msw'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { TEST_API_ORIGIN } from '@/test/api-origin'
import { renderWithProviders } from '@/test/render'
import { server } from '@/test/server'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

// Import dynamique APRÈS le stub : le client d'API résout l'origine au chargement du module.
const { BodyWeightPanel } = await import('./BodyWeightPanel')

const O = TEST_API_ORIGIN
const ATHLETE_ID = '11111111-2222-4333-8444-555555555555'
const ENTRY_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'

/** Profil « soi » : `email` renseigné (marqueur de propriété côté backend). */
const OWN = {
  id: ATHLETE_ID,
  email: 'athlete@demo.local',
  display_name: 'Awa Demo',
  photo: null,
  date_of_birth: '1995-04-12',
  sex: 'female',
  height_cm: 168,
  weight_kg: 78,
  dominant_side: 'right',
  sport: 'Rugby',
  notes: null,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-12-01T00:00:00Z',
}

/** Pesée telle que renvoyée par le backend (masse en NOMBRE JSON). */
const ENTRY = {
  id: ENTRY_ID,
  measured_on: '2026-12-01',
  weight_kg: 78.4,
  notes: 'Matin, à jeun',
  created_at: '2026-12-01T07:30:00Z',
}

const PLAN = {
  target_weight_kg: 75.0,
  frequency: 'weekly',
  custom_interval_days: null,
  reminders_enabled: true,
  interval_days: 7,
}

function progress(overrides: Record<string, unknown> = {}) {
  return {
    current_weight_kg: 78.4,
    target_weight_kg: 75.0,
    distance_to_goal_kg: 3.4,
    direction: 'lose',
    trend_kg_per_week: -0.3,
    trend_percent_per_week: -0.4,
    entry_count: 3,
    first_logged_on: '2026-11-17',
    last_logged_on: '2026-12-01',
    points: [
      { date: '2026-11-17', weight_kg: 79.0 },
      { date: '2026-11-24', weight_kg: 78.7 },
      { date: '2026-12-01', weight_kg: 78.4 },
    ],
    check_in: {
      due: true,
      next_due_on: '2026-12-08',
      days_overdue: 2,
      interval_days: 7,
      reminders_enabled: true,
    },
    ...overrides,
  }
}

interface MockOptions {
  athletes?: object[]
  entries?: object[]
  progressData?: Record<string, unknown>
  /** URL « suivant » de la liste (page courante qui déborde). */
  next?: string | null
  /** Intercepte les créations / suppressions / mises à jour du plan. */
  onCreate?: (body: unknown) => void
  onDelete?: () => void
  onUpdatePlan?: (body: unknown) => void
}

function mockBodyWeight({
  athletes = [OWN],
  entries = [ENTRY],
  progressData = {},
  next = null,
  onCreate,
  onDelete,
  onUpdatePlan,
}: MockOptions = {}) {
  server.use(
    http.get(`${O}/api/v1/athletes/`, () =>
      HttpResponse.json({ count: athletes.length, next: null, previous: null, results: athletes }),
    ),
    http.get(`${O}/api/v1/athletes/${ATHLETE_ID}/body-weight/progress/`, () =>
      HttpResponse.json(progress(progressData)),
    ),
    http.get(`${O}/api/v1/athletes/${ATHLETE_ID}/body-weight/plan/`, () => HttpResponse.json(PLAN)),
    http.get(`${O}/api/v1/athletes/${ATHLETE_ID}/body-weight/`, () =>
      HttpResponse.json({ count: entries.length, next, previous: null, results: entries }),
    ),
    http.post(`${O}/api/v1/athletes/${ATHLETE_ID}/body-weight/`, async ({ request }) => {
      onCreate?.(await request.json())
      return HttpResponse.json(ENTRY, { status: 201 })
    }),
    http.put(`${O}/api/v1/athletes/${ATHLETE_ID}/body-weight/plan/`, async ({ request }) => {
      onUpdatePlan?.(await request.json())
      return HttpResponse.json(PLAN)
    }),
    http.delete(`${O}/api/v1/athletes/${ATHLETE_ID}/body-weight/${ENTRY_ID}/`, () => {
      onDelete?.()
      return new HttpResponse(null, { status: 204 })
    }),
  )
}

function renderPanel() {
  return renderWithProviders([{ path: '/app/body-weight', element: <BodyWeightPanel /> }], {
    initialEntries: ['/app/body-weight'],
  })
}

describe('BodyWeightPanel (F22)', () => {
  it('affiche le suivi du profil « soi » : invitation, synthèse, plan et historique', async () => {
    mockBodyWeight()
    renderPanel()

    // Bandeau d'invitation (check-in dû, 2 jours de retard).
    expect(await screen.findByText('C’est l’heure de se peser')).toBeInTheDocument()
    expect(screen.getByText('Pesée due depuis 2 jours.')).toBeInTheDocument()

    // Synthèse (valeurs calculées côté backend, affichées telles quelles) :
    // écart à l'objectif formaté en français (« 3,4 kg à perdre »).
    expect(screen.getByText('Poids actuel')).toBeInTheDocument()
    expect(screen.getByText('Tendance')).toBeInTheDocument()
    expect(screen.getByText('3,4 kg à perdre')).toBeInTheDocument()
    expect(screen.getByText('Progression du poids')).toBeInTheDocument()

    // Plan effectif : objectif + fréquence (texte composed dans un seul <p>).
    expect(screen.getByText(/Objectif 75 kg/)).toBeInTheDocument()
    expect(screen.getByText(/Hebdomadaire \(tous les 7 jours\)/)).toBeInTheDocument()

    // Historique : la pesée du jour (poids formaté en français).
    expect(screen.getByText('Historique des pesées')).toBeInTheDocument()
    expect(screen.getByText('78,4 kg')).toBeInTheDocument()
    expect(screen.getByText(/Matin, à jeun/)).toBeInTheDocument()
  })

  it('masque le bandeau quand la pesée n’est pas due', async () => {
    mockBodyWeight({
      progressData: {
        check_in: {
          due: false,
          next_due_on: '2026-12-15',
          days_overdue: 0,
          interval_days: 7,
          reminders_enabled: true,
        },
      },
    })
    renderPanel()

    expect(await screen.findByText('Historique des pesées')).toBeInTheDocument()
    expect(screen.queryByText('C’est l’heure de se peser')).not.toBeInTheDocument()
  })

  it('invite à créer un profil sportif quand l’utilisateur n’en a aucun', async () => {
    mockBodyWeight({ athletes: [] })
    renderPanel()

    expect(await screen.findByText('Aucun profil sportif')).toBeInTheDocument()
    const link = screen.getByRole('link', { name: 'Créer mon profil sportif' })
    expect(link).toHaveAttribute('href', '/app/account/sport')
  })

  it('crée une pesée depuis le dialogue (POST puis fermeture)', async () => {
    let createdBody: unknown = null
    mockBodyWeight({ onCreate: (body) => (createdBody = body) })
    const user = userEvent.setup()
    renderPanel()

    // Action d'en-tête (le bandeau a un libellé différent : « … ma pesée »).
    await user.click(await screen.findByRole('button', { name: 'Enregistrer une pesée' }))

    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('Enregistrer une pesée')).toBeInTheDocument()

    await user.type(within(dialog).getByLabelText('Poids'), '79.2')
    await user.click(within(dialog).getByRole('button', { name: 'Enregistrer' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(createdBody).toMatchObject({ weight_kg: 79.2, notes: '' })
    // La date par défaut est celle du jour (format ISO local).
    expect((createdBody as { measured_on: string }).measured_on).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })

  it('configure le plan : liste des fréquences, intervalle réservé à « personnalisée »', async () => {
    let updatedBody: unknown = null
    mockBodyWeight({ onUpdatePlan: (body) => (updatedBody = body) })
    const user = userEvent.setup()
    renderPanel()

    await user.click(await screen.findByRole('button', { name: 'Configurer' }))

    const dialog = await screen.findByRole('dialog')
    // Les cinq fréquences sont listées (radio sémantique), « quotidien » compris.
    for (const label of [
      'Quotidien',
      'Hebdomadaire',
      'Bimensuelle',
      'Mensuelle',
      'Personnalisée',
    ]) {
      expect(within(dialog).getByRole('radio', { name: label })).toBeInTheDocument()
    }
    // Le plan effectif (hebdomadaire) est pré-sélectionné.
    expect(within(dialog).getByRole('radio', { name: 'Hebdomadaire' })).toHaveAttribute(
      'aria-checked',
      'true',
    )

    // « Personnalisée » exige un intervalle ; les autres fréquences non.
    await user.click(within(dialog).getByRole('radio', { name: 'Personnalisée' }))
    expect(within(dialog).getByLabelText('Intervalle entre deux pesées')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('radio', { name: 'Quotidien' }))
    expect(within(dialog).queryByLabelText('Intervalle entre deux pesées')).not.toBeInTheDocument()

    await user.click(within(dialog).getByRole('button', { name: 'Enregistrer le plan' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    // PUT tolérant : le formulaire envoie toujours le jeu complet.
    expect(updatedBody).toMatchObject({
      target_weight_kg: 75,
      frequency: 'daily',
      custom_interval_days: null,
      reminders_enabled: true,
    })
  })

  it('supprime une pesée après confirmation explicite (DELETE)', async () => {
    let deleted = false
    mockBodyWeight({ onDelete: () => (deleted = true) })
    const user = userEvent.setup()
    renderPanel()

    await user.click(await screen.findByRole('button', { name: /Supprimer la pesée du/ }))

    // Confirmation en dialogue : la pesée est décrite, l'action est irréversible.
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('Supprimer cette pesée ?')).toBeInTheDocument()
    expect(within(dialog).getByText(/irréversible/)).toBeInTheDocument()

    await user.click(within(dialog).getByRole('button', { name: 'Supprimer' }))

    await waitFor(() => expect(deleted).toBe(true))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('historique compact : 5 pesées, « Tout afficher » déplie la page courante', async () => {
    const entries = Array.from({ length: 7 }, (_, index) => ({
      ...ENTRY,
      id: `entry-${index}`,
      measured_on: `2026-11-${17 + index}`,
      weight_kg: 78 + index / 10,
    }))
    mockBodyWeight({ entries })
    const user = userEvent.setup()
    renderPanel()

    // Cinq pesées affichées (les suivantes masquées) ; pas de pagination serveur
    // tant que la page courante tient dans la liste dépliée.
    await screen.findByText('Historique des pesées')
    await waitFor(() =>
      expect(
        within(screen.getByRole('list', { name: 'Historique des pesées' })).getAllByRole(
          'listitem',
        ),
      ).toHaveLength(5),
    )
    expect(screen.getByText('78,4 kg')).toBeInTheDocument()
    expect(screen.queryByText('78,6 kg')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Précédent' })).not.toBeInTheDocument()

    // Dépliage : les 7 pesées de la page, puis repli sur les cinq récentes.
    await user.click(screen.getByRole('button', { name: 'Tout afficher (7)' }))
    await waitFor(() =>
      expect(
        within(screen.getByRole('list', { name: 'Historique des pesées' })).getAllByRole(
          'listitem',
        ),
      ).toHaveLength(7),
    )
    expect(screen.getByText('78,6 kg')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Replier' }))
    await waitFor(() =>
      expect(
        within(screen.getByRole('list', { name: 'Historique des pesées' })).getAllByRole(
          'listitem',
        ),
      ).toHaveLength(5),
    )
  })

  it('pagination serveur conservée quand la page déborde (next renseigné)', async () => {
    const entries = Array.from({ length: 7 }, (_, index) => ({
      ...ENTRY,
      id: `entry-${index}`,
      measured_on: `2026-11-${17 + index}`,
    }))
    mockBodyWeight({
      entries,
      next: `${O}/api/v1/athletes/${ATHLETE_ID}/body-weight/?page=2`,
    })
    renderPanel()

    await screen.findByText('Historique des pesées')
    await waitFor(() =>
      expect(
        within(screen.getByRole('list', { name: 'Historique des pesées' })).getAllByRole(
          'listitem',
        ),
      ).toHaveLength(5),
    )
    // Précédent désactivé (première page), Suivant actif : la démo a plus d'une page.
    expect(screen.getByRole('button', { name: 'Précédent' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Suivant' })).toBeEnabled()
  })
})
