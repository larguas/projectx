/**
 * Tests de `exerciseApi` (client mocké — aucun réseau) : construction des
 * requêtes (filtres mappés vers les paramètres backend, vides omis) et
 * résolution des URLs média relatives.
 */

import { api } from '@/api/client';

import {
  listExercises,
  listExerciseFacets,
  getExercise,
  resolveMediaUrl,
  PAGE_SIZE,
  type ExerciseListFilters,
} from './exerciseApi';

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

describe('listExercises', () => {
  it('transmet la page, la taille et le filtre « non archivés » par défaut', async () => {
    mockGet.mockResolvedValue(okResult({ count: 0, results: [] }));
    await listExercises();
    expect(mockGet).toHaveBeenCalledWith('/api/v1/exercises/', {
      params: { query: { page: 1, page_size: PAGE_SIZE, is_archived: false } },
    });
  });

  it('mappe tous les filtres vers les paramètres backend', async () => {
    mockGet.mockResolvedValue(okResult({ count: 0, results: [] }));
    const filters: ExerciseListFilters = {
      search: '  squat  ',
      muscleGroup: 'group-1',
      bodyPart: 'Dos',
      equipment: 'Barre',
      category: 'Tirage',
      movementType: 'compound',
    };
    await listExercises(2, filters);
    expect(mockGet).toHaveBeenCalledWith('/api/v1/exercises/', {
      params: {
        query: {
          page: 2,
          page_size: PAGE_SIZE,
          is_archived: false,
          search: 'squat',
          muscles__muscle_group: 'group-1',
          body_part: 'Dos',
          equipment: 'Barre',
          category: 'Tirage',
          movement_type: 'compound',
        },
      },
    });
  });

  it('omet les filtres vides (recherche blanche, chaînes vides)', async () => {
    mockGet.mockResolvedValue(okResult({ count: 0, results: [] }));
    await listExercises(1, { search: '   ', bodyPart: '', movementType: undefined });
    const query = mockGet.mock.calls[0]?.[1]?.params?.query as Record<string, unknown>;
    expect(query).not.toHaveProperty('search');
    expect(query).not.toHaveProperty('body_part');
    expect(query).not.toHaveProperty('movement_type');
  });

  it('relève une ApiError sur réponse en échec', async () => {
    mockGet.mockResolvedValue({ error: {}, response: { ok: false, status: 403 } });
    await expect(listExercises()).rejects.toThrow();
  });
});

describe('listExerciseFacets / getExercise', () => {
  it('interroge le endpoint des facettes', async () => {
    mockGet.mockResolvedValue(okResult({ body_parts: [], equipment: [], categories: [] }));
    await listExerciseFacets();
    expect(mockGet).toHaveBeenCalledWith('/api/v1/exercises/facets/');
  });

  it('récupère le détail par id (chemin)', async () => {
    mockGet.mockResolvedValue(okResult({ id: 'abc' }));
    await getExercise('abc');
    expect(mockGet).toHaveBeenCalledWith('/api/v1/exercises/{id}/', {
      params: { path: { id: 'abc' } },
    });
  });
});

describe('resolveMediaUrl', () => {
  const origin = 'http://192.168.1.44:8000';

  it('préfixe une URL relative /media', () => {
    expect(resolveMediaUrl('/media/exos/squat.mp4', origin)).toBe(
      'http://192.168.1.44:8000/media/exos/squat.mp4',
    );
  });

  it('ajoute le slash manquant sur une relative sans préfixe', () => {
    expect(resolveMediaUrl('media/x.jpg', origin)).toBe('http://192.168.1.44:8000/media/x.jpg');
  });

  it('laisse les URLs absolues intactes', () => {
    expect(resolveMediaUrl('https://cdn.example.com/x.mp4', origin)).toBe(
      'https://cdn.example.com/x.mp4',
    );
  });

  it('null / undefined → null', () => {
    expect(resolveMediaUrl(null, origin)).toBeNull();
    expect(resolveMediaUrl(undefined, origin)).toBeNull();
    expect(resolveMediaUrl('', origin)).toBeNull();
  });
});