/**
 * Tests du panneau de mensurations (F24) — MSW typé sur le schéma généré.
 *
 * Couvre : résolution du profil « soi », affichage (courbes + delta serveur,
 * historique), état vide sans profil sportif, création via le dialogue
 * (mannequin + liste, parité corps/liste), validation (au moins une
 * mensuration, bornes PAR point du catalogue), conflit 409 `entry_exists`,
 * édition (PATCH = remplacement complet) et suppression confirmée.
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
const { MeasurementsPanel } = await import('./MeasurementsPanel')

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
  weight_kg: 62,
  dominant_side: 'right',
  sport: 'Athlétisme',
  notes: null,
  created_at: '2026-01-01T00:00:00Z',
  updated_at: '2026-12-01T00:00:00Z',
}

/**
 * Catalogue complet du backend (9 points) : libellés, repères et bornes sont
 * des DONNÉES — les fixtures reprennent les valeurs réelles de `sites.py`.
 */
const SITES = [
  {
    code: 'neck',
    label_fr: 'Cou',
    label_en: 'Neck',
    hint_fr: 'Sous le larynx, mètre à plat.',
    hint_en: 'Below the larynx, tape level.',
    view: 'front',
    min_cm: 25,
    max_cm: 80,
    order: 1,
  },
  {
    code: 'chest',
    label_fr: 'Poitrine',
    label_en: 'Chest',
    hint_fr: 'Autour du thorax, au point le plus fort.',
    hint_en: 'Around the chest, at the strongest point.',
    view: 'front',
    min_cm: 60,
    max_cm: 180,
    order: 2,
  },
  {
    code: 'waist',
    label_fr: 'Taille',
    label_en: 'Waist',
    hint_fr: 'Taille naturelle, au point le plus étroit.',
    hint_en: 'Natural waist, at the narrowest point.',
    view: 'front',
    min_cm: 50,
    max_cm: 200,
    order: 3,
  },
  {
    code: 'biceps',
    label_fr: 'Biceps',
    label_en: 'Biceps',
    hint_fr: 'Bras relâché le long du corps, au point le plus fort.',
    hint_en: 'Arm relaxed at the side, at the strongest point.',
    view: 'front',
    min_cm: 18,
    max_cm: 60,
    order: 4,
  },
  {
    code: 'forearm',
    label_fr: 'Avant-bras',
    label_en: 'Forearm',
    hint_fr: 'Avant-bras, au point le plus fort.',
    hint_en: 'Forearm, at the strongest point.',
    view: 'front',
    min_cm: 16,
    max_cm: 50,
    order: 5,
  },
  {
    code: 'thigh',
    label_fr: 'Cuisse',
    label_en: 'Thigh',
    hint_fr: 'Juste sous le pli fessier, au point le plus fort.',
    hint_en: 'Just below the gluteal fold, at the strongest point.',
    view: 'front',
    min_cm: 30,
    max_cm: 100,
    order: 6,
  },
  {
    code: 'wrist',
    label_fr: 'Poignet',
    label_en: 'Wrist',
    hint_fr: "Poignet, à l'extrémité distal (os saillant).",
    hint_en: 'Wrist, at the distal end (bony prominence).',
    view: 'front',
    min_cm: 12,
    max_cm: 30,
    order: 7,
  },
  {
    code: 'hip',
    label_fr: 'Hanches',
    label_en: 'Hips',
    hint_fr: 'Autour des fessiers, au point le plus fort.',
    hint_en: 'Around the buttocks, at the strongest point.',
    view: 'back',
    min_cm: 60,
    max_cm: 180,
    order: 8,
  },
  {
    code: 'calf',
    label_fr: 'Mollet',
    label_en: 'Calf',
    hint_fr: 'Mollet, au point le plus fort.',
    hint_en: 'Calf, at the strongest point.',
    view: 'back',
    min_cm: 22,
    max_cm: 70,
    order: 9,
  },
]

/** Séance telle que renvoyée par le backend (valeurs triées par catalogue). */
const ENTRY = {
  id: ENTRY_ID,
  measured_on: '2026-12-06',
  notes: 'Matin, à jeun',
  values: [
    { site_code: 'neck', value_cm: 38 },
    { site_code: 'waist', value_cm: 84 },
  ],
  created_at: '2026-12-06T07:30:00Z',
}

/** Synthèse de suivi : une seule série (taille) pour un affichage déterministe. */
function progress(overrides: Record<string, unknown> = {}) {
  return {
    session_count: 4,
    last_measured_on: '2026-12-06',
    sites: [
      {
        site_code: 'waist',
        points: [
          { date: '2026-10-04', value_cm: 87.5 },
          { date: '2026-10-25', value_cm: 86 },
          { date: '2026-11-15', value_cm: 85.5 },
          { date: '2026-12-06', value_cm: 84 },
        ],
        latest_cm: 84,
        latest_on: '2026-12-06',
        delta_cm: -1.5,
        sessions: 4,
      },
    ],
    ...overrides,
  }
}

interface MockOptions {
  athletes?: object[]
  entries?: object[]
  progressData?: Record<string, unknown>
  /** URL « suivant » de la liste (page courante qui déborde). */
  next?: string | null
  /** Intercepte la création de séance (capture le corps POST). */
  onCreate?: (body: unknown) => void
  /** Intercepte la mise à jour (capture le corps PATCH). */
  onUpdate?: (body: unknown) => void
  /** Intercepte la suppression. */
  onDelete?: () => void
}

function mockMeasurements({
  athletes = [OWN],
  entries = [ENTRY],
  progressData = {},
  next = null,
  onCreate,
  onUpdate,
  onDelete,
}: MockOptions = {}) {
  server.use(
    http.get(`${O}/api/v1/athletes/`, () =>
      HttpResponse.json({ count: athletes.length, next: null, previous: null, results: athletes }),
    ),
    http.get(`${O}/api/v1/athletes/${ATHLETE_ID}/body-measurements/sites/`, () =>
      HttpResponse.json(SITES),
    ),
    http.get(`${O}/api/v1/athletes/${ATHLETE_ID}/body-measurements/progress/`, () =>
      HttpResponse.json(progress(progressData)),
    ),
    http.get(`${O}/api/v1/athletes/${ATHLETE_ID}/body-measurements/`, () =>
      HttpResponse.json({ count: entries.length, next, previous: null, results: entries }),
    ),
    http.post(`${O}/api/v1/athletes/${ATHLETE_ID}/body-measurements/`, async ({ request }) => {
      onCreate?.(await request.json())
      return HttpResponse.json(ENTRY, { status: 201 })
    }),
    http.patch(
      `${O}/api/v1/athletes/${ATHLETE_ID}/body-measurements/${ENTRY_ID}/`,
      async ({ request }) => {
        onUpdate?.(await request.json())
        return HttpResponse.json(ENTRY)
      },
    ),
    http.delete(`${O}/api/v1/athletes/${ATHLETE_ID}/body-measurements/${ENTRY_ID}/`, () => {
      onDelete?.()
      return new HttpResponse(null, { status: 204 })
    }),
  )
}

function renderPanel() {
  return renderWithProviders([{ path: '/app/body-weight', element: <MeasurementsPanel /> }], {
    initialEntries: ['/app/body-weight'],
  })
}

describe('MeasurementsPanel (F24)', () => {
  it('affiche le suivi du profil « soi » : courbes (delta serveur) et historique', async () => {
    mockMeasurements()
    renderPanel()

    // Carte de courbes : titre + sélecteur de point (seule série = taille).
    // Le sélecteur n'apparaît qu'une fois le catalogue et la progression
    // chargés (état `ready`) : attendre la fin du chargement, pas le titre.
    expect(await screen.findByRole('combobox', { name: 'Point de mesure' })).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Point de mesure' })).toHaveTextContent('Taille')
    // Delta serveur (▲/▼) : « 1,5 cm » vs la séance précédente — aucune
    // interprétation (pas de couleur « bien/mal »).
    expect(screen.getByText('1,5 cm')).toBeInTheDocument()

    // Historique : séance avec 2 points + notes (texte composé dans un <p>).
    expect(screen.getByRole('list', { name: 'Historique des séances' })).toBeInTheDocument()
    expect(screen.getByText(/2 points/)).toBeInTheDocument()
    expect(screen.getByText(/Matin, à jeun/)).toBeInTheDocument()

    // Action principale (l'en-tête de page vit dans la coque, F24).
    expect(screen.getByRole('button', { name: 'Nouvelle séance' })).toBeInTheDocument()
  })

  it('invite à créer un profil sportif quand l’utilisateur n’en a aucun', async () => {
    mockMeasurements({ athletes: [] })
    renderPanel()

    expect(await screen.findByText('Aucun profil sportif')).toBeInTheDocument()
    const link = screen.getByRole('link', { name: 'Créer mon profil sportif' })
    expect(link).toHaveAttribute('href', '/app/account/sport')
  })

  it('affiche l’état vide (courbes + historique) sans aucune séance', async () => {
    mockMeasurements({
      entries: [],
      progressData: { session_count: 0, last_measured_on: null, sites: [] },
    })
    renderPanel()

    // Courbes vides : message + action (ouvre le dialogue de saisie).
    expect(await screen.findByText('Aucune mensuration pour le moment.')).toBeInTheDocument()
    // Historique vide : message + action.
    expect(screen.getByText('Aucune séance')).toBeInTheDocument()
  })

  it('crée une séance depuis le dialogue (POST puis fermeture, parité corps/liste)', async () => {
    let createdBody: unknown = null
    mockMeasurements({ onCreate: (body) => (createdBody = body) })
    const user = userEvent.setup()
    renderPanel()

    await user.click(await screen.findByRole('button', { name: 'Nouvelle séance' }))

    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('Nouvelle séance de mensurations')).toBeInTheDocument()
    // Date par défaut : celle du jour (format ISO local).
    const dateInput = within(dialog).getByLabelText('Date de la séance')
    expect((dateInput as HTMLInputElement).value).toMatch(/^\d{4}-\d{2}-\d{2}$/)

    // Saisie par la liste clavier (parité avec le mannequin).
    await user.type(within(dialog).getByLabelText('Taille'), '84.5')

    // Parité corps/liste : le marqueur du mannequin devient REMPLI avec la valeur.
    expect(within(dialog).getByRole('button', { name: 'Taille : 84,5 cm' })).toBeInTheDocument()

    await user.click(within(dialog).getByRole('button', { name: 'Enregistrer la séance' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    // Valeurs au format backend, dans l'ordre du catalogue ; notes vidées.
    expect(createdBody).toMatchObject({
      measured_on: (dateInput as HTMLInputElement).value,
      notes: '',
      values: [{ site_code: 'waist', value_cm: 84.5 }],
    })
  })

  it('valide : au moins une mensuration (bandeau global, pas de requête)', async () => {
    let created = false
    mockMeasurements({ onCreate: () => (created = true) })
    const user = userEvent.setup()
    renderPanel()

    await user.click(await screen.findByRole('button', { name: 'Nouvelle séance' }))

    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: 'Enregistrer la séance' }))

    expect(
      await within(dialog).findByText('Saisissez au moins une mensuration.'),
    ).toBeInTheDocument()
    expect(created).toBe(false)
    // Le dialogue reste ouvert.
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it('valide : borne par point du catalogue (erreur sous le champ)', async () => {
    let created = false
    mockMeasurements({ onCreate: () => (created = true) })
    const user = userEvent.setup()
    renderPanel()

    await user.click(await screen.findByRole('button', { name: 'Nouvelle séance' }))

    const dialog = await screen.findByRole('dialog')
    // Hors bornes : la taille est bornée 50–200 cm côté backend.
    await user.type(within(dialog).getByLabelText('Taille'), '250')
    await user.click(within(dialog).getByRole('button', { name: 'Enregistrer la séance' }))

    const error = await within(dialog).findByText('Valeur hors bornes (50–200 cm).')
    expect(error).toHaveAttribute('role', 'alert')
    // Le champ fautif est signalé.
    expect(within(dialog).getByLabelText('Taille')).toHaveAttribute('aria-invalid', 'true')
    expect(created).toBe(false)
  })

  it('conflit 409 entry_exists : message dédié (séance déjà ce jour)', async () => {
    mockMeasurements()
    // Le 409 prime sur le POST de base : `server.use` empile avec priorité
    // décroissante (le dernier appelé passe en premier).
    server.use(
      http.post(`${O}/api/v1/athletes/${ATHLETE_ID}/body-measurements/`, () =>
        HttpResponse.json(
          {
            error: {
              code: 'entry_exists',
              message: 'Une séance existe déjà pour cette date.',
            },
          },
          { status: 409 },
        ),
      ),
    )
    const user = userEvent.setup()
    renderPanel()

    await user.click(await screen.findByRole('button', { name: 'Nouvelle séance' }))

    const dialog = await screen.findByRole('dialog')
    await user.type(within(dialog).getByLabelText('Taille'), '84.5')
    await user.click(within(dialog).getByRole('button', { name: 'Enregistrer la séance' }))

    expect(
      await within(dialog).findByText(
        'Une séance existe déjà pour cette date — modifiez-la depuis l’historique.',
      ),
    ).toBeInTheDocument()
    // Le dialogue reste ouvert pour corriger la date.
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it('modifie une séance (PATCH = remplacement complet des valeurs)', async () => {
    let updatedBody: unknown = null
    mockMeasurements({ onUpdate: (body) => (updatedBody = body) })
    const user = userEvent.setup()
    renderPanel()

    await user.click(await screen.findByRole('button', { name: /Modifier la séance du/ }))

    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('Modifier la séance de mensurations')).toBeInTheDocument()
    // Valeurs pré-remplies depuis la séance (chaînes, comme la saisie).
    // Inputs de type number : `toHaveValue` compare le nombre (valueAsNumber).
    expect(within(dialog).getByLabelText('Taille')).toHaveValue(84)
    expect(within(dialog).getByLabelText('Cou')).toHaveValue(38)

    // Modification d'une valeur : le PATCH envoie le jeu COMPLET, trié par
    // catalogue (cou avant taille).
    await user.type(within(dialog).getByLabelText('Taille'), '.5')
    await user.click(within(dialog).getByRole('button', { name: 'Enregistrer les modifications' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(updatedBody).toMatchObject({
      measured_on: '2026-12-06',
      notes: 'Matin, à jeun',
      values: [
        { site_code: 'neck', value_cm: 38 },
        { site_code: 'waist', value_cm: 84.5 },
      ],
    })
  })

  it('supprime une séance après confirmation explicite (DELETE)', async () => {
    let deleted = false
    mockMeasurements({ onDelete: () => (deleted = true) })
    const user = userEvent.setup()
    renderPanel()

    await user.click(await screen.findByRole('button', { name: /Supprimer la séance du/ }))

    // Confirmation en dialogue : la séance est décrite (date + nombre de
    // points), l'action est irréversible.
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('Supprimer cette séance ?')).toBeInTheDocument()
    expect(within(dialog).getByText(/irréversible/)).toBeInTheDocument()

    await user.click(within(dialog).getByRole('button', { name: 'Supprimer' }))

    await waitFor(() => expect(deleted).toBe(true))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('pagination serveur conservée quand la page déborde (next renseigné)', async () => {
    const entries = Array.from({ length: 7 }, (_, index) => ({
      ...ENTRY,
      id: `entry-${index}`,
      measured_on: `2026-11-${10 + index}`,
    }))
    mockMeasurements({
      entries,
      next: `${O}/api/v1/athletes/${ATHLETE_ID}/body-measurements/?page=2`,
    })
    renderPanel()

    await screen.findByRole('list', { name: 'Historique des séances' })
    // Précédent désactivé (première page), Suivant actif : la démo a plus d'une page.
    expect(screen.getByRole('button', { name: 'Précédent' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Suivant' })).toBeEnabled()
  })
})
