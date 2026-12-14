/**
 * Tests de régression du middleware d'authentification (client openapi-fetch).
 *
 * Contrat openapi-fetch >= 0.17 : `onResponse` ne doit renvoyer quelque chose
 * que pour REMPLACER la réponse — et alors uniquement une vraie
 * `new Response()`. Renvoyer la réponse d'origine (ou l'objet Response du
 * fetch natif RN, qui n'est pas `instanceof Response` global) fait lever
 * « onResponse: must return new Response() when modifying the response ».
 * C'est exactement ce qui cassait la connexion sur appareil : le
 * `GET /users/me/` best-effort renvoyait un 401 (aucune session encore) et
 * le middleware renvoyait la réponse d'origine.
 */
import { ensureFreshAccessToken } from '@/auth/refresh';

import { authMiddleware } from './client';

jest.mock('@/auth/refresh', () => ({
  ensureFreshAccessToken: jest.fn(),
  forceSignOut: jest.fn(),
}));

const mockEnsureFresh = ensureFreshAccessToken as jest.MockedFunction<
  typeof ensureFreshAccessToken
>;

/** Appelle `onResponse` avec un contexte minimal (types openapi-fetch opaques). */
const onResponse = authMiddleware.onResponse as unknown as (utils: {
  request: Request;
  response: Response;
}) => Promise<Response | undefined>;

function makeRequest(url: string): Request {
  return {
    url,
    clone() {
      return { headers: new Headers() };
    },
  } as unknown as Request;
}

const originalFetch = global.fetch;

beforeEach(() => {
  jest.clearAllMocks();
});

afterEach(() => {
  global.fetch = originalFetch;
});

describe('authMiddleware.onResponse', () => {
  it('ne renvoie rien sur un 401 sans jeton de rafraîchissement (pas de modification)', async () => {
    mockEnsureFresh.mockResolvedValue(null);
    const result = await onResponse({
      request: makeRequest('http://api.local/api/v1/users/me/'),
      response: { status: 401 } as unknown as Response,
    });
    expect(result).toBeUndefined();
  });

  it('ignore un 401 sur un chemin public (login, refresh…)', async () => {
    const result = await onResponse({
      request: makeRequest('http://api.local/api/v1/auth/login/'),
      response: { status: 401 } as unknown as Response,
    });
    expect(result).toBeUndefined();
    expect(mockEnsureFresh).not.toHaveBeenCalled();
  });

  it('ignore toute réponse autre qu\'un 401', async () => {
    const result = await onResponse({
      request: makeRequest('http://api.local/api/v1/users/me/'),
      response: { status: 200 } as unknown as Response,
    });
    expect(result).toBeUndefined();
    expect(mockEnsureFresh).not.toHaveBeenCalled();
  });

  it('remplace le 401 par une Response reconstruite après un refresh réussi', async () => {
    mockEnsureFresh.mockResolvedValue('jeton-frais');
    const fetched = new Response('{"id":1}', {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
    global.fetch = jest.fn(async () => fetched) as unknown as typeof fetch;

    const result = await onResponse({
      request: makeRequest('http://api.local/api/v1/users/me/'),
      response: { status: 401 } as unknown as Response,
    });

    // Une vraie Response — jamais l'objet du fetch (non `instanceof` en RN).
    expect(result).toBeInstanceOf(Response);
    expect(result).not.toBe(fetched);
    expect(result?.status).toBe(200);
    expect(result?.headers.get('Content-Type')).toBe('application/json');
    expect(await result?.text()).toBe('{"id":1}');
  });

  it('ne modifie rien si le fetch de relance échoue (réseau)', async () => {
    mockEnsureFresh.mockResolvedValue('jeton-frais');
    global.fetch = jest.fn(async () => {
      throw new TypeError('Network request failed');
    }) as unknown as typeof fetch;

    const result = await onResponse({
      request: makeRequest('http://api.local/api/v1/users/me/'),
      response: { status: 401 } as unknown as Response,
    });
    expect(result).toBeUndefined();
  });
});