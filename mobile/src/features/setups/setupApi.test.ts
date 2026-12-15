/**
 * Tests de `setupApi` (client mocké — aucun réseau) : versions courantes d'un
 * sportif, détail, lignée (chaîne `parent`, plafond), URL absolue des médias et
 * écritures (création, édition, suppression, canaux, nouvelle version).
 */

import { api } from '@/api/client';
import { env } from '@/lib/env';

import {
  compareSetups,
  createNewVersion,
  createSetup,
  deleteSetup,
  getSetup,
  getSetupLineage,
  listCurrentSetups,
  mediaUrl,
  replaceChannels,
  updateSetup,
} from './setupApi';

// Mocké après les imports (hoisté par babel-jest au-dessus de tout).
jest.mock('@/api/client', () => {
  /** Classe d'erreur factice (le vrai module est trop lourd en test). */
  class MockApiError extends Error {
    static network(): MockApiError {
      return new MockApiError('network');
    }
  }
  return {
    api: { GET: jest.fn(), POST: jest.fn(), PATCH: jest.fn(), PUT: jest.fn(), DELETE: jest.fn() },
    ApiError: MockApiError,
    toApiError: (status: number) => new MockApiError(`HTTP ${status}`),
  };
});

const mockGet = api.GET as jest.Mock;
const mockPost = api.POST as jest.Mock;
const mockPatch = api.PATCH as jest.Mock;
const mockPut = api.PUT as jest.Mock;
const mockDelete = api.DELETE as jest.Mock;

/** Fabrique une réponse openapi-fetch réussie (200 + données). */
function okResult(data: unknown) {
  return { data, response: { ok: true, status: 200 } };
}

/** Fabrique une réponse 204 (suppression : pas de corps). */
function noContentResult() {
  return { data: undefined, response: { ok: true, status: 204 } };
}

/** Fabrique une réponse en erreur (statut donné). */
function errorResult(status: number) {
  return { data: undefined, error: { detail: 'error' }, response: { ok: false, status } };
}

beforeEach(() => {
  mockGet.mockReset();
  mockPost.mockReset();
  mockPatch.mockReset();
  mockPut.mockReset();
  mockDelete.mockReset();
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
  it("demande le détail d'une version (canaux inclus)", async () => {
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

  it("s'arrête au plafond de 50 versions", async () => {
    // Chaîne cyclique artificielle : seule la limite stoppe la remontée.
    mockGet.mockImplementation(async () => okResult({ id: 'x', parent: 'x' }));
    const chain = await getSetupLineage('x');
    expect(chain).toHaveLength(50);
    expect(mockGet).toHaveBeenCalledTimes(50);
  });
});

describe('mediaUrl', () => {
  it('construit une URL absolue sous /media/ (pas de proxy mobile)', () => {
    expect(mediaUrl('setups/photos/a.jpg')).toBe(`${env.apiBaseUrl}/media/setups/photos/a.jpg`);
  });

  it('normalise les slashes initiaux en double', () => {
    expect(mediaUrl('/setups/photos/a.jpg')).toBe(`${env.apiBaseUrl}/media/setups/photos/a.jpg`);
  });

  it('renvoie null pour un chemin absent ou vide', () => {
    expect(mediaUrl(null)).toBeNull();
    expect(mediaUrl('')).toBeNull();
  });
});

describe('createSetup', () => {
  it('envoie le corps de création (nom, athlète, notes)', async () => {
    mockPost.mockResolvedValue(okResult({ id: 'setup-1' }));
    await createSetup({ name: 'Biceps', athlete: 'athlete-1', notes: '' });
    expect(mockPost).toHaveBeenCalledWith('/api/v1/setups/', {
      body: { name: 'Biceps', athlete: 'athlete-1', notes: '' },
    });
  });
});

describe('updateSetup', () => {
  it('envoie le PATCH partiel (nom, notes)', async () => {
    mockPatch.mockResolvedValue(okResult({ id: 'setup-1' }));
    await updateSetup('setup-1', { name: 'Nouveau nom', notes: 'notes' });
    expect(mockPatch).toHaveBeenCalledWith('/api/v1/setups/{id}/', {
      params: { path: { id: 'setup-1' } },
      body: { name: 'Nouveau nom', notes: 'notes' },
    });
  });

  it('propage le refus d\'un placement figé (409)', async () => {
    mockPatch.mockResolvedValue(errorResult(409));
    await expect(updateSetup('setup-1', { name: 'x' })).rejects.toThrow();
  });
});

describe('deleteSetup', () => {
  it('supprime sans corps de réponse (204)', async () => {
    mockDelete.mockResolvedValue(noContentResult());
    await expect(deleteSetup('setup-1')).resolves.toBeUndefined();
    expect(mockDelete).toHaveBeenCalledWith('/api/v1/setups/{id}/', {
      params: { path: { id: 'setup-1' } },
    });
  });

  it('propage les refus 409 (figé, versions enfants, calibrations)', async () => {
    mockDelete.mockResolvedValue(errorResult(409));
    await expect(deleteSetup('setup-1')).rejects.toThrow();
  });
});

describe('replaceChannels', () => {
  it('envoie la liste COMPLÈTE en JSON, champs absents normalisés en défauts', async () => {
    mockPut.mockResolvedValue(okResult([]));
    await replaceChannels('setup-1', [
      { channel_id: 1, muscle: 'muscle-1', side: 'left' },
      {
        channel_id: 2,
        muscle: 'muscle-2',
        side: 'na',
        device: 'device-1',
        position_note: 'note',
        inter_electrode_distance_mm: 20,
        skin_prep_done: true,
        position_x: 0.5,
        position_y: 0.25,
        body_view: 'front',
      },
    ]);
    expect(mockPut).toHaveBeenCalledWith('/api/v1/setups/{id}/channels/', {
      params: { path: { id: 'setup-1' } },
      body: {
        channels: [
          {
            device: null,
            channel_id: 1,
            muscle: 'muscle-1',
            side: 'left',
            position_x: null,
            position_y: null,
            body_view: null,
            position_note: '',
            inter_electrode_distance_mm: null,
            skin_prep_done: null,
          },
          {
            device: 'device-1',
            channel_id: 2,
            muscle: 'muscle-2',
            side: 'na',
            position_x: 0.5,
            position_y: 0.25,
            body_view: 'front',
            position_note: 'note',
            inter_electrode_distance_mm: 20,
            skin_prep_done: true,
          },
        ],
      },
    });
  });
});

describe('createNewVersion', () => {
  it('envoie l\'option placement_unchanged', async () => {
    mockPost.mockResolvedValue(okResult({ id: 'setup-2', version: 2 }));
    const created = await createNewVersion('setup-1', true);
    expect(mockPost).toHaveBeenCalledWith('/api/v1/setups/{id}/new-version/', {
      params: { path: { id: 'setup-1' } },
      body: { placement_unchanged: true },
    });
    expect(created.version).toBe(2);
  });
});

describe('compareSetups', () => {
  it('demande la comparaison avec les deux versions en query', async () => {
    mockGet.mockResolvedValue(okResult({ level: 'equivalent', reasons: [] }));
    const comparison = await compareSetups('setup-a', 'setup-b');
    expect(mockGet).toHaveBeenCalledWith('/api/v1/setups/compare/', {
      params: { query: { a: 'setup-a', b: 'setup-b' } },
    });
    expect(comparison.level).toBe('equivalent');
  });
});