/**
 * Tests de `setupApi` (client mocké — aucun réseau) : versions courantes d'un
 * sportif, détail d'une version, remontée de lignée (chaîne `parent`, plafond)
 * et URL absolue des médias.
 */

import { api } from '@/api/client';
import { env } from '@/lib/env';

import { getSetup, getSetupLineage, listCurrentSetups, mediaUrl } from './setupApi';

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

describe('getSetup', () => {
  it('demande le détail d\'une version (canaux inclus)', async () => {
    mockGet.mockResolvedValue(okResult({ id: 'setup-1', channels: [] }));
    const setup = await getSetup('setup-1');
    expect(mockGet).toHaveBeenCalledWith('/api/v1/setups/{id}/', {
      params: { path: { id: 'setup-1' } },
    });
    expect(setup.id).toBe('setup-1');
  });
});

describe('getSetupLineage', () => {
  it('remonte la chaîne parent de la plus ancienne à la plus récente', async () => {
    mockGet
      .mockResolvedValueOnce(okResult({ id: 'v3', parent: 'v2' }))
      .mockResolvedValueOnce(okResult({ id: 'v2', parent: 'v1' }))
      .mockResolvedValueOnce(okResult({ id: 'v1', parent: null }));
    const chain = await getSetupLineage('v3');
    expect(chain.map((version) => version.id)).toEqual(['v1', 'v2', 'v3']);
    expect(mockGet).toHaveBeenCalledTimes(3);
  });

  it('s\'arrête au plafond de 50 versions', async () => {
    // Chaîne cyclique artificielle : seule la limite stoppe la remontée.
    mockGet.mockImplementation(async () => okResult({ id: 'x', parent: 'x' }));
    const chain = await getSetupLineage('x');
    expect(chain).toHaveLength(50);
    expect(mockGet).toHaveBeenCalledTimes(50);
  });
});

describe('mediaUrl', () => {
  it('construit une URL absolue sous /media/ (pas de proxy mobile)', () => {
    expect(mediaUrl('setups/photos/a.jpg')).toBe(
      `${env.apiBaseUrl}/media/setups/photos/a.jpg`,
    );
  });

  it('normalise les slashes initiaux en double', () => {
    expect(mediaUrl('/setups/photos/a.jpg')).toBe(`${env.apiBaseUrl}/media/setups/photos/a.jpg`);
  });

  it('renvoie null pour un chemin absent ou vide', () => {
    expect(mediaUrl(null)).toBeNull();
    expect(mediaUrl('')).toBeNull();
  });
});