import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { readErrorPayload, reportPermissionDenied } from './errorToasts'
import { errorReportingMiddleware } from './errorReportingMiddleware'

const toastError = vi.hoisted(() => vi.fn())
vi.mock('sonner', () => ({ toast: { error: toastError } }))

// Le toast anti-spam dépend de l'horloge : on fait avancer une horloge
// fictive d'un cran par test pour que chaque appel à `reportPermissionDenied`
// voie un écart supérieur à la fenêtre de 5 s.
let currentTime = 1_000_000
beforeEach(() => {
  currentTime += 60_000
  vi.spyOn(Date, 'now').mockImplementation(() => currentTime)
  toastError.mockClear()
})
afterEach(() => {
  vi.restoreAllMocks()
})

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

// Pièces minimales attendues par la signature du middleware (uniquement
// `response` est lu par notre implémentation).
function fakeMiddlewareParams(response: Response) {
  return {
    request: new Request('http://localhost/api/v1/sessions/', { method: 'GET' }),
    response,
    schemaPath: '',
    params: {},
    id: 'test-id',
    options: {},
  } as never
}

describe('errorReportingMiddleware', () => {
  it('n’affiche rien pour les statuts autres que 403', async () => {
    await errorReportingMiddleware.onResponse!(
      fakeMiddlewareParams(
        jsonResponse(404, { error: { code: 'not_found', message: 'R.', details: null } }),
      ),
    )
    expect(toastError).not.toHaveBeenCalled()
  })

  it('n’affiche pas de toast pour subscription_required (état géré par l’UI)', async () => {
    const response = jsonResponse(403, {
      error: {
        code: 'subscription_required',
        message: "Un abonnement Coach actif est requis pour utiliser l'espace coach.",
        details: null,
      },
    })
    await errorReportingMiddleware.onResponse!(fakeMiddlewareParams(response))
    expect(toastError).not.toHaveBeenCalled()
  })

  it('utilise le motif précis du corps pour un 403 permission_denied', async () => {
    const response = jsonResponse(403, {
      error: {
        code: 'permission_denied',
        message: 'Accès refusé.',
        details: { detail: 'Droit requis : « sessions:read » sur les données de ce sportif.' },
      },
    })
    await errorReportingMiddleware.onResponse!(fakeMiddlewareParams(response))
    expect(toastError).toHaveBeenCalledTimes(1)
    const [, options] = toastError.mock.calls[0]
    expect(options.description).toContain('sessions:read')
    expect(options.description).toContain('Droit requis')
  })

  it('n’affiche rien pour forbidden (traitement local du composant)', async () => {
    const response = jsonResponse(403, {
      error: {
        code: 'forbidden',
        message: "Vous n'avez pas le droit de modifier les séances de ce sportif.",
        details: null,
      },
    })
    await errorReportingMiddleware.onResponse!(fakeMiddlewareParams(response))
    expect(toastError).not.toHaveBeenCalled()
  })

  it('bascule sur le message générique si le corps est inexploitable', async () => {
    const response = new Response('not json', { status: 403 })
    await errorReportingMiddleware.onResponse!(fakeMiddlewareParams(response))
    expect(toastError).toHaveBeenCalledTimes(1)
    const [, options] = toastError.mock.calls[0]
    expect(options.description).toContain('droits nécessaires')
  })
})

describe('readErrorPayload', () => {
  it('lit le payload error d’un corps valide', async () => {
    const payload = await readErrorPayload(
      jsonResponse(403, {
        error: { code: 'permission_denied', message: 'm', details: { detail: 'd' } },
      }),
    )
    expect(payload).toEqual({ code: 'permission_denied', message: 'm', details: { detail: 'd' } })
  })

  it('retourne null sur un corps non JSON', async () => {
    expect(await readErrorPayload(new Response('oops', { status: 500 }))).toBeNull()
  })

  it('retourne null si le corps n’a pas de champ error', async () => {
    expect(await readErrorPayload(jsonResponse(500, { something: 1 }))).toBeNull()
  })
})

describe('reportPermissionDenied', () => {
  it('rend le motif précis du backend', () => {
    reportPermissionDenied({
      code: 'permission_denied',
      message: 'Accès refusé.',
      details: { detail: 'Vérifiez votre adresse email avant d’utiliser cette fonctionnalité.' },
    })
    expect(toastError).toHaveBeenCalledTimes(1)
    const [, options] = toastError.mock.calls[0]
    expect(options.description).toContain('adresse email')
  })

  it('rend le message de service quand details est absent', () => {
    reportPermissionDenied({
      code: 'forbidden',
      message: 'Seul le propriétaire peut révoquer ce grant.',
      details: null,
    })
    const [, options] = toastError.mock.calls[0]
    expect(options.description).toBe('Seul le propriétaire peut révoquer ce grant.')
  })

  it('repli générique quand le payload est vide ou absent', () => {
    reportPermissionDenied()
    const [, options] = toastError.mock.calls[0]
    expect(options.description).toContain('droits nécessaires')
  })

  it('anti-spam : un seul toast par fenêtre de temps', () => {
    reportPermissionDenied({ code: 'permission_denied', message: 'm', details: { detail: 'd' } })
    reportPermissionDenied({ code: 'permission_denied', message: 'm', details: { detail: 'd' } })
    expect(toastError).toHaveBeenCalledTimes(1)
  })
})
