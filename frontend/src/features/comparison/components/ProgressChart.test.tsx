/**
 * F14 — Tests de la courbe de progression (feature 12).
 *
 * Règles d'affichage vérifiées :
 * - le backend MARQUE les séances `artifact` ; l'exclusion de la courbe est une
 *   règle frontend (`progressChartPoints`) — la fixture porte 6 points, dont un
 *   artefact : seuls 5 marqueurs sont dessinés ;
 * - les points sont regroupés par niveau de comparabilité : une série par niveau,
 *   couleur ET marque distinctes (légende des niveaux présents) ;
 * - infobulle au survol : date, valeur + unité, exercice, placement, calibration.
 *
 * Recharts sous jsdom : même pattern que F13 (DailyActivityCard) — un
 * ResizeObserver qui notifie 800×224 pour que `ResponsiveContainer` dessine le
 * SVG (le stub du setup est inerte). Les tokens CSS ne sont pas résolus : on
 * n'assert jamais sur des couleurs.
 */

import { http, HttpResponse } from 'msw'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { useSessionStore, type SessionUser } from '@/features/authentication/sessionStore'
import { TEST_API_ORIGIN } from '@/test/api-origin'
import { renderWithProviders } from '@/test/render'
import { server } from '@/test/server'
import { useActiveAthleteStore } from '@/stores/activeAthleteStore'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

// Import dynamique APRÈS le stub : le client d’API résout l’origine au chargement du module.
const { ProgressChart } = await import('./ProgressChart')
const { progressFixture } = await import('../fixtures')

const O = TEST_API_ORIGIN
const ATHLETE_ID = 'f1400000-aaaa-4aaa-8aaa-aaaaaaaaaaf1'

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

function paginated(results: object[]) {
  return { count: results.length, next: null, previous: null, results }
}

/** Bibliothèque d'exercices (filtre « exercice ») : un seul élément suffit. */
const EXERCISE = {
  id: 'f1400000-bbbb-4bbb-8bbbb-bbbbbbbbe1',
  name: 'Cycling Endurance',
}

function progressHandlers(fixture?: object) {
  return [
    http.get(`${O}/api/v1/athletes/:athletePk/progress/`, () =>
      HttpResponse.json(fixture ?? (progressFixture() as object)),
    ),
    http.get(`${O}/api/v1/exercises/`, () => HttpResponse.json(paginated([EXERCISE]))),
  ]
}

function renderChart(athleteId: string | null = ATHLETE_ID) {
  return renderWithProviders(
    [
      {
        path: '*',
        element: (
          <ProgressChart
            athleteId={athleteId}
            filters={{ metricId: 'rms', exerciseId: null, from: null, to: null }}
            onFilterChange={() => undefined}
          />
        ),
      },
    ],
    { initialEntries: ['/app/comparisons?tab=progress'] },
  )
}

describe('ProgressChart (F14)', () => {
  let previousObserver: typeof ResizeObserver
  let previousMatchMedia: typeof window.matchMedia

  beforeAll(() => {
    // Le stub du setup est inerte (dimensions 0×0) : on le remplace par un
    // observateur qui notifie une taille réelle dès `observe`.
    previousObserver = globalThis.ResizeObserver
    class FiringResizeObserver {
      constructor(private callback: ResizeObserverCallback) {}
      observe(element: Element): void {
        this.callback(
          [
            {
              target: element,
              contentRect: { width: 800, height: 224 } as DOMRectReadOnly,
            },
          ] as unknown as ResizeObserverEntry[],
          this,
        )
      }
      unobserve(): void {}
      disconnect(): void {}
    }
    globalThis.ResizeObserver = FiringResizeObserver

    // Émule `prefers-reduced-motion: reduce` : l'animation de la courbe est
    // désactivée (chemin réel, exigence d'accessibilité) et le rendu Recharts
    // devient statique sous jsdom (pas d'attente de requestAnimationFrame).
    previousMatchMedia = window.matchMedia
    window.matchMedia = (query: string) => {
      if (query === '(prefers-reduced-motion: reduce)') {
        return {
          matches: true,
          media: query,
          onchange: null,
          addListener: () => {},
          removeListener: () => {},
          addEventListener: () => {},
          removeEventListener: () => {},
          dispatchEvent: () => false,
        } as MediaQueryList
      }
      return previousMatchMedia(query)
    }
  })

  afterAll(() => {
    // Restauration en fin de fichier seulement (pas après chaque test) : les
    // tests suivants ont aussi besoin d'une taille réelle pour Recharts.
    // L'environnement Vitest est isolé par fichier, pas d'effet sur les autres suites.
    globalThis.ResizeObserver = previousObserver
    window.matchMedia = previousMatchMedia
  })

  beforeEach(() => {
    useSessionStore.setState({ accessToken: 'test-access-token', user: USER })
    useActiveAthleteStore.setState({ activeAthleteId: null })
  })

  it('niveaux mélangés : une série par niveau, la séance artefact est exclue de la courbe', async () => {
    server.use(...progressHandlers())
    const { container } = renderChart()

    expect(await screen.findByRole('heading', { name: 'Progression' })).toBeInTheDocument()
    // Date de référence (baseline) lue du backend, sous le titre.
    expect(screen.getByText(/Référence :/)).toBeInTheDocument()

    // Légende : les cinq niveaux présents dans la fixture (couleur + forme).
    for (const label of ['Identique', 'Équivalente', 'Approximative', 'Différente', 'Inconnue']) {
      expect(screen.getByText(label)).toBeInTheDocument()
    }

    // Réserves du backend : niveaux mélangés + séances artefact présentes.
    expect(screen.getByText(/Niveaux de comparabilité mélangés/)).toBeInTheDocument()
    expect(screen.getByText(/« artefact »/)).toBeInTheDocument()

    // 6 points dans la fixture, dont 1 marqué `artifact` → exactement 5 marqueurs
    // dessinés (un par point non-artefact ; chaque ligne ne porte qu'un niveau).
    const dots = container.querySelectorAll(
      '.recharts-line-dots circle, .recharts-line-dots rect, .recharts-line-dots path',
    )
    expect(dots).toHaveLength(5)
  })

  it('infobulle au survol : date, valeur + unité, exercice, placement, calibration', async () => {
    server.use(...progressHandlers())
    const { container } = renderChart()
    await screen.findByRole('heading', { name: 'Progression' })
    // L'infobulle n'existe qu'une fois les données ET le SVG rendus : on attend
    // un marqueur (sous charge, l'arrivée des données peut dépasser 1 s).
    await waitFor(
      () => {
        expect(
          container.querySelector(
            '.recharts-line-dots circle, .recharts-line-dots rect, .recharts-line-dots path',
          ),
        ).not.toBeNull()
      },
      { timeout: 3000 },
    )

    // Survol du 3e point (x ≈ 416 sur 800 : « Approximative », 29 sept. 2026) :
    // Recharts 3 traite le survol via requestAnimationFrame — `findByText` laisse
    // le temps au raf.
    const svg = container.querySelector('svg.recharts-surface') as SVGElement
    fireEvent.mouseMove(svg, { clientX: 416, clientY: 112 })

    const tip = await screen.findByText('Pas de calibration applicable')
    const box = tip.closest('.rounded-lg') as HTMLElement
    // Contexte complet du point : date, valeur + unité, exercice, placement.
    expect(within(box).getByText(/Cycling Endurance/)).toBeInTheDocument()
    expect(within(box).getByText(/Placement démo/)).toBeInTheDocument()
    expect(within(box).getByText(/538,7 µV/)).toBeInTheDocument()
    expect(within(box).getByText(/29 sept\. 2026/)).toBeInTheDocument()
  })

  it('aucun point : état vide honnête, pas de courbe', async () => {
    server.use(
      http.get(`${O}/api/v1/athletes/:athletePk/progress/`, () =>
        HttpResponse.json({
          metric: 'rms',
          exercise: null,
          period: { start: '2026-09-01', end: '2026-11-23' },
          baseline: null,
          points: [],
          caveats: [],
        }),
      ),
      http.get(`${O}/api/v1/exercises/`, () => HttpResponse.json(paginated([]))),
    )
    const { container } = renderChart()

    expect(await screen.findByText('Pas assez de données')).toBeInTheDocument()
    expect(screen.queryByText(/Référence :/)).toBeNull()
    expect(container.querySelector('svg.recharts-surface')).toBeNull()
  })

  it('échec de requête : état d’erreur + « Réessayer »', async () => {
    server.use(
      http.get(`${O}/api/v1/athletes/:athletePk/progress/`, () =>
        HttpResponse.json({ detail: 'Erreur interne.' }, { status: 500 }),
      ),
      http.get(`${O}/api/v1/exercises/`, () => HttpResponse.json(paginated([]))),
    )
    renderChart()

    expect(await screen.findByRole('button', { name: 'Réessayer' })).toBeInTheDocument()
  })

  it('compte neuf (athleteId null) : aucune requête de progression, pas de squelette infini', async () => {
    // La requête de progression échouerait si elle était émise ; le filtre
    // « exercice » reste actif (requête toujours enabled).
    server.use(
      http.get(`${O}/api/v1/athletes/:athletePk/progress/`, () =>
        HttpResponse.json({ detail: 'Erreur interne.' }, { status: 500 }),
      ),
      http.get(`${O}/api/v1/exercises/`, () => HttpResponse.json(paginated([]))),
    )
    renderChart(null)

    expect(await screen.findByText('Pas assez de données')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Réessayer' })).toBeNull()
    expect(document.querySelector('[data-skeleton]')).toBeNull()
  })
})
