import {
  FREQUENCIES,
  NOTES_MAX_LENGTH,
  validatePlanForm,
  validateWeightForm,
} from './bodyWeightForm';

/**
 * Tests de la validation des formulaires pondéraux (F22 mobile) : bornes du
 * backend (20–400 kg, intervalle 1–180 j), règle croisée custom ↔ intervalle
 * du plan. (Les aides date/décimal sont testées dans `lib/isoForm.test.ts`.)
 */

describe('validateWeightForm', () => {
  const valid = { measuredOn: '2026-12-15', weight: '72,5', notes: '' };

  it('accepte une saisie valide (virgule décimale tolérée)', () => {
    expect(validateWeightForm(valid)).toHaveLength(0);
  });

  it('exige une date', () => {
    const issues = validateWeightForm({ ...valid, measuredOn: '' });
    expect(issues).toEqual([
      { field: 'measured_on', key: 'settings.bodyWeight.form.dateRequired' },
    ]);
  });

  it('rejette un format de date invalide', () => {
    const issues = validateWeightForm({ ...valid, measuredOn: '15/12/2026' });
    expect(issues[0]?.key).toBe('settings.bodyWeight.form.dateInvalid');
  });

  it('rejette une date future', () => {
    const future = '2999-01-01';
    const issues = validateWeightForm({ ...valid, measuredOn: future });
    expect(issues[0]?.key).toBe('settings.bodyWeight.form.dateFuture');
  });

  it('borne la masse entre 20 et 400 kg avec les messages dédiés', () => {
    const low = validateWeightForm({ ...valid, weight: '19' });
    expect(low[0]).toEqual({
      field: 'weight_kg',
      key: 'settings.bodyWeight.form.weightTooLow',
      params: { min: 20 },
    });
    const high = validateWeightForm({ ...valid, weight: '400.1' });
    expect(high[0]).toEqual({
      field: 'weight_kg',
      key: 'settings.bodyWeight.form.weightTooHigh',
      params: { max: 400 },
    });
    // Bornes incluses : valides.
    expect(validateWeightForm({ ...valid, weight: '20' })).toHaveLength(0);
    expect(validateWeightForm({ ...valid, weight: '400' })).toHaveLength(0);
  });

  it('exige un poids numérique', () => {
    const issues = validateWeightForm({ ...valid, weight: '' });
    expect(issues[0]?.key).toBe('settings.bodyWeight.form.weightRequired');
  });

  it('borne les notes à 500 caractères', () => {
    const issues = validateWeightForm({ ...valid, notes: 'x'.repeat(NOTES_MAX_LENGTH + 1) });
    expect(issues[0]).toEqual({
      field: 'notes',
      key: 'settings.bodyWeight.form.notesTooLong',
      params: { max: NOTES_MAX_LENGTH },
    });
  });

  it('cumule les problèmes de plusieurs champs', () => {
    const issues = validateWeightForm({ measuredOn: '', weight: '5', notes: 'x'.repeat(501) });
    expect(issues.map((issue) => issue.field)).toEqual([
      'measured_on',
      'weight_kg',
      'notes',
    ]);
  });
});

describe('validatePlanForm', () => {
  it('accepte un plan sans objectif', () => {
    expect(validatePlanForm({ target: '', frequency: 'weekly', intervalDays: '' })).toHaveLength(0);
  });

  it('borne l’objectif comme une pesée', () => {
    expect(validatePlanForm({ target: '10', frequency: 'weekly', intervalDays: '' })[0]?.key).toBe(
      'settings.bodyWeight.plan.errors.targetTooLow',
    );
    expect(validatePlanForm({ target: '500', frequency: 'weekly', intervalDays: '' })[0]?.key).toBe(
      'settings.bodyWeight.plan.errors.targetTooHigh',
    );
    expect(validatePlanForm({ target: 'abc', frequency: 'weekly', intervalDays: '' })[0]?.key).toBe(
      'settings.bodyWeight.plan.errors.targetInvalid',
    );
  });

  it('exige un intervalle entier pour la fréquence personnalisée', () => {
    expect(
      validatePlanForm({ target: '', frequency: 'custom', intervalDays: '' })[0]?.key,
    ).toBe('settings.bodyWeight.plan.errors.intervalRequired');
    expect(
      validatePlanForm({ target: '', frequency: 'custom', intervalDays: '2,5' })[0]?.key,
    ).toBe('settings.bodyWeight.plan.errors.intervalInt');
    expect(
      validatePlanForm({ target: '', frequency: 'custom', intervalDays: '0' })[0]?.key,
    ).toBe('settings.bodyWeight.plan.errors.intervalTooLow');
    expect(
      validatePlanForm({ target: '', frequency: 'custom', intervalDays: '181' })[0]?.key,
    ).toBe('settings.bodyWeight.plan.errors.intervalTooHigh');
    expect(
      validatePlanForm({ target: '', frequency: 'custom', intervalDays: '10' }),
    ).toHaveLength(0);
  });

  it('ignore l’intervalle pour les fréquences prédéfinies', () => {
    for (const frequency of FREQUENCIES.filter((f) => f !== 'custom')) {
      expect(
        validatePlanForm({ target: '', frequency, intervalDays: 'n’importe' }),
      ).toHaveLength(0);
    }
  });
});