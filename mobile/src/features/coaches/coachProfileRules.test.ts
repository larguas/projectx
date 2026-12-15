/**
 * Profil coach — logique pure du formulaire (activation/édition).
 * Miroir des règles frontend : troncature des valeurs, mapping des codes
 * d'erreur stables du backend, détection « profil disparu » (404).
 */

import { ApiError } from '@/api/client';

import {
  buildCoachProfilePayload,
  coachProfileErrorKey,
  isProfileGone,
} from './coachProfileRules';

describe('buildCoachProfilePayload', () => {
  it('tronque les valeurs saisies', () => {
    expect(
      buildCoachProfilePayload({
        organizationName: '  Performance Studio  ',
        bio: '  Approche intégrée  ',
      }),
    ).toEqual({
      organization_name: 'Performance Studio',
      bio: 'Approche intégrée',
    });
  });

  it('accepte des valeurs vides (corps optionnel côté backend)', () => {
    expect(buildCoachProfilePayload({ organizationName: '', bio: '' })).toEqual({
      organization_name: '',
      bio: '',
    });
  });
});

describe('coachProfileErrorKey', () => {
  it('mappe le conflit 409 (profil déjà existant)', () => {
    expect(coachProfileErrorKey(new ApiError(409, { code: 'conflict' }))).toBe(
      'settings.coach.profile.errors.conflict',
    );
  });

  it('mappe le 403 abonnement requis (code stable)', () => {
    expect(
      coachProfileErrorKey(new ApiError(403, { code: 'subscription_required' })),
    ).toBe('settings.coach.profile.errors.subscriptionRequired');
  });

  it('mappe le 403 interdit (autre code)', () => {
    expect(coachProfileErrorKey(new ApiError(403, { code: 'forbidden' }))).toBe(
      'settings.coach.profile.errors.forbidden',
    );
  });

  it('retombe sur la clé générique (réseau, serveur, inconnu)', () => {
    expect(coachProfileErrorKey(ApiError.network())).toBe(
      'settings.coach.profile.errors.generic',
    );
    expect(coachProfileErrorKey(new ApiError(500))).toBe(
      'settings.coach.profile.errors.generic',
    );
    expect(coachProfileErrorKey(new Error('boom'))).toBe(
      'settings.coach.profile.errors.generic',
    );
  });
});

describe('isProfileGone', () => {
  it('détecte le 404 (profil supprimé côté backend)', () => {
    expect(isProfileGone(new ApiError(404, { code: 'not_found' }))).toBe(true);
  });

  it('ignore les autres statuts et erreurs non HTTP', () => {
    expect(isProfileGone(new ApiError(403, { code: 'forbidden' }))).toBe(false);
    expect(isProfileGone(new Error('boom'))).toBe(false);
  });
});