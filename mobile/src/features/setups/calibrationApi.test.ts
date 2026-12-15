/**
 * Tests de `calibrationApi` (client mocké — aucun réseau) : liste paginée avec
 * filtres serveur et invalidation avec motif.
 */

import { api } from '@/api/client';

import { invalidateCalibration, listCalibrations } from './calibrationApi';

// Mocké après les imports (hoisté par babel-jest au-dessus de tout).
jest.mock('@/api/client', () => {
  /** Classe d'erreur factice (le vrai module est trop lourd en test). */
  class MockApiError extends Error {
    static network(): MockApiError {
      return new MockApiError('network');
    }
  }
  return {
    api: { GET: jest.fn(), POST: jest.fn() },
    ApiError: MockApiError,
    toApiError: (status: number) => new MockApiError(`HTTP ${status}`),
  };
});

const mockGet = api.GET as jest.Mock;
const mockPost = api.POST as jest.Mock;

/** Fabrique une réponse openapi-fetch réussie (200 + données). */
function okResult(data: unknown) {
  return { data, response: { ok: true, status: 200 } };
}

beforeEach(() => {
  mockGet.mockReset();
  mockPost.mockReset();
});

describe('listCalibrations', () => {
  it('demande la page du sportif sans filtre', async () => {
    mockGet.mockResolvedValue(okResult({ count: 0, results: [], next: null, previous: null }));
    await listCalibrations('athlete-1', 2);
    expect(mockGet).toHaveBeenCalledWith('/api/v1/athletes/{athlete_pk}/calibrations/', {
      params: { path: { athlete_pk: 'athlete-1' }, query: { page: 2 } },
    });
  });

  it('propage les filtres serveur', async () => {
    mockGet.mockResolvedValue(okResult({ count: 0, results: [], next: null, previous: null }));
    await listCalibrations('athlete-1', 1, {
      setup: 'setup-1',
      type: 'mvc',
      applicable: true,
    });
    expect(mockGet).toHaveBeenCalledWith('/api/v1/athletes/{athlete_pk}/calibrations/', {
      params: {
        path: { athlete_pk: 'athlete-1' },
        query: { page: 1, setup: 'setup-1', type: 'mvc', applicable: true },
      },
    });
  });

  it('renvoie la page complète (next pour paginer)', async () => {
    const page = { count: 30, results: [{ id: 'cal-1' }], next: 'http://x/?page=2' };
    mockGet.mockResolvedValue(okResult(page));
    const result = await listCalibrations('athlete-1', 1);
    expect(result.next).toBe('http://x/?page=2');
    expect(result.results).toHaveLength(1);
  });
});

describe('invalidateCalibration', () => {
  it('envoie le motif d\'invalidation', async () => {
    mockPost.mockResolvedValue(okResult({ id: 'cal-1', applicable: false }));
    const result = await invalidateCalibration('cal-1', 'électrodes déplacées');
    expect(mockPost).toHaveBeenCalledWith('/api/v1/calibrations/{id}/invalidate/', {
      params: { path: { id: 'cal-1' } },
      body: { reason: 'électrodes déplacées' },
    });
    expect(result.applicable).toBe(false);
  });

  it('propage le refus d\'écriture (403)', async () => {
    mockPost.mockResolvedValue({
      data: undefined,
      error: { detail: 'forbidden' },
      response: { ok: false, status: 403 },
    });
    await expect(invalidateCalibration('cal-1', 'x')).rejects.toThrow();
  });
});
