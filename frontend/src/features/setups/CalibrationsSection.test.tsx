import { http, HttpResponse } from 'msw'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { Toaster } from '@/components/ui/sonner'
import { TEST_API_ORIGIN } from '@/test/api-origin'
import { renderWithProviders } from '@/test/render'
import { server } from '@/test/server'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

// Import dynamique APRÈS le stub : le client d’API résout l’origine au chargement du module.
const { CalibrationsSection } = await import('./CalibrationsSection')

import { ATHLETE_ID, makeCalibration, makeSetup, paginated } from './testFixtures'

const O = TEST_API_ORIGIN
const SETUP = makeSetup()
const LIST_URL = `${O}/api/v1/athletes/${ATHLETE_ID}/calibrations/`

function renderSection(hasWrite = true) {
  return renderWithProviders([
    {
      path: '*',
      element: (
        <>
          <CalibrationsSection athleteId={ATHLETE_ID} hasWrite={hasWrite} setups={[SETUP]} />
          <Toaster />
        </>
      ),
    },
  ])
}

function mockList(calibrations: object[]) {
  server.use(http.get(LIST_URL, () => HttpResponse.json(paginated(calibrations))))
}

describe('CalibrationsSection (F09)', () => {
  it('affiche une calibration applicable : canal, placement, type et validité', async () => {
    mockList([makeCalibration()])
    renderSection()

    expect(await screen.findByText('Biceps brachial')).toBeInTheDocument()
    expect(screen.getByText('Gauche')).toBeInTheDocument()
    expect(screen.getByText('Canal 1')).toBeInTheDocument()
    expect(screen.getByText('Placement démo — Version 1')).toBeInTheDocument()
    expect(screen.getByText('MVC')).toBeInTheDocument()
    // Libellés suivis du deux-points (dt) : correspondance partielle.
    expect(screen.getByText(/Valide depuis/)).toBeInTheDocument()
    expect(screen.getByText(/Valide jusqu’à/)).toBeInTheDocument()
    expect(screen.getByText('Applicable')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Invalider' })).toBeInTheDocument()
  })

  it('aucune calibration : état vide explicatif, pas d’action d’invalidation', async () => {
    mockList([])
    renderSection()

    expect(await screen.findByText('Aucune calibration')).toBeInTheDocument()
    expect(
      screen.getByText(/Les calibrations réalisées par le module PC apparaîtront ici/),
    ).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Invalider' })).not.toBeInTheDocument()
  })

  it('erreur de chargement : message + « Réessayer » relance la requête', async () => {
    server.use(
      http.get(LIST_URL, () =>
        HttpResponse.json({ error: { code: 'server_error', message: 'Erreur' } }, { status: 500 }),
      ),
    )
    const user = userEvent.setup()
    renderSection()

    expect(await screen.findByRole('alert')).toBeInTheDocument()
    mockList([makeCalibration()])
    await user.click(screen.getByRole('button', { name: 'Réessayer' }))

    expect(await screen.findByText('Biceps brachial')).toBeInTheDocument()
  })

  it('filtres : placement, type et état sont transmis au backend (query string)', async () => {
    const seen: Array<Record<string, string | null>> = []
    server.use(
      http.get(LIST_URL, ({ request }) => {
        const url = new URL(request.url)
        seen.push({
          setup: url.searchParams.get('setup'),
          type: url.searchParams.get('type'),
          applicable: url.searchParams.get('applicable'),
        })
        return HttpResponse.json(paginated([]))
      }),
    )
    const user = userEvent.setup()
    renderSection()

    await screen.findByText('Aucune calibration')

    await user.click(screen.getByLabelText('Type'))
    await user.click(await screen.findByRole('option', { name: 'MVC' }))
    await waitFor(() => expect(seen.at(-1)?.type).toBe('mvc'))

    await user.click(screen.getByLabelText('Placement'))
    await user.click(await screen.findByRole('option', { name: 'Placement démo — Version 1' }))
    await waitFor(() => expect(seen.at(-1)?.setup).toBe(SETUP.id))

    await user.click(screen.getByLabelText('État'))
    await user.click(await screen.findByRole('option', { name: 'Non applicable' }))
    await waitFor(() => expect(seen.at(-1)?.applicable).toBe('false'))
  })

  it('calibration invalidée : badge « Invalidée » + motif, pas de bouton d’invalidation', async () => {
    mockList([
      makeCalibration({
        applicable: false,
        invalidated_at: '2026-11-13T09:00:00Z',
        invalidation_reason: 'Électrodes déplacées',
      }),
    ])
    renderSection()

    expect(await screen.findByText('Invalidée')).toBeInTheDocument()
    expect(screen.getByText('Motif : Électrodes déplacées')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Invalider' })).not.toBeInTheDocument()
  })

  it('calibration expirée sans invalidation : badge « Expirée »', async () => {
    mockList([makeCalibration({ applicable: false, valid_until: '2026-11-01T00:00:00Z' })])
    renderSection()

    expect(await screen.findByText('Expirée')).toBeInTheDocument()
  })

  it('lecture seule (coach sans setups:write) : pas de bouton d’invalidation', async () => {
    mockList([makeCalibration()])
    renderSection(false)

    expect(await screen.findByText('Biceps brachial')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Invalider' })).not.toBeInTheDocument()
  })

  it('invalidation : motif obligatoire, POST avec le motif, toast et fermeture', async () => {
    const calibration = makeCalibration()
    mockList([calibration])
    let postedReason: string | undefined
    server.use(
      http.post(`${O}/api/v1/calibrations/${calibration.id}/invalidate/`, async ({ request }) => {
        const body = (await request.json()) as { reason?: string }
        postedReason = body.reason
        return HttpResponse.json(
          makeCalibration({
            applicable: false,
            invalidated_at: '2026-11-17T10:00:00Z',
            invalidation_reason: body.reason ?? '',
          }),
        )
      }),
    )
    const user = userEvent.setup()
    renderSection()

    await screen.findByText('Biceps brachial')
    await user.click(screen.getByRole('button', { name: 'Invalider' }))

    const dialog = await screen.findByRole('dialog')
    expect(dialog).toHaveTextContent('Invalider la calibration')

    // Bouton d’envoi désactivé tant que le motif est vide.
    const submit = within(dialog).getByRole('button', { name: 'Invalider' })
    expect(submit).toBeDisabled()

    await user.type(screen.getByLabelText('Motif de l’invalidation'), 'Électrodes déplacées')
    await user.click(within(dialog).getByRole('button', { name: 'Invalider' }))

    expect(postedReason).toBe('Électrodes déplacées')
    expect(await screen.findByText('Calibration invalidée.')).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('invalidation refusée (403) : message dédié dans le dialogue', async () => {
    const calibration = makeCalibration()
    mockList([calibration])
    server.use(
      http.post(`${O}/api/v1/calibrations/${calibration.id}/invalidate/`, () =>
        HttpResponse.json(
          { error: { code: 'forbidden', message: 'Accès refusé' } },
          { status: 403 },
        ),
      ),
    )
    const user = userEvent.setup()
    renderSection()

    await screen.findByText('Biceps brachial')
    await user.click(screen.getByRole('button', { name: 'Invalider' }))
    await user.type(await screen.findByLabelText('Motif de l’invalidation'), 'Électrodes déplacées')
    const dialog = screen.getByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: 'Invalider' }))

    expect(
      await screen.findByText(
        'Vous n’avez pas les droits d’écriture sur ce sportif pour invalider une calibration.',
      ),
    ).toBeInTheDocument()
  })

  it('invalidation déjà faite (409) : message d’erreur générique, dialogue ouvert', async () => {
    const calibration = makeCalibration()
    mockList([calibration])
    server.use(
      http.post(`${O}/api/v1/calibrations/${calibration.id}/invalidate/`, () =>
        HttpResponse.json(
          { error: { code: 'already_invalidated', message: 'Déjà invalidée' } },
          { status: 409 },
        ),
      ),
    )
    const user = userEvent.setup()
    renderSection()

    await screen.findByText('Biceps brachial')
    await user.click(screen.getByRole('button', { name: 'Invalider' }))
    await user.type(await screen.findByLabelText('Motif de l’invalidation'), 'Électrodes déplacées')
    const dialog = screen.getByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: 'Invalider' }))

    expect(
      await screen.findByText('Une erreur est survenue côté serveur. Réessayez dans un instant.'),
    ).toBeInTheDocument()
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })
})
