/**
 * Tests du panneau de mensurations (F24) — MSW typé sur le schéma généré.
 *
 * Couvre : résolution du profil « soi », affichage (courbes multi-séries +
 * cases à cocher, carte « dernières mensurations » en lecture seule,
 * historique), état vide sans profil sportif, création via le dialogue
 * (mannequin + liste, parité corps/liste), validation (au moins une
 * mensuration — SANS borne : la saisie est libre), points BILATÉRAUX
 * (sélecteur de côté, une valeur par côté), conflit 409 `entry_exists`,
 * édition (PATCH = remplacement complet), suppression confirmée et règle
 * silhouette/sexe du profil.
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
 * Catalogue complet du backend (9 points) : libellés, repères et indicateur
 * `bilateral` sont des DONNÉES — les fixtures reprennent les valeurs réelles
 * de `sites.py` (membres bilatéraux, tronc unique). Aucune borne : la saisie
 * est libre.
 */
const SITES = [
  {
    code: 'neck',
    label_fr: 'Cou',
    label_en: 'Neck',
    hint_fr: 'Sous le larynx, mètre à plat.',
    hint_en: 'Below the larynx, tape level.',
    view: 'front',
    bilateral: false,
    order: 1,
  },
  {
    code: 'chest',
    label_fr: 'Poitrine',
    label_en: 'Chest',
    hint_fr: 'Autour du thorax, au point le plus fort.',
    hint_en: 'Around the chest, at the strongest point.',
    view: 'front',
    bilateral: false,
    order: 2,
  },
  {
    code: 'waist',
    label_fr: 'Taille',
    label_en: 'Waist',
    hint_fr: 'Taille naturelle, au point le plus étroit.',
    hint_en: 'Natural waist, at the narrowest point.',
    view: 'front',
    bilateral: false,
    order: 3,
  },
  {
    code: 'biceps',
    label_fr: 'Biceps',
    label_en: 'Biceps',
    hint_fr: 'Bras relâché le long du corps, au point le plus fort.',
    hint_en: 'Arm relaxed at the side, at the strongest point.',
    view: 'front',
    bilateral: true,
    order: 4,
  },
  {
    code: 'forearm',
    label_fr: 'Avant-bras',
    label_en: 'Forearm',
    hint_fr: 'Avant-bras, au point le plus fort.',
    hint_en: 'Forearm, at the strongest point.',
    view: 'front',
    bilateral: true,
    order: 5,
  },
  {
    code: 'thigh',
    label_fr: 'Cuisse',
    label_en: 'Thigh',
    hint_fr: 'Juste sous le pli fessier, au point le plus fort.',
    hint_en: 'Just below the gluteal fold, at the strongest point.',
    view: 'front',
    bilateral: true,
    order: 6,
  },
  {
    code: 'wrist',
    label_fr: 'Poignet',
    label_en: 'Wrist',
    hint_fr: "Poignet, à l'extrémité distal (os saillant).",
    hint_en: 'Wrist, at the distal end (bony prominence).',
    view: 'front',
    bilateral: true,
    order: 7,
  },
  {
    code: 'hip',
    label_fr: 'Hanches',
    label_en: 'Hips',
    hint_fr: 'Autour des fessiers, au point le plus fort.',
    hint_en: 'Around the buttocks, at the strongest point.',
    view: 'back',
    bilateral: false,
    order: 8,
  },
  {
    code: 'calf',
    label_fr: 'Mollet',
    label_en: 'Calf',
    hint_fr: 'Mollet, au point le plus fort.',
    hint_en: 'Calf, at the strongest point.',
    view: 'back',
    bilateral: true,
    order: 9,
  },
]

/** Saisie telle que renvoyée par le backend (valeurs triées par catalogue). */
const ENTRY = {
  id: ENTRY_ID,
  measured_on: '2026-12-06',
  notes: 'Matin, à jeun',
  values: [
    { site_code: 'neck', side: '', value_cm: 38 },
    { site_code: 'waist', side: '', value_cm: 84 },
  ],
  created_at: '2026-12-06T07:30:00Z',
}

/** Synthèse de suivi : une seule série (taille, tronc) pour un affichage déterministe. */
function progress(overrides: Record<string, unknown> = {}) {
  return {
    session_count: 4,
    last_measured_on: '2026-12-06',
    sites: [
      {
        site_code: 'waist',
        side: '',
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
  /** Intercepte la création de saisie (capture le corps POST). */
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
  it('affiche le suivi du profil « soi » : courbes et historique', async () => {
    mockMeasurements()
    renderPanel()

    // Carte de courbes : titre + bouton « Courbes » (sérialiseur n'apparaît
    // qu'une fois le catalogue et la progression chargés : état `ready`).
    // Seule série du fixture = taille → « 1/1 » + légende.
    expect(await screen.findByRole('button', { name: /Courbes/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Courbes/ })).toHaveTextContent('1/1')
    expect(screen.getByRole('list', { name: 'Légende du graphique' })).toHaveTextContent('Taille')

    // Historique : saisie avec 2 points + notes (texte composé dans un <p>).
    expect(screen.getByRole('list', { name: 'Historique des mensurations' })).toBeInTheDocument()
    expect(screen.getByText(/2 points/)).toBeInTheDocument()
    expect(screen.getByText(/Matin, à jeun/)).toBeInTheDocument()

    // Action principale (l'en-tête de page vit dans la coque, F24).
    expect(screen.getByRole('button', { name: 'Nouvelles mensurations' })).toBeInTheDocument()
  })

  it('compare plusieurs séries : cases à cocher du popover « Courbes »', async () => {
    // Trois séries : taille (tronc) + biceps par côté — le cas « voir la
    // différence gauche/droite » de la demande.
    mockMeasurements({
      progressData: {
        sites: [
          {
            site_code: 'waist',
            side: '',
            points: [
              { date: '2026-10-04', value_cm: 87.5 },
              { date: '2026-12-06', value_cm: 84 },
            ],
            latest_cm: 84,
            latest_on: '2026-12-06',
            delta_cm: null,
            sessions: 2,
          },
          {
            site_code: 'biceps',
            side: 'left',
            points: [{ date: '2026-12-06', value_cm: 34 }],
            latest_cm: 34,
            latest_on: '2026-12-06',
            delta_cm: null,
            sessions: 1,
          },
          {
            site_code: 'biceps',
            side: 'right',
            points: [{ date: '2026-12-06', value_cm: 35 }],
            latest_cm: 35,
            latest_on: '2026-12-06',
            delta_cm: null,
            sessions: 1,
          },
        ],
      },
    })
    renderPanel()

    const curvesButton = await screen.findByRole('button', { name: /Courbes/ })
    await waitFor(() => expect(curvesButton).toHaveTextContent('3/3'))

    // Tout est affiché par défaut : une entrée de légende par (point, côté).
    const legend = screen.getByRole('list', { name: 'Légende du graphique' })
    expect(legend).toHaveTextContent('Taille')
    expect(legend).toHaveTextContent('Biceps (côté gauche)')
    expect(legend).toHaveTextContent('Biceps (côté droit)')

    // Le popover énumère les trois séries, toutes cochées.
    await userEvent.click(curvesButton)
    const left = await screen.findByRole('checkbox', { name: 'Biceps (côté gauche)' })
    const right = screen.getByRole('checkbox', { name: 'Biceps (côté droit)' })
    const waist = screen.getByRole('checkbox', { name: 'Taille' })
    expect(left).toBeChecked()
    expect(right).toBeChecked()
    expect(waist).toBeChecked()

    // Décocher « biceps droit » : la légende suit, le compteur aussi.
    await userEvent.click(right)
    await waitFor(() => expect(legend).not.toHaveTextContent('Biceps (côté droit)'))
    expect(curvesButton).toHaveTextContent('2/3')

    // Recocher : la série revient.
    await userEvent.click(screen.getByRole('checkbox', { name: 'Biceps (côté droit)' }))
    await waitFor(() => expect(legend).toHaveTextContent('Biceps (côté droit)'))

    // Tout décocher (droit a été re-coché ci-dessus) : message dédié, sans
    // CTA — le bouton « Courbes » reste disponible pour recomcher.
    for (const name of ['Biceps (côté droit)', 'Biceps (côté gauche)', 'Taille']) {
      await userEvent.click(screen.getByRole('checkbox', { name }))
    }
    expect(
      await screen.findByText('Aucune courbe sélectionnée — cochez au moins un point de mesure.'),
    ).toBeInTheDocument()
  })

  it('invite à créer un profil sportif quand l’utilisateur n’en a aucun', async () => {
    mockMeasurements({ athletes: [] })
    renderPanel()

    expect(await screen.findByText('Aucun profil sportif')).toBeInTheDocument()
    const link = screen.getByRole('link', { name: 'Créer mon profil sportif' })
    expect(link).toHaveAttribute('href', '/app/account/sport')
  })

  it('affiche l’état vide (courbes + historique) sans aucune mensuration', async () => {
    mockMeasurements({
      entries: [],
      progressData: { session_count: 0, last_measured_on: null, sites: [] },
    })
    renderPanel()

    // Courbes vides : message + action (ouvre le dialogue de saisie).
    expect(await screen.findByText('Aucune mensuration pour le moment.')).toBeInTheDocument()
    // Historique vide : message + action.
    expect(screen.getByText('Aucune mensuration')).toBeInTheDocument()
  })

  it('affiche les dernières mensurations sur le corps (carte en lecture seule)', async () => {
    mockMeasurements({
      progressData: {
        sites: [
          {
            site_code: 'waist',
            side: '',
            points: [{ date: '2026-12-06', value_cm: 84 }],
            latest_cm: 84,
            latest_on: '2026-12-06',
            delta_cm: null,
            sessions: 1,
          },
          {
            site_code: 'biceps',
            side: 'left',
            points: [{ date: '2026-12-06', value_cm: 34 }],
            latest_cm: 34,
            latest_on: '2026-12-06',
            delta_cm: null,
            sessions: 1,
          },
          {
            site_code: 'biceps',
            side: 'right',
            points: [{ date: '2026-12-06', value_cm: 35 }],
            latest_cm: 35,
            latest_on: '2026-12-06',
            delta_cm: null,
            sessions: 1,
          },
        ],
      },
    })
    renderPanel()

    // Carte à côté des courbes : titre + date de la dernière saisie (la
    // description n'apparaît qu'une fois la progression chargée).
    expect(await screen.findByText('Dernières mensurations')).toBeInTheDocument()
    expect(await screen.findByText(/Dernière saisie/)).toBeInTheDocument()

    // Dernière valeur par (point, côté) — liste énoncée (les marqueurs du
    // mannequin en lecture seule sont décoratifs).
    expect(await screen.findByText('Taille — 84 cm')).toBeInTheDocument()
    expect(screen.getByText('Biceps (côté gauche) — 34 cm')).toBeInTheDocument()
    expect(screen.getByText('Biceps (côté droit) — 35 cm')).toBeInTheDocument()

    // Lecture seule : aucun marqueur cliquable (seul le dialogue de saisie en
    // propose) ; le choix Face/Dos reste disponible, pas de choix de silhouette.
    expect(screen.queryByRole('button', { name: /Taille/ })).toBeNull()
    expect(screen.getByRole('radio', { name: 'Dos' })).toBeInTheDocument()
    expect(screen.queryByRole('radio', { name: 'Femme' })).toBeNull()
  })

  it('carte « dernières mensurations » : message vide sans action (CTA sur les courbes)', async () => {
    mockMeasurements({
      entries: [],
      progressData: { session_count: 0, last_measured_on: null, sites: [] },
    })
    renderPanel()

    expect(await screen.findByText('Aucune mensuration enregistrée.')).toBeInTheDocument()
    // Une seule CTA de création (celle des courbes) : pas d'action dupliquée.
    expect(
      screen.getByRole('button', { name: 'Enregistrer mes premières mensurations' }),
    ).toBeInTheDocument()
  })

  it(
    'crée des mensurations depuis le dialogue (POST puis fermeture, parité corps/liste)',
    { timeout: 15_000 },
    async () => {
      let createdBody: unknown = null
      mockMeasurements({ onCreate: (body) => (createdBody = body) })
      const user = userEvent.setup()
      renderPanel()

      await user.click(await screen.findByRole('button', { name: 'Nouvelles mensurations' }))

      const dialog = await screen.findByRole('dialog')
      expect(within(dialog).getByText('Nouvelles mensurations')).toBeInTheDocument()
      // Date par défaut : celle du jour (format ISO local).
      const dateInput = within(dialog).getByLabelText('Date des mensurations')
      expect((dateInput as HTMLInputElement).value).toMatch(/^\d{4}-\d{2}-\d{2}$/)

      // Saisie par la liste clavier (parité avec le mannequin).
      await user.type(within(dialog).getByLabelText('Taille'), '84.5')

      // Parité corps/liste : le marqueur du mannequin devient REMPLI avec la valeur.
      expect(within(dialog).getByRole('button', { name: 'Taille : 84,5 cm' })).toBeInTheDocument()

      await user.click(within(dialog).getByRole('button', { name: 'Enregistrer' }))

      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
      // Valeurs au format backend, dans l'ordre du catalogue ; notes vidées ;
      // tronc : pas de côté dans le payload.
      expect(createdBody).toMatchObject({
        measured_on: (dateInput as HTMLInputElement).value,
        notes: '',
        values: [{ site_code: 'waist', value_cm: 84.5 }],
      })
    },
  )

  it('valide : au moins une mensuration (bandeau global, pas de requête)', async () => {
    let created = false
    mockMeasurements({ onCreate: () => (created = true) })
    const user = userEvent.setup()
    renderPanel()

    await user.click(await screen.findByRole('button', { name: 'Nouvelles mensurations' }))

    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: 'Enregistrer' }))

    expect(
      await within(dialog).findByText('Saisissez au moins une mensuration.'),
    ).toBeInTheDocument()
    expect(created).toBe(false)
    // Le dialogue reste ouvert.
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it('bilatéral : sélecteur de côté + un champ par côté ; tronc sans sélecteur', async () => {
    mockMeasurements()
    const user = userEvent.setup()
    renderPanel()

    await user.click(await screen.findByRole('button', { name: 'Nouvelles mensurations' }))
    const dialog = await screen.findByRole('dialog')

    // Défaut : « les deux côtés » → un champ par côté (points des membres).
    expect(within(dialog).getByLabelText('Biceps (côté gauche)')).toBeInTheDocument()
    expect(within(dialog).getByLabelText('Biceps (côté droit)')).toBeInTheDocument()

    // Tronc : pas de sélecteur de côté (champ unique, sans suffixe).
    expect(within(dialog).queryByRole('combobox', { name: 'Poitrine — côtés mesurés' })).toBeNull()

    // Passage à « côté gauche » uniquement : le champ droit disparaît.
    await user.click(within(dialog).getByRole('combobox', { name: 'Biceps — côtés mesurés' }))
    await user.click(await screen.findByRole('option', { name: 'Côté gauche' }))
    expect(within(dialog).queryByLabelText('Biceps (côté droit)')).toBeNull()
    expect(within(dialog).getByLabelText('Biceps (côté gauche)')).toBeInTheDocument()
  }, 15_000)

  it(
    'crée avec un point bilatéral : une valeur par côté (POST avec sides)',
    { timeout: 15_000 },
    async () => {
      let createdBody: unknown = null
      mockMeasurements({ onCreate: (body) => (createdBody = body) })
      const user = userEvent.setup()
      renderPanel()

      await user.click(await screen.findByRole('button', { name: 'Nouvelles mensurations' }))
      const dialog = await screen.findByRole('dialog')

      await user.type(within(dialog).getByLabelText('Biceps (côté gauche)'), '34')
      await user.type(within(dialog).getByLabelText('Biceps (côté droit)'), '35')
      await user.type(within(dialog).getByLabelText('Taille'), '84.5')

      // Parité corps/liste : un marqueur REMPLI par côté sélectionné.
      expect(
        within(dialog).getByRole('button', { name: 'Biceps (côté gauche) : 34 cm' }),
      ).toBeInTheDocument()
      expect(
        within(dialog).getByRole('button', { name: 'Biceps (côté droit) : 35 cm' }),
      ).toBeInTheDocument()

      await user.click(within(dialog).getByRole('button', { name: 'Enregistrer' }))

      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
      // Ordre : catalogue (taille avant biceps) puis côté canonique (gauche puis
      // droite) ; le tronc part sans côté.
      expect(createdBody).toMatchObject({
        values: [
          { site_code: 'waist', value_cm: 84.5 },
          { site_code: 'biceps', side: 'left', value_cm: 34 },
          { site_code: 'biceps', side: 'right', value_cm: 35 },
        ],
      })
    },
  )

  it('mannequin : la silhouette suit le sexe du profil (règle générale)', async () => {
    mockMeasurements()
    const user = userEvent.setup()
    renderPanel()

    await user.click(await screen.findByRole('button', { name: 'Nouvelles mensurations' }))
    const dialog = await screen.findByRole('dialog')

    // Profil « soi » : sexe féminin → silhouette FEMME par défaut. Le coach
    // peut librement changer (SegmentedControl reste fonctionnel).
    expect(within(dialog).getByRole('radio', { name: 'Femme' })).toHaveAttribute(
      'data-state',
      'checked',
    )
    expect(within(dialog).getByRole('radio', { name: 'Homme' })).toHaveAttribute(
      'data-state',
      'unchecked',
    )
  })

  it('conflit 409 entry_exists : message dédié (mensurations déjà ce jour)', async () => {
    mockMeasurements()
    // Le 409 prime sur le POST de base : `server.use` empile avec priorité
    // décroissante (le dernier appelé passe en premier).
    server.use(
      http.post(`${O}/api/v1/athletes/${ATHLETE_ID}/body-measurements/`, () =>
        HttpResponse.json(
          {
            error: {
              code: 'entry_exists',
              message: 'Des mensurations existent déjà pour cette date.',
            },
          },
          { status: 409 },
        ),
      ),
    )
    const user = userEvent.setup()
    renderPanel()

    await user.click(await screen.findByRole('button', { name: 'Nouvelles mensurations' }))

    const dialog = await screen.findByRole('dialog')
    await user.type(within(dialog).getByLabelText('Taille'), '84.5')
    await user.click(within(dialog).getByRole('button', { name: 'Enregistrer' }))

    expect(
      await within(dialog).findByText(
        'Des mensurations existent déjà pour cette date — modifiez-les depuis l’historique.',
      ),
    ).toBeInTheDocument()
    // Le dialogue reste ouvert pour corriger la date.
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it('modifie des mensurations (PATCH = remplacement complet des valeurs)', async () => {
    let updatedBody: unknown = null
    mockMeasurements({ onUpdate: (body) => (updatedBody = body) })
    const user = userEvent.setup()
    renderPanel()

    await user.click(await screen.findByRole('button', { name: /Modifier les mensurations du/ }))

    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('Modifier les mensurations')).toBeInTheDocument()
    // Valeurs pré-remplies depuis la saisie (chaînes, comme la saisie).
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

  it('supprime des mensurations après confirmation explicite (DELETE)', async () => {
    let deleted = false
    mockMeasurements({ onDelete: () => (deleted = true) })
    const user = userEvent.setup()
    renderPanel()

    await user.click(await screen.findByRole('button', { name: /Supprimer les mensurations du/ }))

    // Confirmation en dialogue : la saisie est décrite (date + nombre de
    // points), l'action est irréversible.
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('Supprimer ces mensurations ?')).toBeInTheDocument()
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

    await screen.findByRole('list', { name: 'Historique des mensurations' })
    // Précédent désactivé (première page), Suivant actif : la démo a plus d'une page.
    expect(screen.getByRole('button', { name: 'Précédent' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Suivant' })).toBeEnabled()
  })
})
