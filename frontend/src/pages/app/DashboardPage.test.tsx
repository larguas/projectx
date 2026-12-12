import { http, HttpResponse } from 'msw'
import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { AthleteSummary } from '@/features/athletes/athleteApi'
import type { BodyWeightProgress } from '@/features/body-weight/bodyWeightApi'
import { useSessionStore, type SessionUser } from '@/features/authentication/sessionStore'
import {
  OWN_ATHLETE_ID,
  SHARED_ATHLETE_ID,
  SESSION_A_ID,
  SESSION_B_ID,
  athleteProfile,
  athleteSummary,
  athleteSummaryWithMuscles,
  bodyWeightProgress,
  daysAgo,
  paginated,
  sessionRow,
} from '@/features/dashboard/fixtures'
import { TEST_API_ORIGIN } from '@/test/api-origin'
import { renderWithProviders } from '@/test/render'
import { server } from '@/test/server'
import { useActiveAthleteStore } from '@/stores/activeAthleteStore'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

// Import dynamique APRÈS le stub : le client d’API résout l’origine au chargement du module.
const { DashboardPage } = await import('./DashboardPage')

const O = TEST_API_ORIGIN

/** Utilisateur connecté (store de session en mémoire, pas de réseau d'auth). */
const USER: SessionUser = {
  id: '11111111-0000-4000-8000-000000000001',
  email: 'camille.dubois@example.com',
  first_name: 'Camille',
  last_name: 'Dubois',
  is_active: true,
  date_joined: '2026-01-01T00:00:00Z',
  email_verified_at: '2026-01-02T00:00:00Z',
  photo: null,
  locale: 'fr',
  timezone: 'Europe/Paris',
}

/** Module PC autorisé (champ lu par les signaux d'onboarding : `client_type`). */
const PC_CLIENT = { id: 'client-pc-1', client_type: 'pc_agent' }
/** Capteur visible (seul le nombre de résultats compte pour l'onboarding). */
const DEVICE = { id: 'device-demo-1', name: 'Capteur démo' }

interface DashboardHandlersOptions {
  /** Liste compacte (`GET /sessions/?athlete=&page_size=5`), plus récentes d'abord. */
  sessions?: object[]
  athletes?: object[]
  devices?: object[]
  clients?: object[]
  /** Réponse de `GET /athletes/{id}/summary/`. */
  summary?: AthleteSummary
  /** Réponse de `GET /athletes/{id}/body-weight/progress/` (carte « Poids »). */
  progressData?: Partial<BodyWeightProgress>
  onSessionsRequest?: (url: URL) => void
  onSummaryRequest?: (url: URL) => void
  onProgressRequest?: (url: URL) => void
  /** La première requête de synthèse échoue (500), les suivantes réussissent. */
  summaryFailFirst?: boolean
  /** La première requête de progression pondérale échoue (500), les suivantes réussissent. */
  progressFailFirst?: boolean
}

/** Handlers MSW des dépendances du tableau de bord (endpoints réels). */
function dashboardHandlers(options: DashboardHandlersOptions = {}) {
  const {
    sessions = [],
    athletes = [athleteProfile()],
    devices = [],
    clients = [],
    summary = athleteSummary(),
    progressData,
    onSessionsRequest,
    onSummaryRequest,
    onProgressRequest,
    summaryFailFirst = false,
    progressFailFirst = false,
  } = options

  let summaryCalls = 0
  let progressCalls = 0

  return [
    http.get(`${O}/api/v1/athletes/`, () => HttpResponse.json(paginated(athletes))),
    http.get(`${O}/api/v1/devices/`, () => HttpResponse.json(paginated(devices))),
    http.get(`${O}/api/v1/auth/clients/`, () => HttpResponse.json(paginated(clients))),
    // Catalogue musculaire : le dialogue de création est monté (fermé) sur la page.
    http.get(`${O}/api/v1/muscles/`, () => HttpResponse.json(paginated([]))),
    http.get(`${O}/api/v1/muscle-groups/`, () => HttpResponse.json(paginated([]))),
    http.get(`${O}/api/v1/sessions/`, ({ request }) => {
      onSessionsRequest?.(new URL(request.url))
      return HttpResponse.json(paginated(sessions))
    }),
    http.get(`${O}/api/v1/athletes/:athletePk/summary/`, ({ request }) => {
      onSummaryRequest?.(new URL(request.url))
      if (summaryFailFirst && ++summaryCalls === 1) {
        return HttpResponse.json(
          { error: { code: 'internal', message: 'Erreur interne.' } },
          { status: 500 },
        )
      }
      return HttpResponse.json(summary)
    }),
    // Suivi pondéral (carte « Poids ») : endpoint propriétaire, appelé uniquement
    // pour le profil propio (l'isolation est testée plus bas).
    http.get(`${O}/api/v1/athletes/:athletePk/body-weight/progress/`, ({ request }) => {
      onProgressRequest?.(new URL(request.url))
      if (progressFailFirst && ++progressCalls === 1) {
        return HttpResponse.json(
          { error: { code: 'internal', message: 'Erreur interne.' } },
          { status: 500 },
        )
      }
      return HttpResponse.json(bodyWeightProgress(progressData))
    }),
  ]
}

function renderDashboard() {
  return renderWithProviders([{ path: '*', element: <DashboardPage /> }], {
    initialEntries: ['/app'],
  })
}

/** Contenu de la carte portant ce libellé (le `<p>` libellé, pas un titre de section). */
function statCard(label: string): HTMLElement {
  const labelEl = screen.getAllByText(label).find((el) => el.tagName === 'P') as HTMLElement
  return labelEl.parentElement as HTMLElement
}

describe('DashboardPage (F13)', () => {
  beforeEach(() => {
    useSessionStore.setState({ accessToken: 'test-access-token', user: USER })
    useActiveAthleteStore.setState({ activeAthleteId: null })
  })

  it('avec données : cartes agrégées, dernières séances et réserves du backend en tendance', async () => {
    const bStart = daysAgo(1)
    const sessionA = sessionRow({ id: SESSION_A_ID })
    const sessionB = sessionRow({
      id: SESSION_B_ID,
      exercise: null,
      created_at: bStart,
      started_at: bStart,
      ended_at: new Date(Date.parse(bStart) + 42 * 60_000).toISOString(),
      warnings: ['setup_not_declared'],
    })
    server.use(
      ...dashboardHandlers({
        sessions: [sessionB, sessionA], // plus récentes d'abord (tri backend) — liste compacte
        summary: athleteSummary({
          sessions: {
            count_7d: 2,
            count_30d: 2,
            count_90d: 2,
            previous_7d_count: 0,
            previous_30d_count: 0,
            total_duration_s: 42 * 60 * 2,
            last_session: sessionB,
            attention_count: 1,
            completed_count: 2,
            attention: [sessionB],
          },
          trend: {
            period_days: 30,
            metric: 'rms',
            zone: null,
            points: [{ session_id: SESSION_A_ID, date: daysAgo(2), value: 50 }],
            caveats: ['low_signal_quality'],
          },
        }),
      }),
    )
    renderDashboard()

    // Salutation issue du profil de session.
    expect(await screen.findByText('Bonjour, Camille')).toBeInTheDocument()

    // Fin du chargement de la synthèse (les cartes rendent un squelette avant).
    await screen.findByText('Séances · 7 derniers jours')

    // Cartes agrégées côté serveur : 2 séances sur 7 j et 30 j, 2 × 42 min, 1 à examiner.
    expect(within(statCard('Séances · 7 derniers jours')).getByText('2')).toBeInTheDocument()
    expect(within(statCard('Séances · 30 derniers jours')).getByText('2')).toBeInTheDocument()
    expect(within(statCard('Durée cumulée')).getByText('1 h 24')).toBeInTheDocument()
    expect(within(statCard('À examiner')).getByText('1')).toBeInTheDocument()

    // Dernière séance : la plus récente (B, sans exercice → type de séance).
    const lastSessionCard = statCard('Dernière séance')
    expect(within(lastSessionCard).getByText('Entraînement')).toBeInTheDocument()
    // Graph-first : le graphique montre la durée de la séance (42 min).
    expect(within(lastSessionCard).getByText('42 min')).toBeInTheDocument()

    // Dernières séances : lien vers le détail (liste compacte `GET /sessions/`).
    const link = await screen.findByRole('link', { name: /Bench Press/ })
    expect(link).toHaveAttribute('href', `/app/sessions/${SESSION_A_ID}`)

    // Tendance : graphique (pas d'état vide), réserves du backend affichées.
    expect(await screen.findByText('Tendance')).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Indicateur' })).toBeInTheDocument()
    expect(screen.queryByText('Pas encore de tendance')).not.toBeInTheDocument()
    expect(
      await screen.findByText('Qualité du signal dégradée sur une partie de la séance.'),
    ).toBeInTheDocument()

    // « À examiner » : B porte un avertissement backend.
    expect(await screen.findByText('1 avertissement')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('nouvelles cartes : statistiques enrichies, muscles et sélection de zone', async () => {
    const summaryUrls: URL[] = []
    server.use(
      ...dashboardHandlers({
        summary: athleteSummaryWithMuscles(),
        onSummaryRequest: (url) => summaryUrls.push(url),
      }),
    )
    renderDashboard()

    // Cartes statistiques enrichies : groupes actifs, zone la plus sollicitée
    // (premier groupe du backend, tri value desc) et delta 7 j (5 vs 2 → +150 %).
    // Les cartes rendent un squelette jusqu'à l'arrivée des données : on attend
    // le libellé (présent avec les valeurs dans le même rendu), puis on lit celles-ci.
    await screen.findByText('Groupes musculaires actifs')

    // Dernière séance : durée de la séance affichée (sessionRow : 42 min).
    expect(within(statCard('Dernière séance')).getByText('42 min')).toBeInTheDocument()
    const activeCard = statCard('Groupes musculaires actifs')
    expect(within(activeCard).getByText('3')).toBeInTheDocument()
    const topZone = statCard('Zone la plus sollicitée')
    expect(within(topZone).getByText('Cuisse')).toBeInTheDocument()
    expect(within(topZone).getByText('46,8 µV')).toBeInTheDocument()
    // Pct mis en exergue (chiffres gras) + caption descriptive séparée.
    expect(within(statCard('Séances · 7 derniers jours')).getByText('+150 %')).toBeInTheDocument()
    expect(
      within(statCard('Séances · 7 derniers jours')).getByText('vs 7 j précédents'),
    ).toBeInTheDocument()
    // Delta 30 j (14 vs 6 → +133 %) sur la carte « 30 derniers jours ».
    expect(within(statCard('Séances · 30 derniers jours')).getByText('+133 %')).toBeInTheDocument()
    expect(
      within(statCard('Séances · 30 derniers jours')).getByText('vs 30 j précédents'),
    ).toBeInTheDocument()

    // Activité quotidienne : les 14 jours de la synthèse.
    expect(await screen.findByText('Activité quotidienne')).toBeInTheDocument()

    // Heatmap annuelle (bloc `heatmap` de la synthèse) : titre + échelle des
    // niveaux rendus (365 jours → grille pleine, pas d'état vide).
    expect(await screen.findByText('Activité annuelle')).toBeInTheDocument()
    expect(screen.getByText('Moins')).toBeInTheDocument()
    expect(screen.getByText('Plus')).toBeInTheDocument()

    // Activité musculaire : groupes backend triés par value (Cuisse en tête).
    expect(await screen.findByText('Activité musculaire')).toBeInTheDocument()

    // Équilibre : top 3 par asymétrie décroissante (Gastrocnémien 23, Vaste
    // latéral 20,1, Moyen fessier 12,4) — Rectus fémoral (2,7) écarté.
    expect(await screen.findByText('Gastrocnémien')).toBeInTheDocument()
    expect(screen.getByText('Vaste latéral')).toBeInTheDocument()
    expect(screen.getByText('Moyen fessier')).toBeInTheDocument()
    expect(screen.queryByText('Rectus fémoral')).not.toBeInTheDocument()

    // Réserves du bloc muscles (calibration) affichées sous schéma/équilibre.
    expect(
      await screen.findByText('Aucune calibration applicable : valeurs non exprimées en % MVC.'),
    ).toBeInTheDocument()

    // Sélection d'une zone sur le schéma → requête summary avec `zone` et
    // badge de zone dans la tendance ; re-cliquer retire la cible.
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Cuisse' }))
    expect(await screen.findByText('Zone ciblée : Cuisse')).toBeInTheDocument()
    await waitFor(() => {
      expect(summaryUrls.some((url) => url.searchParams.get('zone') === 'thigh')).toBe(true)
    })

    await user.click(screen.getByRole('button', { name: 'Cuisse' }))
    await waitFor(() => {
      expect(screen.queryByText('Zone ciblée : Cuisse')).not.toBeInTheDocument()
    })
    // Page complète (7 cartes à graphes + heatmap 365 cases + 2 bascules de
    // zone avec refetch) : la marge évite un timeout sous forte charge.
  }, 15000)

  it('sans données : états vides soignés et « Créer une séance » ouvre le dialogue', async () => {
    server.use(
      ...dashboardHandlers({ sessions: [], devices: [], clients: [] }),
      // Options chargées à l'ouverture du dialogue.
      http.get(`${O}/api/v1/exercises/`, () => HttpResponse.json(paginated([]))),
      http.get(`${O}/api/v1/workouts/`, () => HttpResponse.json(paginated([]))),
    )
    renderDashboard()

    // États vides avec action (tendance + dernières séances).
    expect(await screen.findByText('Aucune séance pour le moment')).toBeInTheDocument()
    expect(screen.getByText('Pas encore de tendance')).toBeInTheDocument()

    // Onboarding : profil fait, les trois autres étapes restent à faire (les
    // liens « Voir » n'apparaissent qu'à la fin du chargement des signaux).
    expect(screen.getByText('Pour commencer')).toBeInTheDocument()
    expect(await screen.findAllByRole('link', { name: 'Voir' })).toHaveLength(3)

    // L'action de l'état vide ouvre le dialogue de création.
    const user = userEvent.setup()
    await user.click(screen.getAllByRole('button', { name: 'Créer une séance' })[0])
    expect(await screen.findByRole('dialog')).toBeInTheDocument()
  })

  it('onboarding : chaque étape est cochée par l’état réel du serveur, masquée si tout est fait', async () => {
    // État partiel : seul le propre profil existe.
    server.use(...dashboardHandlers({ sessions: [], devices: [], clients: [] }))
    const first = renderDashboard()

    expect(await screen.findByText('Pour commencer')).toBeInTheDocument()
    // Trois étapes en attente → trois liens « Voir » ; l'étape faite n'en a pas.
    // (Les liens n'apparaissent qu'à la fin du chargement des signaux.)
    expect(await screen.findAllByRole('link', { name: 'Voir' })).toHaveLength(3)
    first.unmount()

    // État complet : profil + capteur + module PC + première séance terminée.
    server.use(
      ...dashboardHandlers({
        sessions: [sessionRow()],
        devices: [DEVICE],
        clients: [PC_CLIENT],
        summary: athleteSummary({
          sessions: { ...athleteSummary().sessions, completed_count: 1 },
        }),
      }),
    )
    renderDashboard()

    // La page est chargée…
    expect(await screen.findByRole('link', { name: /Bench Press/ })).toBeInTheDocument()
    // …et la checklist a disparu (tout est fait).
    expect(screen.queryByText('Pour commencer')).not.toBeInTheDocument()
  })

  it('compte neuf : états vides résolus (pas de squelettes infinis) et checklist complète', async () => {
    // Aucun profil visible : les requêtes de synthèse et de séances sont désactivées.
    server.use(...dashboardHandlers({ athletes: [], sessions: [], devices: [], clients: [] }))
    renderDashboard()

    expect(await screen.findByText('Bonjour, Camille')).toBeInTheDocument()

    // Onboarding : les quatre étapes sont en attente → quatre liens « Voir »
    // (la checklist n’est pas bloquée par les requêtes désactivées).
    expect(screen.getByText('Pour commencer')).toBeInTheDocument()
    expect(await screen.findAllByRole('link', { name: 'Voir' })).toHaveLength(4)

    // États vides à la place des squelettes.
    expect(await screen.findByText('Pas encore de tendance')).toBeInTheDocument()
    expect(screen.getByText('Aucune séance pour le moment')).toBeInTheDocument()

    // Cartes résolues dans leur état vide (0 / —), pas en chargement.
    expect(within(statCard('Séances · 7 derniers jours')).getByText('0')).toBeInTheDocument()
    const emptyLastSession = statCard('Dernière séance')
    expect(within(emptyLastSession).getByText('Aucune séance')).toBeInTheDocument()
    // Aucun graphique interactif sans séance.
    expect(within(emptyLastSession).queryByRole('button')).toBeNull()

    // Plus aucun squelette sur la page.
    await waitFor(() => expect(document.querySelectorAll('[data-skeleton]')).toHaveLength(0))
  })

  it('bascule d’athlète actif : synthèse et séances suivent le profil consulté', async () => {
    const sessionsRequested: string[] = []
    const summariesRequested: string[] = []
    server.use(
      ...dashboardHandlers({
        athletes: [
          athleteProfile(),
          athleteProfile({ id: SHARED_ATHLETE_ID, email: null, display_name: 'Athlète partagé' }),
        ],
        onSessionsRequest: (url) => {
          sessionsRequested.push(url.searchParams.get('athlete') ?? '')
        },
        onSummaryRequest: (url) => {
          const match = url.pathname.match(/^\/api\/v1\/athletes\/([^/]+)\/summary\/$/)
          if (match?.[1]) summariesRequested.push(match[1])
        },
      }),
    )
    renderDashboard()

    // Aucun athlète actif → le propre profil est consulté (email renseigné).
    expect(await screen.findByText('Bonjour, Camille')).toBeInTheDocument()
    await waitFor(() => expect(sessionsRequested.at(-1)).toBe(OWN_ATHLETE_ID))
    await waitFor(() => expect(summariesRequested.at(-1)).toBe(OWN_ATHLETE_ID))

    // Bascule sur un athlète partagé : les clés changent, de nouvelles requêtes partent.
    act(() => useActiveAthleteStore.setState({ activeAthleteId: SHARED_ATHLETE_ID }))
    await waitFor(() => expect(sessionsRequested.at(-1)).toBe(SHARED_ATHLETE_ID))
    await waitFor(() => expect(summariesRequested.at(-1)).toBe(SHARED_ATHLETE_ID))
  })

  it('isolement d’erreur : la panne de synthèse n’emporte pas liste, actions rapides ni onboarding', async () => {
    server.use(
      ...dashboardHandlers({
        sessions: [sessionRow()],
        summary: athleteSummary({
          sessions: { ...athleteSummary().sessions, count_7d: 1, count_30d: 1 },
          trend: {
            period_days: 30,
            metric: 'rms',
            zone: null,
            points: [{ session_id: SESSION_A_ID, date: daysAgo(2), value: 50 }],
            caveats: [],
          },
        }),
        summaryFailFirst: true,
      }),
    )
    renderDashboard()

    // Les sept cartes, la tendance, l'activité quotidienne et la heatmap montrent
    // leur état erreur (même requête de synthèse)…
    expect(await screen.findAllByText('Données indisponibles')).toHaveLength(7)
    expect(screen.getAllByText('Une erreur est survenue')).toHaveLength(3)

    // …mais le reste de la page reste utilisable : la liste compacte est une
    // requête indépendante et se charge, comme l'onboarding et les actions.
    expect(screen.getByText('Actions rapides')).toBeInTheDocument()
    expect(screen.getByText('Pour commencer')).toBeInTheDocument()
    expect(await screen.findByRole('link', { name: /Bench Press/ })).toBeInTheDocument()

    // « Réessayer » sur une carte suffit : la requête de synthèse partagée est relancée.
    const user = userEvent.setup()
    await user.click(screen.getAllByRole('button', { name: 'Réessayer' })[0])

    await waitFor(() => expect(screen.queryAllByText('Données indisponibles')).toHaveLength(0))
    expect(within(statCard('Séances · 7 derniers jours')).getByText('1')).toBeInTheDocument()
    expect(screen.queryAllByRole('alert')).toHaveLength(0)
  })

  it('carte « Poids » : profil propio → poids courant, dernière pesée et courbe', async () => {
    server.use(...dashboardHandlers())
    renderDashboard()

    // Le libellé n'apparaît qu'une fois la requête de progression résolue.
    await screen.findByText('Poids')
    const card = statCard('Poids')
    // Valeurs servies par le backend (formatage français : virgule décimale).
    expect(within(card).getByText('72,5')).toBeInTheDocument()
    expect(within(card).getByText('kg')).toBeInTheDocument()
    expect(within(card).getByText(/Dernière pesée :/)).toBeInTheDocument()
    // Courbe : bouton focalisable (chip au survol) + aire SVG.
    expect(within(card).queryByRole('button')).not.toBeNull()
    expect(card.querySelector('svg')).not.toBeNull()
  })

  it('carte « Poids » : masquée sur un profil partagé (API propriétaire)', async () => {
    const progressRequested: string[] = []
    server.use(
      ...dashboardHandlers({
        athletes: [
          athleteProfile(),
          athleteProfile({ id: SHARED_ATHLETE_ID, email: null, display_name: 'Athlète partagé' }),
        ],
        onProgressRequest: (url) => {
          const match = url.pathname.match(
            /^\/api\/v1\/athletes\/([^/]+)\/body-weight\/progress\/$/,
          )
          if (match?.[1]) progressRequested.push(match[1])
        },
      }),
    )
    renderDashboard()

    // Profil propio : carte rendue, progression interrogée pour ce profil.
    await screen.findByText('Poids')
    await waitFor(() => expect(progressRequested).toContain(OWN_ATHLETE_ID))

    // Bascule sur un athlète partagé : la carte disparaît et aucune requête
    // n'est émise vers le profil d'un autre (le backend répondrait 404).
    act(() => useActiveAthleteStore.setState({ activeAthleteId: SHARED_ATHLETE_ID }))
    await waitFor(() => expect(screen.queryByText('Poids')).not.toBeInTheDocument())
    expect(progressRequested).not.toContain(SHARED_ATHLETE_ID)
  })

  it('carte « Poids » : la panne de progression est isolée, « Réessayer » la récupère', async () => {
    server.use(...dashboardHandlers({ progressFailFirst: true }))
    const user = userEvent.setup()
    renderDashboard()

    // La carte poids tombe en erreur (requête propre) ; le reste de la rangée
    // (synthèse saine) reste intact.
    expect(await screen.findByText('Données indisponibles')).toBeInTheDocument()
    expect(screen.getByText('Séances · 7 derniers jours')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Réessayer' }))
    await waitFor(() => expect(screen.queryByText('Données indisponibles')).not.toBeInTheDocument())
    expect(screen.getByText('72,5')).toBeInTheDocument()
  })

  it('carte « Poids » : état vide sans pesée (valeur « — », message dédié)', async () => {
    server.use(
      ...dashboardHandlers({
        progressData: {
          current_weight_kg: null,
          entry_count: 0,
          first_logged_on: null,
          last_logged_on: null,
          points: [],
        },
      }),
    )
    renderDashboard()

    await screen.findByText('Poids')
    const card = statCard('Poids')
    expect(within(card).getByText('—')).toBeInTheDocument()
    expect(within(card).getByText('Aucune pesée enregistrée')).toBeInTheDocument()
    // Pas de graphique interactif sans pesée.
    expect(within(card).queryByRole('button')).toBeNull()
  })
})
