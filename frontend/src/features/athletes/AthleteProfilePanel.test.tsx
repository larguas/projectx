import { http, HttpResponse } from 'msw'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { TEST_API_ORIGIN } from '@/test/api-origin'
import { renderWithProviders } from '@/test/render'
import { server } from '@/test/server'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

const { AthleteProfilePanel } = await import('./AthleteProfilePanel')

const O = TEST_API_ORIGIN

/** Profil « soi » : `email` renseigné (marqueur de propriété côté backend). */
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

/** Athlète partagé : pas de `email`, donc jamais repéré comme « soi ». */
const SHARED = {
  id: '22222222-2222-4222-8222-222222222222',
  email: null,
  date_of_birth: '1992-05-05',
  sex: 'male',
  height_cm: 175,
  weight_kg: 74,
  dominant_side: 'left',
  sport: 'Football',
  notes: null,
  created_at: '2026-01-02T00:00:00Z',
  updated_at: '2026-01-02T00:00:00Z',
}

function listResponse(athletes: object[]) {
  return HttpResponse.json({
    count: athletes.length,
    next: null,
    previous: null,
    results: athletes,
  })
}

function renderPanel() {
  return renderWithProviders([{ path: '/app/account/sport', element: <AthleteProfilePanel /> }], {
    initialEntries: ['/app/account/sport'],
  })
}

describe('profil sportif (F07)', () => {
  it('crée le profil à la demande puis bascule en mode édition', async () => {
    let created: object | null = null
    let postedBody: unknown
    server.use(
      http.get(`${O}/api/v1/athletes/`, () => listResponse(created ? [OWN] : [SHARED])),
      http.post(`${O}/api/v1/athletes/`, async ({ request }) => {
        postedBody = await request.json()
        created = OWN
        return HttpResponse.json(OWN, { status: 201 })
      }),
    )
    const user = userEvent.setup()
    renderPanel()

    // Mode création : pas de propre profil dans la liste.
    expect(await screen.findByText('Activez votre profil sportif')).toBeTruthy()

    // `fireEvent.change` : jsdom ne supporte pas bien la frappe caractère par
    // caractère sur `<input type="date">`.
    fireEvent.change(screen.getByLabelText('Date de naissance'), {
      target: { value: '1990-01-01' },
    })
    await user.type(screen.getByLabelText('Taille (cm)'), '180')
    await user.type(screen.getByLabelText('Poids (kg)'), '75')
    await user.type(screen.getByLabelText('Sport principal'), 'Rugby')
    await user.click(screen.getByRole('button', { name: 'Activer mon profil sportif' }))

    // Champs vides → `null` ou chaîne vide ; numériques convertis.
    expect(postedBody).toEqual({
      date_of_birth: '1990-01-01',
      sex: '',
      height_cm: 180,
      weight_kg: 75,
      dominant_side: '',
      sport: 'Rugby',
      notes: '',
    })

    // Invalidation de la liste : le profil créé est repéré → remonté en édition.
    expect(await screen.findByText('Mon profil sportif')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Enregistrer' })).toBeTruthy()
  })

  it('pré-remplit le formulaire et envoie la mise à jour (PATCH)', async () => {
    let patchedBody: unknown
    server.use(
      http.get(`${O}/api/v1/athletes/`, () => listResponse([OWN])),
      http.patch(`${O}/api/v1/athletes/:id/`, async ({ request }) => {
        patchedBody = await request.json()
        return HttpResponse.json(OWN)
      }),
    )
    const user = userEvent.setup()
    renderPanel()

    expect(await screen.findByText('Mon profil sportif')).toBeTruthy()
    // Pré-remplissage depuis le propre profil.
    expect(screen.getByLabelText('Date de naissance')).toHaveValue('1990-01-01')
    // `type="number"` : jest-dom compare la valeur parsée (nombre).
    expect(screen.getByLabelText('Taille (cm)')).toHaveValue(180)
    expect(screen.getByLabelText('Poids (kg)')).toHaveValue(80)
    expect(screen.getByLabelText('Sport principal')).toHaveValue('Rugby')
    // Indice : le poids du profil alimente le suivi pondéral (pas de double
    // saisie — backend `record_profile_weight`).
    expect(screen.getByText(/s’enregistre comme pesée du jour/)).toBeTruthy()

    await user.clear(screen.getByLabelText('Sport principal'))
    await user.type(screen.getByLabelText('Sport principal'), 'Aviron')
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))

    await waitFor(() =>
      expect(patchedBody).toEqual({
        date_of_birth: '1990-01-01',
        sex: 'male',
        height_cm: 180,
        weight_kg: 80,
        dominant_side: 'right',
        sport: 'Aviron',
        notes: '',
      }),
    )
  })

  it('n’envoie rien si la date de naissance manque (validation client)', async () => {
    let postCount = 0
    server.use(
      http.get(`${O}/api/v1/athletes/`, () => listResponse([SHARED])),
      http.post(`${O}/api/v1/athletes/`, () => {
        postCount += 1
        return HttpResponse.json(SHARED, { status: 201 })
      }),
    )
    const user = userEvent.setup()
    renderPanel()

    await screen.findByRole('button', { name: 'Activer mon profil sportif' })
    await user.click(screen.getByRole('button', { name: 'Activer mon profil sportif' }))

    expect(await screen.findByText('La date de naissance est obligatoire.')).toBeTruthy()
    expect(postCount).toBe(0)
  })

  it('rattache l’erreur de champ du backend au champ concerné (pas de bandeau)', async () => {
    server.use(
      http.get(`${O}/api/v1/athletes/`, () => listResponse([SHARED])),
      http.post(`${O}/api/v1/athletes/`, () =>
        HttpResponse.json(
          {
            error: {
              code: 'validation_error',
              message: 'Données invalides.',
              details: { date_of_birth: ['Date de naissance invalide.'] },
            },
          },
          { status: 400 },
        ),
      ),
    )
    const user = userEvent.setup()
    renderPanel()

    await screen.findByRole('button', { name: 'Activer mon profil sportif' })
    fireEvent.change(screen.getByLabelText('Date de naissance'), {
      target: { value: '1990-01-01' },
    })
    await user.click(screen.getByRole('button', { name: 'Activer mon profil sportif' }))

    expect(await screen.findByText('Date de naissance invalide.')).toBeTruthy()
    // Une erreur de champ ne déclenche pas le bandeau générique.
    expect(
      screen.queryByText('Une erreur est survenue côté serveur. Réessayez dans un instant.'),
    ).toBeNull()
  })

  it('gère le 403 sans message brut (bandeau générique)', async () => {
    server.use(
      http.get(`${O}/api/v1/athletes/`, () => listResponse([OWN])),
      http.patch(`${O}/api/v1/athletes/:id/`, () =>
        HttpResponse.json(
          { error: { code: 'forbidden', message: 'Accès refusé.' } },
          { status: 403 },
        ),
      ),
    )
    const user = userEvent.setup()
    renderPanel()

    await screen.findByRole('button', { name: 'Enregistrer' })
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }))

    expect(
      await screen.findByText('Une erreur est survenue côté serveur. Réessayez dans un instant.'),
    ).toBeTruthy()
    // Pas de fuite du message brut du serveur dans l'interface.
    expect(screen.queryByText(/Accès refusé/)).toBeNull()
  })

  it('affiche l’état d’erreur de la liste avec « Réessayer »', async () => {
    let attempts = 0
    server.use(
      http.get(`${O}/api/v1/athletes/`, () => {
        attempts += 1
        if (attempts === 1) {
          return HttpResponse.json(
            { error: { code: 'server_error', message: 'Boom' } },
            { status: 500 },
          )
        }
        return listResponse([OWN])
      }),
    )
    const user = userEvent.setup()
    renderPanel()

    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(screen.getByText('Une erreur est survenue')).toBeTruthy()
    // Pas de fuite du message brut.
    expect(screen.queryByText(/Boom/)).toBeNull()

    await user.click(screen.getByRole('button', { name: 'Réessayer' }))
    expect(await screen.findByText('Mon profil sportif')).toBeTruthy()
  })
})
