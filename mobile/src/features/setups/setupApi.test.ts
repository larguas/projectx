/**
 * Tests de `setupApi` (client mocké — aucun réseau) : construction de la
 * requête des versions courantes d'un sportif et extraction de la liste.
 */

import { api } from '@/api/client';

import { listCurrentSetups } from './setupApi';

// Mocké après les imports (hoisté par babel-jest au-dessus de tout).
jest.mock('@/api/client', () => {
  /** Classe d'erreur factice (le vrai module est trop lourd en test). */
  class MockApiError extends Error {
    static network(): MockApiError {
      return new MockApiError('network');
    }
  }
  return {
    api: { GET: jest.fn() },
    ApiError: MockApiError,
    toApiError: (status: number) => new MockApiError(`HTTP ${status}`),
  };
});

const mockGet = api.GET as jest.Mock;

/** Fabrique une réponse openapi-fetch réussie (200 + données). */
function okResult(data: unknown) {
  return { data, response: { ok: true, status: 200 } };
}

beforeEach(() => {
  mockGet.mockReset();
});

describe('listCurrentSetups', () => {
  it('demande les versions courantes du sportif (grande page, pas de pagination)', async () => {
    mockGet.mockResolvedValue(okResult({ count: 0, results: [] }));
    await listCurrentSetups('athlete-1');
    expect(mockGet).toHaveBeenCalledWith('/api/v1/athletes/{athlete_pk}/setups/current/', {
      params: { path: { athlete_pk: 'athlete-1' }, query: { page_size: 100 } },
    });
  });

  it('extrait la liste des résultats', async () => {
    mockGet.mockResolvedValue(
      okResult({ count: 1, results: [{ id: 'setup-1', name: 'Placement A' }] }),
    );
    const setups = await listCurrentSetups('athlete-1');
    expect(setups).toHaveLength(1);
    expect(setups[0]?.id).toBe('setup-1');
  });
});