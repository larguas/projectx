import { api, toApiError } from '@/api/client';
import type { components } from '@/api/schema';

/**
 * Provisionnement d'une séance d'acquisition LIVE (miroir de la logique du
 * module PC `desktop/sensor-relay/src/prep.rs`, adaptée au client mobile).
 *
 * Contraintes backend vérifiées (apps/measurements/services.py) :
 * - l'ingestion exige que le `device_id` du bloc soit RATTACHÉ à la séance ;
 * - le `channel_id` du bloc doit être DÉCLARÉ pour le couple (device, data_type) ;
 * - la séance doit être au statut `recording` (démarrage via POST …/start/).
 *
 * D'où le flux : résoudre le modèle du capteur → rattacher un Device →
 * créer la séance avec un canal déclaré (muscle requis) → démarrer.
 *
 * Principe « jamais inventé » (P08) : aucun numéro de série n'est inventé ;
 * le capteur MyoWare (sans série) est rattaché via un modèle TEMPORAIRE.
 */

type DeviceModel = components['schemas']['DeviceModel'];
type Device = components['schemas']['Device'];
type Muscle = components['schemas']['Muscle'];
type SessionDetail = components['schemas']['SessionDetail'];

/** Code du modèle MyoWare 2.0 dans le catalogue backend (voir ble.rs MODEL_CODE). */
export const MYOWARE_MODEL_CODE = 'myoware_2_0';

/** Erreur de provisionnement (message lisible pour l'UI). */
export class ProvisionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ProvisionError';
  }
}

/** Normalise une clé de comparaison (minuscules, sans séparateurs). */
function normalizeKey(value: string): string {
  return value.toLowerCase().replace(/[\s_-]+/g, '');
}

/** Vrai si le modèle correspond au code (id ou nom, normalisés). */
function modelMatches(code: string, model: DeviceModel): boolean {
  const normalized = normalizeKey(code);
  const candidates = [model.id, model.name];
  return candidates.some(
    (c) => c === code || normalizeKey(c) === normalized,
  );
}

/**
 * Résout le modèle du catalogue backend correspondant à un code (ex.
 * `myoware_2_0`). Retourne `null` si absent (P08 — rien n'est inventé).
 */
export async function resolveDeviceModelByCode(code: string): Promise<DeviceModel | null> {
  let page = 1;
  for (;;) {
    const { data, error, response } = await api.GET('/api/v1/device-models/', {
      params: { query: { page, page_size: 100 } },
    });
    if (error) throw toApiError(response.status, error);
    for (const model of data?.results ?? []) {
      if (modelMatches(code, model)) return model;
    }
    if (!data?.next) break;
    page += 1;
    if (page > 10) break;
  }
  return null;
}

/**
 * Rattache un capteur SANS série à un Device backend via un modèle temporaire :
 * recherche un Device existant (même modèle + même nom, sans série) et le
 * réutilise, sinon en crée un (`{name, device_model}`, aucune série inventée).
 */
export async function linkTemporaryDevice(
  name: string,
  deviceModelId: string,
): Promise<Device> {
  let page = 1;
  for (;;) {
    const { data, error, response } = await api.GET('/api/v1/devices/', {
      params: { query: { page, page_size: 100 } },
    });
    if (error) throw toApiError(response.status, error);
    for (const device of data?.results ?? []) {
      const sameName = device.name === name;
      const noSerial = device.serial_number === null;
      const sameModel = device.device_model?.id === deviceModelId;
      if (sameName && noSerial && sameModel) return device;
    }
    if (!data?.next) break;
    page += 1;
    if (page > 10) break;
  }

  // Création du Device (modèle temporaire → pas de série). Le contrat généré
  // exige `serial_number` / `firmware_version` (défauts '' côté backend) : on
  // envoie la chaîne vide — jamais de série inventée (P08). Le backend
  // normalise '' → null pour un modèle marqué `temporary`.
  const { data, error } = await api.POST('/api/v1/devices/', {
    body: {
      name,
      device_model: deviceModelId,
      serial_number: '',
      firmware_version: '',
    },
  });
  if (error || !data) {
    throw new ProvisionError(
      "Impossible d'enregistrer le capteur au backend (modèle temporaire introuvable ?).",
    );
  }
  return data;
}

/** Liste le catalogue des muscles (pour le choix du canal). */
export async function listMuscles(): Promise<Muscle[]> {
  const { data, error, response } = await api.GET('/api/v1/muscles/', {
    params: { query: { page_size: 100 } },
  });
  if (error) throw toApiError(response.status, error);
  return data?.results ?? [];
}

/** Paramètres de création + démarrage d'une séance live. */
export interface CreateLiveSessionParams {
  athleteId: string;
  deviceId: string;
  muscleId: string;
  /**
   * Côté du canal — choisi explicitement à la feuille de démarrage : les
   * canaux sont verrouillés au démarrage (409 ensuite) et le détail mobile
   * est en lecture seule, une valeur par défaut invisible serait figée.
   */
  side: components['schemas']['SideEnum'];
  dataType: components['schemas']['DataTypeEnum'];
  units: string;
  channelId?: number;
  exerciseId?: string;
  notes?: string;
}

/**
 * Crée une séance (`source: mobile`) avec un canal déclaré pour le capteur,
 * puis la démarre (statut `recording`, requis par l'ingestion).
 */
export async function createAndStartLiveSession(
  params: CreateLiveSessionParams,
): Promise<SessionDetail> {
  const channelId = params.channelId ?? 1;

  const { data: session, error, response } = await api.POST('/api/v1/sessions/', {
    body: {
      athlete: params.athleteId,
      session_type: 'training',
      source: 'mobile',
      protocol_version: 1,
      notes: params.notes ?? '',
      exercise: params.exerciseId ?? null,
      channels: [
        {
          device: params.deviceId,
          channel_id: channelId,
          muscle: params.muscleId,
          side: params.side,
          data_type: params.dataType,
          units: params.units,
        },
      ],
    },
  });
  if (error || !session) throw toApiError(response.status, error);

  // Démarrage : l'ingestion exige le statut `recording`.
  const { data: started, error: startError, response: startResponse } = await api.POST(
    '/api/v1/sessions/{id}/start/',
    { params: { path: { id: session.id } } },
  );
  if (startError || !started) throw toApiError(startResponse.status, startError);

  return started;
}

/**
 * Provisionne un capteur BLE connecté pour l'acquisition : résout le modèle,
 * rattache un Device temporaire. Retourne le Device backend.
 */
export async function provisionSensor(name: string): Promise<Device> {
  const model = await resolveDeviceModelByCode(MYOWARE_MODEL_CODE);
  if (!model) {
    throw new ProvisionError(
      "Le modèle « MyoWare 2.0 » n'est pas présent dans le catalogue du backend. " +
        "Ajoutez-le (modèle temporaire) pour enregistrer des séances.",
    );
  }
  return linkTemporaryDevice(name, model.id);
}

// ——— Cycle de vie de la séance (backend) ————————————————————————

/** Met une séance en pause côté backend (`POST …/pause/`). */
export async function pauseSession(sessionId: string): Promise<void> {
  const { error, response } = await api.POST('/api/v1/sessions/{id}/pause/', {
    params: { path: { id: sessionId } },
  });
  if (error) throw toApiError(response.status, error);
}

/** Reprend une séance en pause côté backend (`POST …/resume/`). */
export async function resumeSession(sessionId: string): Promise<void> {
  const { error, response } = await api.POST('/api/v1/sessions/{id}/resume/', {
    params: { path: { id: sessionId } },
  });
  if (error) throw toApiError(response.status, error);
}

/**
 * Termine une séance côté backend (`POST …/complete/`). À appeler APRÈS
 * vidage de la file d'envoi : l'ingestion n'accepte que des séances
 * `recording`, la terminaison passe donc en dernier.
 */
export async function completeSession(sessionId: string): Promise<void> {
  const { error, response } = await api.POST('/api/v1/sessions/{id}/complete/', {
    params: { path: { id: sessionId } },
  });
  if (error) throw toApiError(response.status, error);
}