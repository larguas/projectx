import { delay, http, HttpResponse } from 'msw'
import { screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { TEST_API_ORIGIN } from '@/test/api-origin'
import { renderWithProviders } from '@/test/render'
import { server } from '@/test/server'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

// Imports dynamiques APRÈS le stub : le client d'API résout l'origine au chargement du module.
const { SessionTimeSection } = await import('./SessionTimeSection')
const { makeSegment, makeTimeSummary } = await import('./fixtures')

const O = TEST_API_ORIGIN
const SESSION_ID = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'
const SUMMARY_URL = `${O}/api/v1/sessions/${SESSION_ID}/workout-summary/`

function renderSection(variant: 'summary' | 'full' = 'summary') {
  return renderWithProviders([
    {
      path: '*',
      element: <SessionTimeSection sessionId={SESSION_ID} variant={variant} />,
    },
  ])
}

describe('SessionTimeSection — états', () => {
  it('affiche des squelettes pendant le chargement', () => {
    server.use(
      http.get(SUMMARY_URL, async () => {
        await delay('infinite')
        return HttpResponse.json(makeTimeSummary())
      }),
    )
    renderSection()
    expect(screen.getByTestId('session-time-section')).toHaveAttribute('aria-busy')
  })

  it('état erreur avec « Réessayer » (jamais d’échec silencieux)', async () => {
    server.use(
      http.get(SUMMARY_URL, () =>
        HttpResponse.json(
          { error: { code: 'not_found', message: 'Séance introuvable.' } },
          { status: 404 },
        ),
      ),
    )
    renderSection()
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Réessayer' })).toBeInTheDocument()
  })

  it('aucune série validée : message honnête, pas de graphes vides', async () => {
    server.use(
      http.get(SUMMARY_URL, () => HttpResponse.json(makeTimeSummary({ rows: [], segments: [] }))),
    )
    renderSection()
    expect(await screen.findByText(/Aucune série validée/)).toBeInTheDocument()
    expect(screen.queryByTestId('session-time-chart-work-rest')).not.toBeInTheDocument()
  })

  it('segments sans aucune mesure : « non mesuré », jamais zéro inventé', async () => {
    const segments = [
      makeSegment({
        work_seconds: null,
        rest_taken_seconds: null,
        rest_gap_seconds: null,
        rest_on_target: null,
        reps_actual: null,
        reps_target: null,
      }),
    ]
    server.use(http.get(SUMMARY_URL, () => HttpResponse.json(makeTimeSummary({ segments }))))
    renderSection()
    expect(await screen.findByText(/Aucun temps mesuré/)).toBeInTheDocument()
    expect(screen.queryByTestId('session-time-chart-work-rest')).not.toBeInTheDocument()
  })
})

describe('SessionTimeSection — données', () => {
  it('variante summary : KPIs + travail/repos + réel vs cible', async () => {
    server.use(http.get(SUMMARY_URL, () => HttpResponse.json(makeTimeSummary())))
    renderSection('summary')

    expect(await screen.findByText('Analyse du temps')).toBeInTheDocument()
    // KPIs : totaux backend formatés (135 s → 2 min ; 150 s → 3 min ; ratio
    // travail/repos 0,9 lu « 1 : 1,1 » ; repos tenus 1/2 à ±15 s).
    expect(screen.getByText('Temps de travail')).toBeInTheDocument()
    expect(screen.getByText('2 min')).toBeInTheDocument()
    expect(screen.getByText('3 min')).toBeInTheDocument()
    expect(screen.getByText('1 : 1,1')).toBeInTheDocument()
    expect(screen.getByText('1/2')).toBeInTheDocument()
    expect(screen.getByText('à ±15 s de la cible')).toBeInTheDocument()

    expect(screen.getByTestId('session-time-chart-work-rest')).toBeInTheDocument()
    expect(screen.getByTestId('session-time-chart-reps')).toBeInTheDocument()
    // Variant « summary » : ni prescrit/pris ni rythme (variante full).
    expect(screen.queryByTestId('session-time-chart-adherence')).not.toBeInTheDocument()
    expect(screen.queryByTestId('session-time-chart-pace')).not.toBeInTheDocument()
  })

  it('variante full : ajoute repos prescrit vs pris et rythme', async () => {
    server.use(http.get(SUMMARY_URL, () => HttpResponse.json(makeTimeSummary())))
    renderSection('full')

    expect(await screen.findByText('Analyse du temps')).toBeInTheDocument()
    expect(screen.getByTestId('session-time-chart-work-rest')).toBeInTheDocument()
    expect(screen.getByTestId('session-time-chart-adherence')).toBeInTheDocument()
    expect(screen.getByTestId('session-time-chart-reps')).toBeInTheDocument()
    expect(screen.getByTestId('session-time-chart-pace')).toBeInTheDocument()
  })

  it('mode isométrique : graphe secondes tenues, pas de reps', async () => {
    const segments = [
      makeSegment({
        reps_actual: null,
        reps_target: null,
        seconds_actual: 40,
        seconds_target: 30,
      }),
    ]
    server.use(http.get(SUMMARY_URL, () => HttpResponse.json(makeTimeSummary({ segments }))))
    renderSection('full')

    expect(await screen.findByText('Analyse du temps')).toBeInTheDocument()
    expect(screen.getByTestId('session-time-chart-seconds')).toBeInTheDocument()
    expect(screen.queryByTestId('session-time-chart-reps')).not.toBeInTheDocument()
  })

  it('circuits : les tours (kind « round ») sont affichés tels quels', async () => {
    const segments = [
      makeSegment({ kind: 'round', number: 1, reps_actual: null, reps_target: null }),
      makeSegment({ kind: 'round', number: 2, reps_actual: null, reps_target: null }),
    ]
    server.use(http.get(SUMMARY_URL, () => HttpResponse.json(makeTimeSummary({ segments }))))
    renderSection('summary')

    expect(await screen.findByText('Analyse du temps')).toBeInTheDocument()
    expect(screen.getByTestId('session-time-chart-work-rest')).toBeInTheDocument()
    // Sans reps ni secondes dans les données : pas de graphe cible.
    expect(screen.queryByTestId('session-time-chart-reps')).not.toBeInTheDocument()
  })
})
