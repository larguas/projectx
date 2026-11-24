import { http, HttpResponse } from 'msw'
import { screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import type { DeviceAuthorization } from '@/features/account-settings/accountApi'
import {
  athleteProfile,
  athleteSummary,
  OWN_ATHLETE_ID,
  paginated,
  sessionRow,
} from '@/features/dashboard/fixtures'
import { TEST_API_ORIGIN } from '@/test/api-origin'
import { renderWithProviders } from '@/test/render'
import { server } from '@/test/server'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

const { PcModuleGuidePanel } = await import('./PcModuleGuidePanel')

const O = TEST_API_ORIGIN

/** Module PC connecté et approuvé, avec un dernier polling renseigné. */
const PC_CLIENT: DeviceAuthorization = {
  id: '12121212-1212-4212-8212-121212121212',
  client_type: 'pc_agent',
  client_name: 'Salle A',
  client_version: '0.1.0',
  status: 'approved',
  created_at: '2026-11-01T09:00:00Z',
  expires_at: '2027-11-01T09:00:00Z',
  last_polled_at: '2026-11-23T18:45:00Z',
}

/** Dernière séance reçue : exercice « Squat », terminée. */
const LAST_SESSION = sessionRow({
  exercise: {
    id: 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d',
    name: 'Squat',
    movement_type: 'compound',
  },
})

function renderPanel() {
  return renderWithProviders([{ path: '/app/coach/module', element: <PcModuleGuidePanel /> }], {
    initialEntries: ['/app/coach/module'],
  })
}

describe('Espace coach — module PC (F16)', () => {
  it('affiche le guide, le téléchargement inactif et l’état des applications', async () => {
    // Le propre profil (e-mail renseigné) permet de résoudre l'athlète consulté.
    server.use(
      http.get(`${O}/api/v1/auth/clients/`, () => HttpResponse.json(paginated([PC_CLIENT]))),
      http.get(`${O}/api/v1/athletes/`, () => HttpResponse.json(paginated([athleteProfile()]))),
      http.get(`${O}/api/v1/athletes/${OWN_ATHLETE_ID}/summary/`, () =>
        HttpResponse.json(
          athleteSummary({
            sessions: { ...athleteSummary().sessions, last_session: LAST_SESSION },
          }),
        ),
      ),
    )
    renderPanel()

    // Les six étapes du pas à pas (première et dernière vérifiées).
    expect(
      await screen.findByText(
        'Installez le module PC sur l’ordinateur de la salle (lien ci-dessous).',
      ),
    ).toBeInTheDocument()
    expect(
      screen.getByText('Revenez sur ce guide ou le tableau de bord pour consulter les résultats.'),
    ).toBeInTheDocument()

    // Le paquet P14 n'existe pas encore : bouton inactif.
    expect(screen.getByRole('button', { name: 'Télécharger le module PC' })).toBeDisabled()

    // Application connectée : nom, type, version et dernier contact.
    expect(await screen.findByText('Salle A')).toBeInTheDocument()
    expect(screen.getByText('Module PC')).toBeInTheDocument()
    expect(screen.getByText(/v0\.1\.0/)).toBeInTheDocument()
    expect(screen.getByText(/Dernier contact/)).toBeInTheDocument()

    // Dernière séance reçue : exercice et statut (la synthèse se charge après
    // la liste des clients — on attend son rendu).
    expect(await screen.findByText('Squat')).toBeInTheDocument()
    expect(await screen.findByText('Terminée')).toBeInTheDocument()
  })

  it('affiche « Aucune application connectée » quand la liste est vide', async () => {
    server.use(
      http.get(`${O}/api/v1/auth/clients/`, () => HttpResponse.json(paginated([]))),
      http.get(`${O}/api/v1/athletes/`, () => HttpResponse.json(paginated([athleteProfile()]))),
      http.get(`${O}/api/v1/athletes/${OWN_ATHLETE_ID}/summary/`, () =>
        HttpResponse.json(athleteSummary()),
      ),
    )
    renderPanel()

    expect(
      await screen.findByText('Aucune application connectée pour le moment.'),
    ).toBeInTheDocument()
    // Sans séance, la carte de dernière séance affiche son état vide (la synthèse
    // se charge après la liste des clients — on attend son rendu).
    expect(await screen.findByText('Aucune séance terminée pour l’instant.')).toBeInTheDocument()
  })

  it('affiche un « Réessayer » si la liste des applications échoue', async () => {
    server.use(
      http.get(`${O}/api/v1/auth/clients/`, () =>
        HttpResponse.json({ error: 'server_error' }, { status: 500 }),
      ),
      http.get(`${O}/api/v1/athletes/`, () => HttpResponse.json(paginated([athleteProfile()]))),
      // La synthèse reste servie : seule la liste des applications échoue ici.
      http.get(`${O}/api/v1/athletes/${OWN_ATHLETE_ID}/summary/`, () =>
        HttpResponse.json(athleteSummary()),
      ),
    )
    renderPanel()

    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Réessayer' })).toBeInTheDocument()
  })
})
