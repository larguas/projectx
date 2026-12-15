/**
 * Tests de la logique pure des lignes de canaux (F09) : lignes vides et
 * pré-remplies (passerelle de géométrie), détection des champs détaillés,
 * validation client, conversion en entrées API et validation du nom.
 */

import type { components } from '@/api/schema';

import {
  buildChannelInputs,
  channelHasDetailedFields,
  channelRowFrom,
  emptyChannelRow,
  validateChannelRows,
  validateSetupName,
} from './setupForm';

type SetupChannel = components['schemas']['SetupChannel'];

/** Fabrique un canal existant (champs optionnels en surcharge). */
function makeChannel(
  overrides: Partial<SetupChannel> & { channel_id: number; muscle_id?: string },
): SetupChannel {
  const { muscle_id, ...rest } = overrides;
  return {
    id: 'chan-1',
    device: null,
    muscle: { id: muscle_id ?? 'muscle-1', name: 'Biceps' } as SetupChannel['muscle'],
    side: 'na',
    position_x: null,
    position_y: null,
    body_view: null,
    position_note: '',
    inter_electrode_distance_mm: null,
    skin_prep_done: null,
    photo: null,
    ...rest,
  };
}

describe('emptyChannelRow', () => {
  it('donne une ligne par défaut (côté na, canal 1, tout vide)', () => {
    const row = emptyChannelRow();
    expect(row.device).toBe('');
    expect(row.channel_id).toBe('1');
    expect(row.muscle).toBe('');
    expect(row.side).toBe('na');
    expect(row.position_x).toBeNull();
    expect(row.position_note).toBe('');
    expect(row.skin_prep_done).toBe(false);
  });

  it('génère des clés uniques', () => {
    expect(emptyChannelRow().key).not.toBe(emptyChannelRow().key);
  });
});

describe('channelRowFrom', () => {
  it('pré-remplit depuis un canal existant (références → ids, nombres → chaînes)', () => {
    const channel = makeChannel({
      channel_id: 3,
      device: { id: 'dev-1', name: 'Ceinture' } as unknown as SetupChannel['device'],
      side: 'left',
      position_x: 0.5,
      position_y: 0.25,
      body_view: 'front',
      position_note: 'note',
      inter_electrode_distance_mm: 20,
      skin_prep_done: true,
    });
    const row = channelRowFrom(channel);
    expect(row.device).toBe('dev-1');
    expect(row.channel_id).toBe('3');
    expect(row.muscle).toBe('muscle-1');
    expect(row.side).toBe('left');
    expect(row.position_note).toBe('note');
    expect(row.inter_electrode_distance_mm).toBe('20');
    expect(row.skin_prep_done).toBe(true);
  });

  it('conserve la géométrie de passerelle (éditeur web non écrasé)', () => {
    const row = channelRowFrom(
      makeChannel({ channel_id: 1, position_x: 0.4, position_y: 0.6, body_view: 'back' }),
    );
    expect(row.position_x).toBe(0.4);
    expect(row.position_y).toBe(0.6);
    expect(row.body_view).toBe('back');
  });

  it('normalise les champs absents en défauts', () => {
    const row = channelRowFrom(makeChannel({ channel_id: 1 }));
    expect(row.device).toBe('');
    expect(row.inter_electrode_distance_mm).toBe('');
    expect(row.skin_prep_done).toBe(false);
  });
});

describe('channelHasDetailedFields', () => {
  it('faux si tous les champs détaillés sont vides', () => {
    expect(channelHasDetailedFields(makeChannel({ channel_id: 1 }))).toBe(false);
  });

  it.each([
    ['note', { position_note: 'ici' }],
    ['distance', { inter_electrode_distance_mm: 20 }],
    ['préparation cutanée', { skin_prep_done: true }],
  ])('vrai si %s renseigné', (_label, overrides) => {
    expect(channelHasDetailedFields(makeChannel({ channel_id: 1, ...overrides }))).toBe(true);
  });

  it('ignore la géométrie (disponible au niveau simple)', () => {
    expect(
      channelHasDetailedFields(
        makeChannel({ channel_id: 1, position_x: 0.5, body_view: 'front' }),
      ),
    ).toBe(false);
  });
});

describe('validateChannelRows', () => {
  it('valide une ligne complète', () => {
    const rows = [
      { ...emptyChannelRow(), muscle: 'muscle-1', channel_id: '1' },
    ];
    expect(validateChannelRows(rows)).toEqual({});
  });

  it('exige un muscle', () => {
    const errors = validateChannelRows([emptyChannelRow()]);
    const row = Object.values(errors)[0];
    expect(row?.muscle).toBe('settings.setups.errors.channelMuscleRequired');
  });

  it('exige un numéro de canal entier ≥ 1', () => {
    const rows = [{ ...emptyChannelRow(), muscle: 'm', channel_id: '0' }];
    const errors = validateChannelRows(rows);
    expect(Object.values(errors)[0]?.channel_id).toBe(
      'settings.setups.errors.channelIdInvalid',
    );
  });

  it('détecte les doublons (même capteur, même canal)', () => {
    const base = emptyChannelRow();
    const errors = validateChannelRows([
      { ...base, key: 'a', muscle: 'm1', device: 'dev-1', channel_id: '2' },
      { ...base, key: 'b', muscle: 'm2', device: 'dev-1', channel_id: '2' },
    ]);
    expect(errors.a).toBeUndefined();
    expect(errors.b?.channel_id).toBe('settings.setups.errors.channelDuplicate');
  });

  it('le même canal sur des capteurs différents est autorisé', () => {
    const base = emptyChannelRow();
    const errors = validateChannelRows([
      { ...base, key: 'a', muscle: 'm1', device: '', channel_id: '2' },
      { ...base, key: 'b', muscle: 'm2', device: 'dev-1', channel_id: '2' },
    ]);
    expect(errors).toEqual({});
  });

  it('refuse une distance non positive', () => {
    const rows = [{ ...emptyChannelRow(), muscle: 'm', inter_electrode_distance_mm: '-3' }];
    const errors = validateChannelRows(rows);
    expect(Object.values(errors)[0]?.inter_electrode_distance_mm).toBe(
      'settings.setups.errors.distanceInvalid',
    );
  });

  it('tolère une distance vide (champ optionnel)', () => {
    const rows = [{ ...emptyChannelRow(), muscle: 'm', inter_electrode_distance_mm: '' }];
    expect(validateChannelRows(rows)).toEqual({});
  });
});

describe('buildChannelInputs', () => {
  it('convertit en entrées API en mode simple (champs détaillés normalisés)', () => {
    const rows = [
      {
        ...emptyChannelRow(),
        device: 'dev-1',
        channel_id: '2',
        muscle: 'muscle-1',
        side: 'left' as const,
        position_note: 'ignorée',
        inter_electrode_distance_mm: '20',
        skin_prep_done: true,
      },
    ];
    expect(buildChannelInputs(rows, false)).toEqual([
      {
        device: 'dev-1',
        channel_id: 2,
        muscle: 'muscle-1',
        side: 'left',
        position_x: null,
        position_y: null,
        body_view: null,
        position_note: '',
        inter_electrode_distance_mm: null,
        skin_prep_done: null,
      },
    ]);
  });

  it('conserve les champs détaillés et la géométrie en mode détaillé', () => {
    const rows = [
      {
        ...emptyChannelRow(),
        device: '',
        channel_id: '1',
        muscle: 'muscle-1',
        side: 'na' as const,
        position_x: 0.4,
        position_y: 0.6,
        body_view: 'back' as const,
        position_note: '  note  ',
        inter_electrode_distance_mm: '20',
        skin_prep_done: true,
      },
    ];
    expect(buildChannelInputs(rows, true)).toEqual([
      {
        device: null,
        channel_id: 1,
        muscle: 'muscle-1',
        side: 'na',
        position_x: 0.4,
        position_y: 0.6,
        body_view: 'back',
        position_note: 'note',
        inter_electrode_distance_mm: 20,
        skin_prep_done: true,
      },
    ]);
  });
});

describe('validateSetupName', () => {
  it('accepte un nom normal (trim toléré)', () => {
    expect(validateSetupName('  Biceps haut  ')).toBeNull();
  });

  it('refuse un nom vide ou en whitespace', () => {
    expect(validateSetupName('')).toBe('settings.setups.errors.nameRequired');
    expect(validateSetupName('   ')).toBe('settings.setups.errors.nameRequired');
  });

  it('refuse plus de 200 caractères', () => {
    expect(validateSetupName('a'.repeat(201))).toBe('settings.setups.errors.nameInvalid');
    expect(validateSetupName('a'.repeat(200))).toBeNull();
  });
});
