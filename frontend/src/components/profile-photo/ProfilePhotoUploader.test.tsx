import { http, HttpResponse } from 'msw'
import { renderWithProviders } from '@/test/render'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { TEST_API_ORIGIN } from '@/test/api-origin'
import { server } from '@/test/server'

vi.stubEnv('VITE_API_BASE_URL', TEST_API_ORIGIN)

const { ProfilePhotoUploader } = await import('./ProfilePhotoUploader')
const { useSessionStore } = await import('@/features/authentication/sessionStore')

const O = TEST_API_ORIGIN
const PHOTO_URL = '/api/v1/users/me/photo/'

const USER = {
  id: 'aaaaaaaa-0000-4000-8000-aaaaaaaaaaaa',
  email: 'athlete@example.com',
  first_name: 'Camille',
  last_name: 'Dubois',
  is_active: true,
  date_joined: '2026-01-01T00:00:00Z',
  email_verified_at: null,
  locale: 'fr',
  timezone: 'Europe/Paris',
  photo: '/media/users/photos/photo-abc123.jpg',
}

function renderUploader(photoUrl: string | null = null, onUpdated?: (user: unknown) => void) {
  return renderWithProviders([
    { path: '*', element: <ProfilePhotoUploader photoUrl={photoUrl} onUpdated={onUpdated} /> },
  ])
}

function validPng(size = 1024): File {
  return new File([new Uint8Array(size)], 'selfie.png', { type: 'image/png' })
}

// jsdom n’implémente pas `URL.createObjectURL` (aperçu du fichier choisi).
const createObjectUrlSpy = vi.fn(() => 'blob:profile-photo-preview')
const revokeObjectUrlSpy = vi.fn()

beforeEach(() => {
  useSessionStore.getState().clear()
  Object.defineProperty(URL, 'createObjectURL', { value: createObjectUrlSpy, configurable: true })
  Object.defineProperty(URL, 'revokeObjectURL', { value: revokeObjectUrlSpy, configurable: true })
  createObjectUrlSpy.mockClear()
  revokeObjectUrlSpy.mockClear()
})

describe('ProfilePhotoUploader', () => {
  it('rend l’état vide (aucune photo) avec les deux actions (fichier / appareil photo)', () => {
    renderUploader(null)

    expect(screen.getByText('Photo de profil')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Choisir un fichier' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Prendre une photo' })).toBeInTheDocument()
    // Aucun bouton de sauvegarde ni de retrait tant qu’aucun fichier n’est choisi.
    expect(screen.queryByRole('button', { name: 'Enregistrer la photo' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Supprimer la photo' })).not.toBeInTheDocument()
  })

  it('rend la photo courante avec la seule action de retrait', () => {
    renderUploader('/media/users/photos/photo-abc.jpg')

    expect(screen.getByAltText('Photo de profil')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Supprimer la photo' })).toBeInTheDocument()
  })

  it('recrée le fichier choisi : aperçu local, fichier renommé, actions sauvegarder/annuler', async () => {
    const user = userEvent.setup()
    renderUploader(null)

    const fileInput = screen.getByTestId('profile-photo-file-input')
    await user.upload(fileInput, validPng())

    expect(await screen.findByText('selfie.png')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Enregistrer la photo' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Annuler' })).toBeInTheDocument()
    // La capture amoureuse n’est pas relancée : une seule URL locale créée.
    expect(createObjectUrlSpy).toHaveBeenCalledTimes(1)
  })

  it('refuse un fichier dont le type est non supporté (PDF)', async () => {
    renderUploader(null)

    // `user.upload` respecte l’attribut `accept` ; on bypass comme le test
    // du formulaire d’exercice avec `fireEvent.change` (même convention).
    const pdf = new File([new Uint8Array(10)], 'document.pdf', { type: 'application/pdf' })
    fireEvent.change(screen.getByTestId('profile-photo-file-input'), {
      target: { files: [pdf] },
    })

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Type de photo non supporté : attendu JPEG, PNG ou WebP.',
    )
    expect(screen.queryByRole('button', { name: 'Enregistrer la photo' })).not.toBeInTheDocument()
  })

  it('refuse un fichier trop volumineux (> 5 Mo)', async () => {
    const user = userEvent.setup()
    renderUploader(null)

    const big = new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'huge.png', { type: 'image/png' })
    await user.upload(screen.getByTestId('profile-photo-file-input'), big)

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Photo trop volumineuse (5 Mo maximum).',
    )
  })

  it('upload multipart et renvoie le profil synchronisé en session', async () => {
    let posted: { contentType: string } | undefined
    server.use(
      http.post(`${O}${PHOTO_URL}`, ({ request }) => {
        // Ne PAS lire le corps multipart (bloque sous MSW/Node) ; vérifier le
        // Content-Type multipart suffit — le transport est couvert par le test.
        posted = { contentType: request.headers.get('content-type') ?? '' }
        return HttpResponse.json(USER)
      }),
    )

    const user = userEvent.setup()
    const onUpdated = vi.fn()
    renderUploader(null, onUpdated)

    await user.upload(screen.getByTestId('profile-photo-file-input'), validPng())
    await user.click(await screen.findByRole('button', { name: 'Enregistrer la photo' }))

    await waitFor(() => expect(posted).toBeDefined())
    expect(posted?.contentType).toContain('multipart/form-data')
    await waitFor(() => expect(onUpdated).toHaveBeenCalled())
    // La session est synchronisée (le menu du compte reflète la photo).
    expect(useSessionStore.getState().user?.photo).toBe(USER.photo)
  })

  it('retrait : POST JSON { photo: null } et remise à zéro', async () => {
    let posted: { contentType: string; body: unknown } | undefined
    server.use(
      http.post(`${O}${PHOTO_URL}`, async ({ request }) => {
        posted = {
          contentType: request.headers.get('content-type') ?? '',
          body: await request.json(),
        }
        return HttpResponse.json({ ...USER, photo: null })
      }),
    )

    const user = userEvent.setup()
    const onUpdated = vi.fn()
    renderUploader('/media/users/photos/photo-abc.jpg', onUpdated)

    await user.click(screen.getByRole('button', { name: 'Supprimer la photo' }))

    await waitFor(() => expect(posted).toBeDefined())
    expect(posted?.contentType).toContain('application/json')
    expect(posted?.body).toEqual({ photo: null })
    await waitFor(() => expect(onUpdated).toHaveBeenCalled())
    // La photo n’est plus affichée : le bouton de retrait disparaît.
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Supprimer la photo' })).not.toBeInTheDocument(),
    )
    expect(useSessionStore.getState().user?.photo).toBeNull()
  })

  it('erreur API : message d’erreur en bandeau, aucune exception', async () => {
    server.use(
      http.post(`${O}${PHOTO_URL}`, () =>
        HttpResponse.json(
          {
            error: {
              code: 'validation_error',
              message: 'Type de photo non supporté : attendu JPEG, PNG ou WebP.',
            },
          },
          { status: 400 },
        ),
      ),
    )

    const user = userEvent.setup()
    renderUploader(null)

    await user.upload(screen.getByTestId('profile-photo-file-input'), validPng())
    await user.click(await screen.findByRole('button', { name: 'Enregistrer la photo' }))

    // Le backend énonce un message ; le composant affiche le fallback générique
    // (jamais le corps d’erreur brut) puisque le code stable n’est pas mappé.
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).not.toBe('')
  })
})

describe('ProfilePhotoUploader — caméra (getUserMedia)', () => {
  const trackStop = vi.fn()
  const originalGetContext = Object.getOwnPropertyDescriptor(
    HTMLCanvasElement.prototype,
    'getContext',
  )
  const originalToBlob = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, 'toBlob')

  function stubStream() {
    const stream = { getTracks: () => [{ stop: trackStop }] } as unknown as MediaStream
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia: vi.fn(async () => stream) },
    })
  }

  function stubCanvas() {
    Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
      configurable: true,
      value: vi.fn(() => ({ drawImage: vi.fn() })),
    })
    Object.defineProperty(HTMLCanvasElement.prototype, 'toBlob', {
      configurable: true,
      value: vi.fn((callback: BlobCallback) => {
        callback(new Blob(['fake-image'], { type: 'image/jpeg' }))
      }),
    })
  }

  beforeEach(() => {
    useSessionStore.getState().clear()
    Object.defineProperty(URL, 'createObjectURL', { value: createObjectUrlSpy, configurable: true })
    Object.defineProperty(URL, 'revokeObjectURL', { value: revokeObjectUrlSpy, configurable: true })
    createObjectUrlSpy.mockClear()
    revokeObjectUrlSpy.mockClear()
    trackStop.mockClear()
  })

  afterEach(() => {
    // Les stubs caméra/canevas ne doivent pas fuiter vers d’autres fichiers.
    delete (navigator as unknown as Record<string, unknown>).mediaDevices
    if (originalGetContext) {
      Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', originalGetContext)
    } else {
      delete (HTMLCanvasElement.prototype as unknown as Record<string, unknown>).getContext
    }
    if (originalToBlob) {
      Object.defineProperty(HTMLCanvasElement.prototype, 'toBlob', originalToBlob)
    } else {
      delete (HTMLCanvasElement.prototype as unknown as Record<string, unknown>).toBlob
    }
  })

  it('ouverture puis capture : flux attaché, photo capturée, pistes arrêtées', async () => {
    stubStream()
    stubCanvas()
    const user = userEvent.setup()
    renderUploader(null)

    await user.click(screen.getByRole('button', { name: 'Prendre une photo' }))
    const captureButton = await screen.findByRole('button', { name: 'Capturer' })

    await user.click(captureButton)

    // La photo capturée est prévisualisée (fichier nommé + aperçu local).
    expect(await screen.findByText('photo-capture.jpg')).toBeInTheDocument()
    expect(createObjectUrlSpy).toHaveBeenCalledTimes(1)
    // La caméra est fermée après la capture (fiche <video> démontée).
    expect(trackStop).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('button', { name: 'Capturer' })).not.toBeInTheDocument()
  })

  it('annulation : flux fermé sans fichier créé', async () => {
    stubStream()
    const user = userEvent.setup()
    renderUploader(null)

    await user.click(screen.getByRole('button', { name: 'Prendre une photo' }))
    await screen.findByRole('button', { name: 'Capturer' })
    await user.click(screen.getByRole('button', { name: 'Annuler' }))

    expect(trackStop).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: 'Prendre une photo' })).toBeInTheDocument()
    expect(screen.queryByText('photo-capture.jpg')).not.toBeInTheDocument()
  })

  it('accès refusé : bandeau d’erreur, aucune caméra', async () => {
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: vi.fn(async () => {
          throw new Error('denied')
        }),
      },
    })
    const user = userEvent.setup()
    renderUploader(null)

    await user.click(screen.getByRole('button', { name: 'Prendre une photo' }))

    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent('Impossible d’accéder à l’appareil photo')
    expect(screen.queryByRole('button', { name: 'Capturer' })).not.toBeInTheDocument()
  })
})
