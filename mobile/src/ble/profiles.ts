/**
 * Profils de capteurs — constantes BLE par modèle (architecture « profile-driven »
 * reprise du module PC : un nouveau capteur = un nouveau profil, rien d'autre).
 *
 * Source des valeurs : `desktop/sensor-relay/src/ble.rs` (constantes vérifiées
 * sur matériel réel le 2026-12-04) et `documentation/acquisition-protocol/SENSOR_FINDINGS.md`.
 */

import type { BlockDataType } from '@/ingestion/types';

/** Services BLE standard à ignorer lors de la recherche de caractéristique. */
export const STANDARD_SERVICES = ['1800', '1801'] as const;

/** UUID du service Device Information (lecture best-effort, absent du MyoWare). */
export const DEVICE_INFORMATION_SERVICE = '0000180a-0000-1000-8000-00805f9b34fb';

/** Profil du capteur MyoWare 2.0 Wireless Shield (SparkFun DEV-23387). */
export interface SensorProfile {
  /** Identifiant stable du profil (clé de persistance). */
  id: string;
  /** Nom lisible (affiché dans l'UI). */
  name: string;
  /** Fabricant. */
  manufacturer: string;
  /**
   * Préfixe du nom BLE diffusé pour la découverte. Le MyoWare diffuse
   * « MyoWareSensor1 », « MyoWareSensor2 »… — on filtre par préfixe, jamais
   * par MAC (les identifiants CoreBluetooth sont par-hôte).
   */
  namePrefix: string;
  /** Service GATT du capteur (EC3AF789-… côté MyoWare). */
  serviceUuid: string;
  /**
   * Caractéristique de données (notify). Si absente du device, repli :
   * première caractéristique NOTIFY/INDICATE d'un service non standard.
   */
  dataCharacteristicUuid: string;
  /** Type de signal émis par le flux principal. */
  dataType: BlockDataType;
  /** Identifiant du canal principal. */
  channelId: string;
  /** Unité des échantillons. */
  units: string;
  /**
   * Fréquence d'échantillonnage déclarée (Hz). Valeur MESURÉE sur le MyoWare
   * (~331 Hz, fenêtre 10–45 s) — jamais inventée. Sert de valeur par défaut ;
   * la fréquence réelle est mesurée à l'exécution.
   */
  nominalSampleRateHz: number;
  /** Le capteur expose-t-il un service Batterie ? (MyoWare : non.) */
  hasBatteryService: boolean;
}

/** MyoWare 2.0 Wireless Shield — capteur de test actuel (voir SENSOR_FINDINGS). */
export const MYOWARE_PROFILE: SensorProfile = {
  id: 'myoware-2.0',
  name: 'MyoWare 2.0',
  manufacturer: 'SparkFun / MyoWare',
  namePrefix: 'MyoWare',
  serviceUuid: 'ec3af789-2154-49f4-a9fc-bc6c88e9e930',
  dataCharacteristicUuid: 'f3a56edf-8f1e-4533-93bf-5601b2e91308',
  dataType: 'emg_raw',
  channelId: 'ch_01',
  units: 'mV',
  nominalSampleRateHz: 331,
  hasBatteryService: false,
};

/** Registre des profils connus (étendre ici pour un nouveau capteur). */
export const SENSOR_PROFILES: readonly SensorProfile[] = [MYOWARE_PROFILE];

/** Trouve le profil correspondant à un nom BLE diffusé (préfixe). */
export function findProfileByName(advertisingName: string): SensorProfile | null {
  for (const profile of SENSOR_PROFILES) {
    if (advertisingName.startsWith(profile.namePrefix)) return profile;
  }
  return null;
}

/** Vrai si l'UUID correspond à un service standard (Generic Access/GATT). */
export function isStandardServiceUuid(uuid: string): boolean {
  const lower = uuid.toLowerCase();
  return STANDARD_SERVICES.some((standard) => lower.includes(standard));
}