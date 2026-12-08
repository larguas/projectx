import { http, HttpResponse } from 'msw'

import type { components } from '@/api/schema'
import { TEST_API_ORIGIN } from '@/test/api-origin'
import { server } from '@/test/server'

type Schemas = components['schemas']

/** Identifiants des données de démo (vrai backend) — cohérence avec l'e2e. */
export const ATHLETE_ID = 'aa7e4d13-e2e3-4120-b839-9f19863cb8d8'
export const SETUP_ID = '85420d48-93b0-4d33-8d3a-9652ff9cdf15'
export const DEVICE_ID = 'b4c256b0-3319-4f8c-88f8-e2f2c5db1ada'
export const BICEPS_ID = 'a8a62e85-efe4-4921-9949-9491fe0ce57a'
export const TRICEPS_ID = 'bb2f1c3e-9d4a-4c5b-8e6f-0a1b2c3d4e5f'

export const ATHLETE_REF: Schemas['SetupsAthleteReference'] = { id: ATHLETE_ID, sport: 'Rugby' }

export const BICEPS: Schemas['MuscleReference'] = {
  id: BICEPS_ID,
  code: 'biceps_brachii',
  name: 'Biceps brachial',
}
export const TRICEPS: Schemas['MuscleReference'] = {
  id: TRICEPS_ID,
  code: 'triceps_brachii',
  name: 'Triceps brachial',
}

const DEVICE_MODEL_REF: Schemas['DeviceModelReference'] = {
  id: '11111111-2222-4333-8444-555555555555',
  manufacturer: 'Démo EMG',
  name: 'Prototype v1',
}

export const DEVICE_REF: Schemas['DeviceReference'] = {
  id: DEVICE_ID,
  name: 'Capteur de démo',
  device_model: DEVICE_MODEL_REF,
}

let channelSeq = 0

/** Canal de placement (simple par défaut) ; `device` null = sans capteur précis. */
export function makeChannel(
  overrides: Partial<Schemas['SetupChannel']> = {},
): Schemas['SetupChannel'] {
  channelSeq += 1
  return {
    id: `0f9c0000-0000-4000-8000-${String(channelSeq).padStart(12, '0')}`,
    // Dans le schéma `device` est typé non-nul mais vaut `null` à l'exécution
    // pour un canal sans capteur précis (à corriger côté backend) — d'où le cast.
    device: null as unknown as Schemas['DeviceReference'],
    channel_id: channelSeq,
    muscle: BICEPS,
    side: 'left',
    // Géométrie du placement visuel (F09) : null par défaut (saisie classique).
    position_x: null,
    position_y: null,
    body_view: null,
    position_note: '',
    inter_electrode_distance_mm: null,
    skin_prep_done: null,
    photo: null,
    ...overrides,
  }
}

let setupSeq = 0

/**
 * Placement en version courante (v1, non utilisé, éditable). Dans le schéma
 * `parent` est typé non-nul mais vaut `null` en v1 à l'exécution (à corriger
 * côté backend) — d'où le cast.
 */
export function makeSetup(overrides: Partial<Schemas['SensorSetup']> = {}): Schemas['SensorSetup'] {
  setupSeq += 1
  return {
    id: `8f9d0000-0000-4000-8000-${String(setupSeq).padStart(12, '0')}`,
    athlete: ATHLETE_REF,
    name: 'Placement démo',
    version: 1,
    parent: null as unknown as string,
    placement_inherited_from_parent: false,
    detail_level: 'simple',
    is_current: true,
    is_used: false,
    notes: '',
    channels: [],
    editable: true,
    used_at: null,
    created_at: '2026-11-10T09:00:00Z',
    updated_at: '2026-11-10T09:00:00Z',
    ...overrides,
  }
}

let calibrationSeq = 0

/** Calibration MVC applicable (le cas courant du module PC). */
export function makeCalibration(
  overrides: Partial<Schemas['Calibration']> = {},
): Schemas['Calibration'] {
  calibrationSeq += 1
  const channel = makeChannel()
  return {
    id: `c41b0000-0000-4000-8000-${String(calibrationSeq).padStart(12, '0')}`,
    athlete: ATHLETE_REF,
    setup: { id: SETUP_ID, name: 'Placement démo', version: 1 },
    setup_channel: {
      id: channel.id,
      channel_id: channel.channel_id,
      side: channel.side,
      muscle: channel.muscle,
    },
    type: 'mvc',
    values: { mvc_rms: 42.5 },
    algorithm_version: '1.0',
    valid_from: '2026-11-12T10:00:00Z',
    valid_until: null,
    invalidated_at: null,
    invalidation_reason: '',
    applicable: true,
    created_at: '2026-11-12T10:05:00Z',
    updated_at: '2026-11-12T10:05:00Z',
    ...overrides,
  }
}

/** Guide de placement du biceps (celui qui existe dans les données de démo). */
export function makeGuide(
  overrides: Partial<Schemas['PlacementGuide']> = {},
): Schemas['PlacementGuide'] {
  return {
    id: 'g1de0000-0000-4000-8000-000000000001',
    muscle: BICEPS,
    title: 'Pose du biceps brachial',
    instructions: 'Électrodes sur le ventre du muscle, perpendiculairement aux fibres.',
    reference: 'Recommandations SENIAM (2013)',
    image: null,
    ...overrides,
  }
}

/** Capteur complet (liste `GET /devices/` de l'éditeur de canaux). */
export function makeDevice(overrides: Partial<Schemas['Device']> = {}): Schemas['Device'] {
  return {
    id: DEVICE_ID,
    owner_email: 'athlete@demo.local',
    device_model: {
      ...DEVICE_MODEL_REF,
      temporary: false,
      protocol_version: 1,
      connection_types: ['ble'],
      capabilities: {},
    },
    serial_number: 'EMG-DEMO-0001',
    name: 'Capteur de démo',
    firmware_version: '1.4.2',
    status: 'active',
    last_seen_at: null,
    calibration_defaults: null,
    created_at: '2026-11-16T08:00:00Z',
    updated_at: '2026-11-16T08:00:00Z',
    connected: true,
    battery_level: null,
    acquisition: null,
    ...overrides,
  }
}

/** Page paginée (forme commune des listes du backend). */
export function paginated<T>(results: T[], next: string | null = null) {
  return { count: results.length, next, previous: null, results }
}

const O = TEST_API_ORIGIN

/** Catalogue musculaire partagé (F08) : deux muscles d'un même groupe. */
export function mockMuscleCatalog() {
  const group = {
    id: 'gr00p000-0000-4000-8000-000000000001',
    code: 'arm',
    name: 'Bras',
    body_region: 'upper_limb',
  }
  const biceps = {
    id: BICEPS_ID,
    code: 'biceps_brachii',
    name: 'Biceps brachial',
    latin_name: 'M. biceps brachii',
    muscle_group: group,
    region: 'face antérieure du bras',
    side_relevant: true,
  }
  const triceps = {
    id: TRICEPS_ID,
    code: 'triceps_brachii',
    name: 'Triceps brachial',
    latin_name: 'M. triceps brachii',
    muscle_group: group,
    region: 'face postérieure du bras',
    side_relevant: true,
  }
  server.use(
    http.get(`${O}/api/v1/muscles/`, () => HttpResponse.json(paginated([biceps, triceps]))),
    http.get(`${O}/api/v1/muscle-groups/`, () => HttpResponse.json(paginated([group]))),
  )
}

/** Capteurs visibles (première page) pour les sélecteurs de l'éditeur de canaux. */
export function mockDevices(devices: Schemas['Device'][] = [makeDevice()]) {
  server.use(http.get(`${O}/api/v1/devices/`, () => HttpResponse.json(paginated(devices))))
}

/** Listes partagées (sportifs autorisés + partages) pour la résolution du sportif cible. */
export function mockTargetAthlete(athletes: object[], grants: object[] = []) {
  server.use(
    http.get(`${O}/api/v1/athletes/`, () => HttpResponse.json(paginated(athletes))),
    http.get(`${O}/api/v1/access-grants/`, () => HttpResponse.json(paginated(grants))),
  )
}
