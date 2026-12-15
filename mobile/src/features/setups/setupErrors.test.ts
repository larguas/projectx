/**
 * Tests de `setupErrorMessage` : code stable du backend → message dédié,
 * `setup_frozen` traité selon le contexte (édition vs suppression), repli
 * générique. `t` est identité (on teste le mapping, pas la traduction).
 */

jest.mock('@/api/client', () => {
  /** Classe d'erreur factice avec code (le vrai module est trop lourd en test). */
  class MockApiError extends Error {
    readonly status: number;
    readonly code: string;
    constructor(status: number, payload?: { code?: string } | null) {
      super(payload?.code ?? 'unknown_error');
      this.status = status;
      this.code = payload?.code ?? 'unknown_error';
    }
    static network(): MockApiError {
      return new MockApiError(0, { code: 'network_error' });
    }
  }
  return { ApiError: MockApiError };
});

import { ApiError } from '@/api/client';

import { setupErrorMessage } from './setupErrors';

/** `t` identité : la clé i18n traversée est le message attendu. */
const t = ((key: string) => key) as never;

function apiError(status: number, code: string): InstanceType<typeof ApiError> {
  return new ApiError(status, { code });
}

describe('setupErrorMessage', () => {
  it('mappe name_taken (création / édition)', () => {
    expect(setupErrorMessage(apiError(409, 'name_taken'), t, 'create')).toBe(
      'settings.setups.errors.nameTaken',
    );
    expect(setupErrorMessage(apiError(409, 'name_taken'), t, 'edit')).toBe(
      'settings.setups.errors.nameTaken',
    );
  });

  it('mappe setup_frozen selon le contexte (édition → nouvelle version ; suppression → impossible)', () => {
    expect(setupErrorMessage(apiError(409, 'setup_frozen'), t, 'edit')).toBe(
      'settings.setups.errors.frozen',
    );
    expect(setupErrorMessage(apiError(409, 'setup_frozen'), t, 'create')).toBe(
      'settings.setups.errors.frozen',
    );
    expect(setupErrorMessage(apiError(409, 'setup_frozen'), t, 'delete')).toBe(
      'settings.setups.errors.deleteFrozen',
    );
  });

  it('mappe les codes propres à la suppression', () => {
    expect(setupErrorMessage(apiError(409, 'has_newer_version'), t, 'delete')).toBe(
      'settings.setups.errors.deleteNewerVersion',
    );
    expect(setupErrorMessage(apiError(409, 'has_calibrations'), t, 'delete')).toBe(
      'settings.setups.errors.deleteCalibrations',
    );
  });

  it('mappe forbidden et validation', () => {
    expect(setupErrorMessage(apiError(403, 'forbidden'), t, 'edit')).toBe(
      'settings.setups.errors.forbidden',
    );
    expect(setupErrorMessage(apiError(403, 'permission_denied'), t, 'delete')).toBe(
      'settings.setups.errors.forbidden',
    );
    expect(setupErrorMessage(apiError(400, 'validation'), t, 'create')).toBe(
      'settings.setups.errors.validation',
    );
    expect(setupErrorMessage(apiError(422, 'invalid'), t, 'create')).toBe(
      'settings.setups.errors.validation',
    );
  });

  it('retombe sur le message générique (code inconnu, erreur non-ApiError)', () => {
    expect(setupErrorMessage(apiError(500, 'boom'), t, 'edit')).toBe('errors.generic');
    expect(setupErrorMessage(new Error('x'), t, 'edit')).toBe('errors.generic');
  });
});