/**
 * Tests de `placementGuideApi` (client mocké — aucun réseau) : récupération du
 * guide d'un muscle et état vide attendu (404 → `null`, jamais une erreur).
 */

import { api } from '@/api/client';

import { getPlacementGuide } from './placementGuideApi';

// Mocké après les imports (hoisté par babel-jest au-dessus de tout).
jest.mock('@/api/client', () => {
  /** Classe d'erreur factice avec statut (le vrai module est trop lourd en test). */
  class MockApiError extends Error {
    readonly status: number;
    constructor(message: string, status = 0) {
      super(message);
      this.status = status;
    }
    static network(): MockApiError {
      return new MockApiError('network');
    }
  }
  return {
    api: { GET: jest.fn() },
    ApiError: MockApiError,
    toApiError: (status: number) => new MockApiError(`HTTP ${status}`, status),
  };
});

const mockGet = api.GET as jest.Mock;

/** Fabrique une réponse openapi-fetch réussie (200 + données). */
function okResult(data: unknown) {
  return { data, response: { ok: true, status: 200 } };
}

/** Fabrique une réponse en erreur (data absente, statut donné). */
function errorResult(status: number) {
  return { data: undefined, error: { detail: 'error' }, response: { ok: false, status } };
}

beforeEach(() => {
  mockGet.mockReset();
});

describe('getPlacementGuide', () => {
  it('demande le guide du muscle', async () => {
    mockGet.mockResolvedValue(okResult({ id: 'guide-1', title: 'Guide' }));
    const guide = await getPlacementGuide('muscle-1');
    expect(mockGet).toHaveBeenCalledWith('/api/v1/muscles/{muscle_pk}/placement-guide/', {
      params: { path: { muscle_pk: 'muscle-1' } },
    });
    expect(guide?.title).toBe('Guide');
  });

  it('renvoie null quand le muscle n\'a pas de guide (404 — état vide attendu)', async () => {
    mockGet.mockResolvedValue(errorResult(404));
    const guide = await getPlacementGuide('muscle-1');
    expect(guide).toBeNull();
  });

  it('propage les autres erreurs (500)', async () => {
    mockGet.mockResolvedValue(errorResult(500));
    await expect(getPlacementGuide('muscle-1')).rejects.toThrow();
  });
});