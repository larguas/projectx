import {
  buildCreatePayload,
  emptyChannelRow,
  validateCreateSession,
  type ChannelRowDraft,
  type CreateSessionDraft,
} from './sessionCreate';

/**
 * Tests de la logique pure de création manuelle de séance (F10 mobile) :
 * règle croisée calibration ↔ placement, validation des canaux déclarés à la
 * main (appareil/muscle requis, numéro ≥ 1), payload `source: 'mobile'`.
 */

const base: CreateSessionDraft = {
  sessionType: 'training',
  setupId: null,
  calibrationType: null,
  exerciseId: null,
  workoutId: null,
  notes: '',
  channels: [],
};

const validRow: ChannelRowDraft = {
  key: 'r1',
  device: 'device-uuid',
  channel_id: '2',
  muscle: 'muscle-uuid',
  side: 'left',
  data_type: 'emg_raw',
  units: 'µV',
};

describe('validateCreateSession', () => {
  it('accepte un entraînement sans canal', () => {
    expect(validateCreateSession(base)).toHaveLength(0);
  });

  it('exige placement + type pour une calibration', () => {
    const issues = validateCreateSession({
      ...base,
      sessionType: 'calibration',
      channels: [],
    });
    expect(issues).toEqual([
      { field: 'setup', key: 'sessions.create.errors.setupRequired' },
      { field: 'calibration_type', key: 'sessions.create.errors.calibrationTypeRequired' },
    ]);
  });

  it('n’exige ni placement ni type hors calibration', () => {
    expect(validateCreateSession({ ...base, sessionType: 'test' })).toHaveLength(0);
    expect(
      validateCreateSession({
        ...base,
        sessionType: 'calibration',
        setupId: 'setup-uuid',
        calibrationType: 'mvc',
      }),
    ).toHaveLength(0);
  });

  it('valide les canaux déclarés à la main (appareil + muscle + numéro ≥ 1)', () => {
    const issues = validateCreateSession({
      ...base,
      channels: [
        { ...validRow, device: null, muscle: null, channel_id: '0' },
        validRow,
      ],
    });
    expect(issues).toEqual([
      { field: 'channel_0_device', key: 'sessions.create.errors.channelDeviceRequired' },
      { field: 'channel_0_muscle', key: 'sessions.create.errors.channelMuscleRequired' },
      { field: 'channel_0_channel_id', key: 'sessions.create.errors.channelInvalid' },
    ]);
  });

  it('n’ignore pas la validation des canaux quand un placement est fourni', () => {
    // Avec un placement, les canaux sont copiés par le backend : le formulaire
    // ne les propose même pas — une ligne résiduelle ne doit pas bloquer.
    const issues = validateCreateSession({
      ...base,
      setupId: 'setup-uuid',
      channels: [{ ...validRow, device: null }],
    });
    expect(issues).toHaveLength(0);
  });

  it('refuse un numéro de canal non entier', () => {
    const issues = validateCreateSession({
      ...base,
      channels: [{ ...validRow, channel_id: 'abc' }],
    });
    expect(issues).toEqual([
      { field: 'channel_0_channel_id', key: 'sessions.create.errors.channelInvalid' },
    ]);
  });
});

describe('buildCreatePayload', () => {
  it('construit le payload sans canaux (training, source mobile)', () => {
    expect(buildCreatePayload(base, 'athlete-uuid')).toEqual({
      athlete: 'athlete-uuid',
      session_type: 'training',
      setup: null,
      calibration_type: null,
      exercise: null,
      workout: null,
      notes: '',
      source: 'mobile',
      protocol_version: 1,
    });
  });

  it('n’envoie PAS de canaux quand un placement est fourni', () => {
    const payload = buildCreatePayload(
      { ...base, setupId: 'setup-uuid', channels: [validRow] },
      'athlete-uuid',
    );
    expect(payload.channels).toBeUndefined();
  });

  it('normalise les canaux déclarés à la main (numéro numérique, notes trimées)', () => {
    const payload = buildCreatePayload(
      { ...base, channels: [{ ...validRow, units: '  µV  ' }], notes: '  note  ' },
      'athlete-uuid',
    );
    expect(payload.channels).toEqual([
      {
        device: 'device-uuid',
        channel_id: 2,
        muscle: 'muscle-uuid',
        side: 'left',
        data_type: 'emg_raw',
        units: 'µV',
      },
    ]);
    expect(payload.notes).toBe('note');
  });

  it('transmet le type de calibration uniquement pour une calibration', () => {
    const calibration = buildCreatePayload(
      { ...base, sessionType: 'calibration', setupId: 's', calibrationType: 'mvc' },
      'athlete-uuid',
    );
    expect(calibration.calibration_type).toBe('mvc');
    // Un type résiduel hors calibration est neutralisé.
    const training = buildCreatePayload(
      { ...base, calibrationType: 'mvc' },
      'athlete-uuid',
    );
    expect(training.calibration_type).toBeNull();
  });
});

describe('emptyChannelRow', () => {
  it('crée une ligne par défaut (côté na, EMG brut, canal 1)', () => {
    expect(emptyChannelRow('k')).toEqual({
      key: 'k',
      device: null,
      channel_id: '1',
      muscle: null,
      side: 'na',
      data_type: 'emg_raw',
      units: '',
    });
  });
});