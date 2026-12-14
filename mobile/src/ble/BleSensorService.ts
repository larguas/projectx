/**
 * Service Bluetooth — connexion DIRECTE aux capteurs EMG/IMU depuis le
 * téléphone (la différence majeure avec le frontend web, qui passe par le
 * module PC).
 *
 * Rôle (équivalent du `DeviceManager` + `SensorAdapter` du module PC) :
 * - vérifier l'état du Bluetooth et demander les permissions ;
 * - scanner les capteurs compatibles (par préfixe de nom diffusé) ;
 * - connecter un capteur (GATT central), découvrir les services ;
 * - s'abonner à la caractéristique de données (notify) ;
 * - parser chaque notification en échantillon (logique pure `sampleParser`) ;
 * - mesurer la fréquence d'échantillonnage réelle (fenêtre glissante) ;
 * - détecter les déconnexions et exposer des événements à l'UI.
 *
 * Le capteur n'expose ni compteur ni horodatage : les échantillons sont
 * horodatés à la réception (horloge client) — décision PROTOCOL.md §3.
 */

import { NativeModules } from 'react-native';

import {
  BleManager,
  State,
  type Characteristic,
  type Device,
  type Subscription,
} from 'react-native-ble-plx';

import {
  createQualityCounters,
  parseSample,
  recordParse,
  type QualityCounters,
} from './sampleParser';
import {
  findProfileByName,
  isStandardServiceUuid,
  type SensorProfile,
} from './profiles';

/**
 * Nom du module natif exposé par react-native-ble-plx (cf. `BleModule.js` :
 * `NativeModules.BlePlx`). Module tiers : présent uniquement dans un build de
 * développement, PAS dans Expo Go (qui n'embarque que les modules natifs
 * officiels d'Expo).
 */
const BLE_PLX_NATIVE_MODULE = 'BlePlx';

/** Présence d'un module natif (fonction pure, testable). */
export function hasNativeModule(modules: Record<string, unknown>, name: string): boolean {
  return modules[name] != null;
}

/**
 * Vrai si le module natif BLE est présent sur l'appareil (build de
 * développement). Faux dans Expo Go ou sans support Bluetooth : l'écran Live
 * dégrade alors gracieusement (message explicatif), car instancier
 * `BleManager` sans module natif ferait planter l'application.
 */
export function isBleAvailable(): boolean {
  return hasNativeModule(NativeModules, BLE_PLX_NATIVE_MODULE);
}

/** États du cycle de vie du service BLE. */
export type BleStatus =
  | 'idle' // Pas de scan, pas de connexion.
  | 'unsupported' // BLE indisponible sur l'appareil.
  | 'unauthorized' // Permission refusée.
  | 'poweredOff' // Bluetooth éteint.
  | 'scanning' // Recherche en cours.
  | 'connecting' // Connexion à un capteur.
  | 'connected' // Capteur connecté et en flux.
  | 'error'; // Erreur bloquante.

/** Capteur découvert pendant le scan. */
export interface DiscoveredSensor {
  /** Identifiant BLE (stable par hôte ; jamais une MAC). */
  id: string;
  /** Nom diffusé (ex. « MyoWareSensor1 »). */
  name: string;
  /** Nom RSSI du signal (qualité de la connexion). */
  rssi: number | null;
  /** Profil reconnu (null si inconnu — affiché quand même, en lecture seule). */
  profile: SensorProfile | null;
}

/** Événements émis par le service (abonnement par l'UI). */
export interface BleEvents {
  statusChanged: (status: BleStatus, message?: string) => void;
  sensorDiscovered: (sensor: DiscoveredSensor) => void;
  sample: (sample: { value: number; receivedAtMs: number }) => void;
  /** Fréquence d'échantillonnage mesurée (Hz), mise à jour périodiquement. */
  sampleRate: (hz: number) => void;
  disconnected: (reason: string) => void;
  error: (message: string) => void;
}

type Listener<K extends keyof BleEvents> = (...args: Parameters<BleEvents[K]>) => void;
/** Écouteur « effacé » pour le stockage générique (casts aux bornes). */
type AnyListener = (...args: never[]) => void;

/** Durée d'un scan (ms) — fenêtre fixe comme le module PC (5 s). */
const SCAN_DURATION_MS = 5000;

/** Fenêtre de mesure de fréquence (ms). */
const RATE_WINDOW_MS = 3000;

/**
 * Service singleton. Instancié paresseusement par `getBleService()` ;
 * `destroyBleService()` libère les ressources natives (tests, déconnexion).
 */
export class BleSensorService {
  private manager: BleManager;
  private status: BleStatus = 'idle';
  /** Écouteurs par événement (Map pour un typage simple ; casts aux bornes). */
  private listeners = new Map<keyof BleEvents, Set<AnyListener>>();

  private scanTimeout: ReturnType<typeof setTimeout> | null = null;
  /** Devices découverts lors du scan courant (id → device, pour connexion). */
  private scannedDevices = new Map<string, Device>();
  private connectedDevice: Device | null = null;
  private monitorSubscription: Subscription | null = null;
  private stateSubscription: Subscription | null = null;

  private counters: QualityCounters = createQualityCounters();
  private rateTimestamps: number[] = [];
  private rateTimer: ReturnType<typeof setInterval> | null = null;
  private measuredRateHz = 0;

  constructor() {
    this.manager = new BleManager();
    this.watchBluetoothState();
  }

  // ——— Abonnement aux événements ————————————————————————————————

  /** Abonne un écouteur ; retourne la fonction de désabonnement. */
  on<K extends keyof BleEvents>(event: K, listener: Listener<K>): () => void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(listener as unknown as AnyListener);
    return () => {
      set?.delete(listener as unknown as AnyListener);
    };
  }

  private emit<K extends keyof BleEvents>(event: K, ...args: Parameters<BleEvents[K]>): void {
    const set = this.listeners.get(event);
    if (!set) return;
    for (const listener of set) {
      (listener as unknown as Listener<K>)(...args);
    }
  }

  // ——— État du Bluetooth —————————————————————————————————————————

  private watchBluetoothState(): void {
    // `emitCurrentState: true` reçoit l'état courant immédiatement au montage.
    this.stateSubscription = this.manager.onStateChange((state) => {
      switch (state) {
        case State.PoweredOn:
          if (this.status === 'poweredOff' || this.status === 'unauthorized') {
            this.setStatus('idle');
          }
          break;
        case State.PoweredOff:
          this.setStatus('poweredOff');
          break;
        case State.Unauthorized:
          this.setStatus('unauthorized');
          break;
        case State.Unsupported:
          this.setStatus('unsupported');
          break;
        default:
          break;
      }
    }, true);
  }

  private setStatus(status: BleStatus, message?: string): void {
    if (this.status === status) return;
    this.status = status;
    this.emit('statusChanged', status, message);
  }

  /** État BLE courant (synchrone, pour l'UI au rendu initial). */
  getStatus(): BleStatus {
    return this.status;
  }

  /** Vrai si le Bluetooth est opérationnel. */
  async isPoweredOn(): Promise<boolean> {
    try {
      const state = await this.manager.state();
      return state === 'PoweredOn';
    } catch {
      return false;
    }
  }

  // ——— Scan ——————————————————————————————————————————————————————

  /**
   * Lance la recherche de capteurs compatibles (fenêtre `SCAN_DURATION_MS`).
   * Les capteurs sont filtrés par préfixe de nom diffusé (jamais par MAC).
   */
  async startScan(): Promise<void> {
    if (!(await this.isPoweredOn())) {
      this.setStatus('poweredOff');
      return;
    }
    this.setStatus('scanning');

    this.manager.startDeviceScan(
      null,
      { allowDuplicates: false },
      (error, device) => {
        if (error) {
          this.emit('error', error.message);
          this.setStatus('error', error.message);
          return;
        }
        if (!device?.name) return;
        const profile = findProfileByName(device.name);
        // On ne retient que les capteurs d'un profil connu, ou tous si aucun
        // profil ne correspond (mode exploratoire : le capteur inconnu reste
        // visible mais non connectable tant qu'aucun profil n'existe).
        if (!profile) return;
        // On conserve le device natif : la connexion exige l'objet découvert.
        this.scannedDevices.set(device.id, device);
        this.emit('sensorDiscovered', {
          id: device.id,
          name: device.name,
          rssi: device.rssi,
          profile,
        });
      },
    );

    if (this.scanTimeout) clearTimeout(this.scanTimeout);
    this.scanTimeout = setTimeout(() => {
      this.stopScan();
    }, SCAN_DURATION_MS);
  }

  /** Arrête le scan en cours. */
  stopScan(): void {
    if (this.scanTimeout) {
      clearTimeout(this.scanTimeout);
      this.scanTimeout = null;
    }
    try {
      this.manager.stopDeviceScan();
    } catch {
      // Déjà arrêté.
    }
    this.scannedDevices.clear();
    if (this.status === 'scanning') this.setStatus('idle');
  }

  // ——— Connexion ————————————————————————————————————————————————

  /**
   * Connecte un capteur découvert, découvre les services et s'abonne à la
   * caractéristique de données (notify). Émet `sample` pour chaque échantillon.
   */
  async connect(sensor: DiscoveredSensor): Promise<void> {
    const profile = sensor.profile;
    if (!profile) {
      this.emit('error', 'Profil capteur inconnu');
      return;
    }

    this.stopScan();
    this.setStatus('connecting');

    try {
      // La connexion exige le device natif découvert lors du scan courant.
      const device = this.scannedDevices.get(sensor.id);
      if (!device) {
        throw new Error('Capteur non découvert : relancez le scan');
      }
      await device.connect();
      await device.requestMTU(512).catch(() => {
        // MTU optionnel : certains capteurs ne le supportent pas.
      });
      await device.discoverAllServicesAndCharacteristics();

      const characteristic = await this.findDataCharacteristic(device, profile);
      if (!characteristic) {
        throw new Error('Caractéristique de données introuvable');
      }

      this.connectedDevice = device;
      this.counters = createQualityCounters();
      this.rateTimestamps = [];
      this.startRateMeasurement();

      this.monitorSubscription = characteristic.monitor((error, updated) => {
        if (error || !updated?.value) {
          this.emit('error', error?.message ?? 'Notification vide');
          return;
        }
        this.handleNotification(updated.value);
      });

      this.setStatus('connected');
      this.emit('sampleRate', 0);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Connexion impossible';
      this.setStatus('error', message);
      this.emit('error', message);
      await this.cleanupConnection();
    }
  }

  /**
   * Trouve la caractéristique de données : UUID documenté d'abord, repli sur
   * la première caractéristique NOTIFY/INDICATE d'un service non standard
   * (miroir de `pick_notify_characteristic()` du module PC).
   */
  private async findDataCharacteristic(
    device: Device,
    profile: SensorProfile,
  ): Promise<Characteristic | null> {
    const services = await device.services();

    // 1) Caractéristique documentée du profil.
    for (const service of services) {
      if (service.uuid.toLowerCase() === profile.serviceUuid.toLowerCase()) {
        const characteristics = await service.characteristics();
        const documented = characteristics.find(
          (c) => c.uuid.toLowerCase() === profile.dataCharacteristicUuid.toLowerCase(),
        );
        if (documented) return documented;
      }
    }

    // 2) Repli : première caractéristique notify/indicate d'un service non standard.
    for (const service of services) {
      if (isStandardServiceUuid(service.uuid)) continue;
      const characteristics = await service.characteristics();
      const notify = characteristics.find((c) => c.isNotifiable || c.isIndicatable);
      if (notify) return notify;
    }

    return null;
  }

  /** Traite une notification : parse l'échantillon et l'émet. */
  private handleNotification(base64Value: string): void {
    const payload = base64ToUint8Array(base64Value);
    const result = parseSample(payload);
    recordParse(result, this.counters);
    if (!result.ok) return;

    const now = Date.now();
    this.rateTimestamps.push(now);
    this.emit('sample', { value: result.value, receivedAtMs: now });
  }

  /** Mesure la fréquence réelle sur une fenêtre glissante (comme le module PC). */
  private startRateMeasurement(): void {
    if (this.rateTimer) clearInterval(this.rateTimer);
    this.rateTimer = setInterval(() => {
      const cutoff = Date.now() - RATE_WINDOW_MS;
      this.rateTimestamps = this.rateTimestamps.filter((t) => t >= cutoff);
      const spanMs = Math.min(RATE_WINDOW_MS, Date.now() - (this.rateTimestamps[0] ?? Date.now()));
      if (spanMs > 500 && this.rateTimestamps.length > 1) {
        this.measuredRateHz = Math.round((this.rateTimestamps.length / spanMs) * 1000);
        this.emit('sampleRate', this.measuredRateHz);
      }
    }, 1000);
  }

  /** Fréquence mesurée courante (Hz), 0 si inconnue. */
  getMeasuredRateHz(): number {
    return this.measuredRateHz;
  }

  /** Compteurs qualité du flux courant (diagnostic). */
  getQualityCounters(): QualityCounters {
    return { ...this.counters };
  }

  // ——— Déconnexion ——————————————————————————————————————————————

  /** Déconnecte proprement le capteur courant. */
  async disconnect(): Promise<void> {
    await this.cleanupConnection();
    this.setStatus('idle');
  }

  private async cleanupConnection(): Promise<void> {
    if (this.monitorSubscription) {
      this.monitorSubscription.remove();
      this.monitorSubscription = null;
    }
    if (this.rateTimer) {
      clearInterval(this.rateTimer);
      this.rateTimer = null;
    }
    if (this.connectedDevice) {
      try {
        await this.manager.cancelDeviceConnection(this.connectedDevice.id);
      } catch {
        // Déjà déconnecté.
      }
      this.connectedDevice = null;
    }
  }

  /** Libère toutes les ressources (tests, sortie de l'app). */
  destroy(): void {
    this.stopScan();
    void this.cleanupConnection();
    this.stateSubscription?.remove();
    this.stateSubscription = null;
    this.listeners = new Map();
    try {
      this.manager.destroy();
    } catch {
      // Déjà détruit.
    }
  }
}

// ——— Singleton ————————————————————————————————————————————————

let serviceInstance: BleSensorService | null = null;

/**
 * Retourne (et crée si besoin) le service BLE singleton.
 *
 * Précondition : `isBleAvailable()` (garde d'abord l'UI — voir l'écran Live).
 * Sans module natif (Expo Go), on lève une erreur explicite plutôt que de
 * laisser `new BleManager()` planter de façon cryptique.
 */
export function getBleService(): BleSensorService {
  if (!isBleAvailable()) {
    throw new Error(
      'BLE indisponible : module natif react-native-ble-plx absent (Expo Go ?). ' +
        'Un build de développement est requis pour l’acquisition capteur.',
    );
  }
  if (!serviceInstance) serviceInstance = new BleSensorService();
  return serviceInstance;
}

/** Détruit le service singleton (tests, rechargement à froid). */
export function destroyBleService(): void {
  serviceInstance?.destroy();
  serviceInstance = null;
}

/** Décode une valeur Base64 (notification BLE) en octets. */
function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}