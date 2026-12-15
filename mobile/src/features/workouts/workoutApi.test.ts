/**
 * Tests de `workoutApi` (client mocké — aucun réseau) : liste paginée, détail,
 * création, mise à jour partielle, suppression 204, remplacement des lignes.
 */

import { api } from '@/api/client';

import {
  createWorkout,
  deleteWorkout,
  getWorkout,
  listWorkouts,
  replaceWorkoutExercises,
  updateWorkout,
} from './workoutApi';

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

beforeEach(() => {
  mockGet.mockReset();
  mockPost.mockReset();
  mockPatch.mockReset();
  mockPut.mockReset();
  mockDelete.mockReset();
});

describe('listWorkouts', () => {
  it('demande la page demandée (défaut 1)', async () => {
    mockGet.mockResolvedValue(okResult({ count: 0, results: [], next: null, previous: null }));
    await listWorkouts();
    expect(mockGet).toHaveBeenCalledWith('/api/v1/workouts/', {
      params: { query: { page: 1 } },
    });
  });
});

describe('getWorkout', () => {
  it('demande le détail du plan', async () => {
    mockGet.mockResolvedValue(okResult({ id: 'w-1', name: 'Plan', exercises: [] }));
    const workout = await getWorkout('w-1');
    expect(mockGet).toHaveBeenCalledWith('/api/v1/workouts/{id}/', {
      params: { path: { id: 'w-1' } },
    });
    expect(workout.id).toBe('w-1');
  });
});

describe('createWorkout', () => {
  it('envoie nom, athlete et notes', async () => {
    mockPost.mockResolvedValue(okResult({ id: 'w-2', name: 'Plan B' }));
    await createWorkout({ name: 'Plan B', athlete: 'athlete-1', notes: '' });
    expect(mockPost).toHaveBeenCalledWith('/api/v1/workouts/', {
      body: { name: 'Plan B', athlete: 'athlete-1', notes: '' },
    });
  });
});

describe('updateWorkout', () => {
  it('envoie le PATCH partiel', async () => {
    mockPatch.mockResolvedValue(okResult({ id: 'w-1', name: 'Nouveau nom' }));
    const updated = await updateWorkout('w-1', { name: 'Nouveau nom' });
    expect(mockPatch).toHaveBeenCalledWith('/api/v1/workouts/{id}/', {
      params: { path: { id: 'w-1' } },
      body: { name: 'Nouveau nom' },
    });
    expect(updated.name).toBe('Nouveau nom');
  });
});

describe('deleteWorkout', () => {
  it('supprime et ignore le corps vide (204)', async () => {
    mockDelete.mockResolvedValue({ data: undefined, response: { ok: true, status: 204 } });
    await deleteWorkout('w-1');
    expect(mockDelete).toHaveBeenCalledWith('/api/v1/workouts/{id}/', {
      params: { path: { id: 'w-1' } },
    });
  });

  it('propage le refus (403)', async () => {
    mockDelete.mockResolvedValue({
      data: undefined,
      error: { detail: 'forbidden' },
      response: { ok: false, status: 403 },
    });
    await expect(deleteWorkout('w-1')).rejects.toThrow();
  });
});

describe('replaceWorkoutExercises', () => {
  it('envoie la liste COMPLÈTE des lignes (PUT intégral)', async () => {
    mockPut.mockResolvedValue(okResult([{ id: 'we-1', order: 1 }]));
    await replaceWorkoutExercises('w-1', [
      { exercise: 'ex-1', target_sets: 3, target_reps: 10 },
      { exercise: 'ex-2', target_sets: 5, target_seconds: 30 },
    ]);
    expect(mockPut).toHaveBeenCalledWith('/api/v1/workouts/{id}/exercises/', {
      params: { path: { id: 'w-1' } },
      body: {
        exercises: [
          { exercise: 'ex-1', target_sets: 3, target_reps: 10 },
          { exercise: 'ex-2', target_sets: 5, target_seconds: 30 },
        ],
      },
    });
  });
});