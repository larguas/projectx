/**
 * Régression `login()` : le store de session doit être connecté **avant**
 * l'appel `GET /users/me/` — sinon le middleware du client n'attache aucun
 * jeton, l'appel renvoie 401 et le profil reste vide. Conséquence observée
 * sur appareil : `useMyAthlete` ne retrouve pas l'athlète (correspondance
 * email impossible) et le dashboard affiche des zéros alors que le backend
 * possède des données. Ordre identique au frontend (`loginRequest`).
 */
import { useSessionStore } from '@/auth/sessionStore';

import { api } from '@/api/client';
import { saveRefreshToken } from '@/auth/tokenStorage';

import { login } from './authApi';

jest.mock('@/api/client', () => ({
  api: { POST: jest.fn(), GET: jest.fn() },
  toApiError: (status: number) => new Error(`HTTP ${status}`),
}));

jest.mock('@/auth/tokenStorage', () => ({
  saveRefreshToken: jest.fn(),
  loadRefreshToken: jest.fn(),
  clearRefreshToken: jest.fn(),
}));

const post = api.POST as unknown as jest.Mock;
const get = api.GET as unknown as jest.Mock;
const saveRefresh = saveRefreshToken as jest.Mock;

const PAIR = { access: 'jeton-access', refresh: 'jeton-refresh' };
const USER = {
  id: 'u1',
  email: 'user0@example.com',
  first_name: 'User',
  last_name: 'Zero',
  is_active: true,
};

beforeEach(() => {
  jest.clearAllMocks();
  useSessionStore.getState().signOut();
});

describe('login()', () => {
  it('connecte la session avant d\'appeler /users/me/ (jeton déjà en store)', async () => {
    post.mockResolvedValue({ data: PAIR });
    let tokenAtMeCall: string | null = null;
    get.mockImplementation(() => {
      tokenAtMeCall = useSessionStore.getState().accessToken;
      return Promise.resolve({ data: USER });
    });

    await login('user0@example.com', 'mot-de-passe');

    // Invariant cassé avant le fix : le GET partait sans jeton en store.
    expect(tokenAtMeCall).toBe('jeton-access');
    expect(saveRefresh).toHaveBeenCalledWith('jeton-refresh');
    expect(useSessionStore.getState().status).toBe('authenticated');
    expect(useSessionStore.getState().user?.email).toBe('user0@example.com');
  });

  it('tolère un échec de /users/me/ : session connectée, profil vide', async () => {
    post.mockResolvedValue({ data: PAIR });
    get.mockResolvedValue({ data: undefined, error: {}, response: { status: 401 } });

    await login('user0@example.com', 'mot-de-passe');

    expect(useSessionStore.getState().status).toBe('authenticated');
    expect(useSessionStore.getState().accessToken).toBe('jeton-access');
    expect(useSessionStore.getState().user).toEqual({});
  });

  it('lève une ApiError si /auth/login/ échoue (aucune session établie)', async () => {
    post.mockResolvedValue({ error: {}, response: { status: 401 } });

    await expect(login('user0@example.com', 'mot-de-passe')).rejects.toThrow();

    expect(saveRefresh).not.toHaveBeenCalled();
    expect(get).not.toHaveBeenCalled();
    expect(useSessionStore.getState().status).toBe('unauthenticated');
  });
});