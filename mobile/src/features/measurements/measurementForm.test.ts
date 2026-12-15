import {
  NOTES_MAX_LENGTH,
  buildValuesPayload,
  deriveSides,
  entryToDraft,
  keepSides,
  validateSessionForm,
  type ValuesDraft,
} from './measurementForm';

import type { components } from '@/api/schema';

type MeasurementEntry = components['schemas']['MeasurementEntry'];

/**
 * Tests de la logique pure du formulaire de mensurations (F24 mobile) :
 * au moins une saisie, valeurs libres (aucune borne), date locale (pas de
 * décalage UTC), déduction des côtés à l'édition, filtrage du brouillon au
 * changement de sélecteur.
 */

const valid = { measuredOn: '2026-12-15', notes: '', values: { waist: '82,5' } };

describe('validateSessionForm', () => {
  it('accepte une saisie valide (virgule décimale tolérée)', () => {
    expect(validateSessionForm(valid)).toHaveLength(0);
  });

  it('exige une date valide, jamais future', () => {
    expect(validateSessionForm({ ...valid, measuredOn: '' })[0]?.key).toBe(
      'settings.measurements.form.dateRequired',
    );
    expect(validateSessionForm({ ...valid, measuredOn: '15/12/2026' })[0]?.key).toBe(
      'settings.measurements.form.dateInvalid',
    );
    expect(validateSessionForm({ ...valid, measuredOn: '2999-01-01' })[0]?.key).toBe(
      'settings.measurements.form.dateFuture',
    );
  });

  it('borne les notes à 500 caractères', () => {
    const issues = validateSessionForm({
      ...valid,
      notes: 'x'.repeat(NOTES_MAX_LENGTH + 1),
    });
    expect(issues[0]).toEqual({
      field: 'notes',
      key: 'settings.measurements.form.notesTooLong',
      params: { max: NOTES_MAX_LENGTH },
    });
  });

  it('exige au moins une mensuration (bandeau global)', () => {
    const issues = validateSessionForm({ ...valid, values: { waist: '  ' } });
    expect(issues).toEqual([
      { field: 'global', key: 'settings.measurements.form.atLeastOne' },
    ]);
  });

  it('signale chaque valeur non numérique (par clé de champ)', () => {
    const issues = validateSessionForm({
      ...valid,
      values: { waist: '82', biceps: 'abc' },
    });
    expect(issues).toEqual([
      { field: 'biceps', key: 'settings.measurements.form.valueInvalid' },
    ]);
  });

  it('n’applique AUCUNE borne aux valeurs (saisie libre)', () => {
    // Valeurs extrêmes mais numériques : acceptées (règle produit).
    expect(validateSessionForm({ ...valid, values: { waist: '0' } })).toHaveLength(0);
    expect(validateSessionForm({ ...valid, values: { waist: '9999,9' } })).toHaveLength(0);
  });
});

describe('buildValuesPayload', () => {
  it('construit le payload avec ou sans côté, en ignorant les vides', () => {
    const payload = buildValuesPayload({
      waist: '82,5',
      'biceps:left': ' 38 ',
      'biceps:right': '',
      forearm: 'invalide',
    });
    expect(payload).toEqual([
      { site_code: 'waist', value_cm: 82.5 },
      { site_code: 'biceps', side: 'left', value_cm: 38 },
    ]);
  });

  it('rend une liste vide sans saisie', () => {
    expect(buildValuesPayload({ waist: '' })).toHaveLength(0);
  });
});

describe('deriveSides', () => {
  const entry = (values: MeasurementEntry['values']): MeasurementEntry =>
    ({ values } as MeasurementEntry);

  it('déduit « les deux » quand les deux côtés sont renseignés', () => {
    expect(
      deriveSides(
        entry([
          { site_code: 'biceps', side: 'left', value_cm: 38 },
          { site_code: 'biceps', side: 'right', value_cm: 37.5 },
        ]),
      ),
    ).toEqual({ biceps: 'both' });
  });

  it('déduit un côté unique', () => {
    expect(
      deriveSides(entry([{ site_code: 'calf', side: 'right', value_cm: 40 }])),
    ).toEqual({ calf: 'right' });
  });

  it('ignore les valeurs du tronc et les séances absentes', () => {
    expect(deriveSides(entry([{ site_code: 'waist', side: '', value_cm: 82 }]))).toEqual({});
    expect(deriveSides(undefined)).toEqual({});
  });
});

describe('keepSides', () => {
  const draft: ValuesDraft = {
    waist: '82',
    'biceps:left': '38',
    'biceps:right': '37',
  };

  it('conserve tout pour « les deux »', () => {
    expect(keepSides(draft, 'both')).toEqual(draft);
  });

  it('vide les valeurs du côté retiré', () => {
    expect(keepSides(draft, 'left')).toEqual({ waist: '82', 'biceps:left': '38' });
    expect(keepSides(draft, 'right')).toEqual({ waist: '82', 'biceps:right': '37' });
  });
});

describe('entryToDraft', () => {
  it('préremplit le brouillon depuis les valeurs de la séance', () => {
    const entry = {
      values: [
        { site_code: 'waist', side: '', value_cm: 82.5 },
        { site_code: 'biceps', side: 'left', value_cm: 38 },
      ],
    } as unknown as MeasurementEntry;
    expect(entryToDraft(entry)).toEqual({ waist: '82.5', 'biceps:left': '38' });
  });
});