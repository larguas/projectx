/**
 * F10 (mobile) — logique pure du formulaire de création manuelle de séance.
 *
 * Miroir de `SessionCreateDialog` du frontend : une séance de calibration
 * exige un placement ET un type de calibration (règle croisée du sérialiseur
 * backend — 400 sinon) ; sans placement, les canaux sont déclarés à la main
 * (appareil + muscle requis, numéro de canal ≥ 1). Exercice et plan sont
 * mutuellement exclusifs côté UI (choisir l'un vide l'autre — confort, pas de
 * contrainte backend).
 *
 * La validation renvoie des clés i18n (sous `sessions.create.errors`) :
 * l'écran traduit via `t(issue.key)`.
 */

import type { components } from '@/api/schema';

type SessionCreateRequest = components['schemas']['SessionCreateRequest'];
type ChannelInput = components['schemas']['SessionChannelInputRequest'];

/** Côté d'un canal (miroir du backend `SideEnum`). */
export type ChannelSide = 'left' | 'right' | 'na';

/** Types de donnée proposés (miroir du sélecteur frontend — 4 options). */
export const CHANNEL_DATA_TYPES = ['emg_raw', 'emg_envelope', 'imu_accel', 'imu_gyro'] as const;
export type ChannelDataType = (typeof CHANNEL_DATA_TYPES)[number];

/** Type de calibration (miroir du backend `CalibrationTypeEnum`). */
export type CalibrationType = 'mvc' | 'rest_baseline';

/** Ligne de canal en cours de saisie (brouillon UI). */
export interface ChannelRowDraft {
  /** Identifiant UI stable (la ligne n'est pas encore une ressource). */
  key: string;
  device: string | null;
  channel_id: string;
  muscle: string | null;
  side: ChannelSide;
  data_type: ChannelDataType;
  units: string;
}

let rowSeq = 0;

/** Identifiant UI unique pour une nouvelle ligne de canal. */
export function nextRowKey(): string {
  rowSeq += 1;
  return `channel-row-${rowSeq}`;
}

/** Brouillon complet du formulaire de création. */
export interface CreateSessionDraft {
  sessionType: 'training' | 'calibration' | 'test';
  setupId: string | null;
  calibrationType: CalibrationType | null;
  exerciseId: string | null;
  workoutId: string | null;
  notes: string;
  channels: ChannelRowDraft[];
}

/** Problème de formulaire : clé de champ + clé i18n (sous `sessions.create.errors`). */
export interface CreateIssue {
  field: string;
  key: string;
}

/** Nouvelle ligne vide : côté `na`, type EMG brut (défauts du backend). */
export function emptyChannelRow(key: string): ChannelRowDraft {
  return {
    key,
    device: null,
    channel_id: '1',
    muscle: null,
    side: 'na',
    data_type: 'emg_raw',
    units: '',
  };
}

/**
 * Validation : règle croisée calibration ↔ placement + canaux (uniquement si
 * pas de placement — avec un placement, les canaux sont copiés par le backend
 * et une déclaration manuelle serait refusée en 400).
 */
export function validateCreateSession(draft: CreateSessionDraft): CreateIssue[] {
  const issues: CreateIssue[] = [];

  if (draft.sessionType === 'calibration') {
    if (draft.setupId === null) {
      issues.push({ field: 'setup', key: 'sessions.create.errors.setupRequired' });
    }
    if (draft.calibrationType === null) {
      issues.push({
        field: 'calibration_type',
        key: 'sessions.create.errors.calibrationTypeRequired',
      });
    }
  }

  if (draft.setupId === null) {
    draft.channels.forEach((row, index) => {
      const prefix = `channel_${index}`;
      if (row.device === null) {
        issues.push({
          field: `${prefix}_device`,
          key: 'sessions.create.errors.channelDeviceRequired',
        });
      }
      if (row.muscle === null) {
        issues.push({
          field: `${prefix}_muscle`,
          key: 'sessions.create.errors.channelMuscleRequired',
        });
      }
      const channelId = Number(row.channel_id);
      if (!Number.isInteger(channelId) || channelId < 1) {
        issues.push({
          field: `${prefix}_channel_id`,
          key: 'sessions.create.errors.channelInvalid',
        });
      }
    });
  }

  return issues;
}

/**
 * Construit le payload `POST /api/v1/sessions/`.
 *
 * `source: 'mobile'` (création depuis l'app — le frontend web envoie 'pc') ;
 * `protocol_version: 1` (défaut backend, envoyé explicitement comme le
 * frontend) ; `channels` uniquement sans placement ET avec au moins une ligne.
 */
export function buildCreatePayload(draft: CreateSessionDraft, athleteId: string): SessionCreateRequest {
  const channels: ChannelInput[] | undefined =
    draft.setupId === null && draft.channels.length > 0
      ? draft.channels.map((row) => ({
          device: row.device as string,
          channel_id: Number(row.channel_id),
          muscle: row.muscle as string,
          side: row.side,
          data_type: row.data_type,
          units: row.units.trim(),
        }))
      : undefined;

  return {
    athlete: athleteId,
    session_type: draft.sessionType,
    setup: draft.setupId,
    calibration_type: draft.sessionType === 'calibration' ? draft.calibrationType : null,
    exercise: draft.exerciseId,
    workout: draft.workoutId,
    notes: draft.notes.trim(),
    source: 'mobile',
    protocol_version: 1,
    ...(channels === undefined ? {} : { channels }),
  };
}