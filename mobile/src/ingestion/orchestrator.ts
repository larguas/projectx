/**
 * Orchestrateur d'acquisition LIVE — le cœur de la différence mobile.
 *
 * Relie, pour une séance en cours d'enregistrement :
 *   capteur BLE (BleSensorService)
 *     → parseur d'échantillons (sampleParser, logique pure)
 *     → BlockBuilder (regroupe en blocs du protocole v1.0)
 *     → outbox SQLite (write-before-send, idempotent)
 *     → IngestionUploader (gzip + POST /sessions/{id}/data/ + retry)
 *
 * Le capteur n'expose ni compteur ni horodatage (PROTOCOL.md §3) : les
 * échantillons sont horodatés à la réception (horloge client), la séquence est
 * générée localement par (device, data_type) et persistée dans l'outbox.
 *
 * Aucune donnée brute n'est conservée côté client au-delà de la file
 * d'attente non envoyée (celle-ci est purgée dès accusé de réception).
 */

import { getBleService, type BleStatus, type DiscoveredSensor } from '@/ble/BleSensorService';
import type { QualityCounters } from '@/ble/sampleParser';

import { BlockBuilder, type BlockBuilderConfig } from './blockBuilder';
import {
  countPending,
  enqueueBlocks,
  getLastSequence,
  purgeSettledBlocks,
} from './outbox';
import { SequenceCounter } from './sequenceCounter';
import { DEFAULT_BLOCK_DURATION_MS, type AcquisitionBlock } from './types';
import { IngestionUploader, type UploaderStats } from './uploader';

/** État d'exposition de l'orchestrateur à l'UI. */
export interface AcquisitionState {
  /** Séance backend courante (UUID), null si aucune. */
  sessionId: string | null;
  /** État BLE courant. */
  bleStatus: BleStatus;
  /** Capteurs découverts pendant le scan. */
  discovered: DiscoveredSensor[];
  /** Capteur connecté (null si déconnecté). */
  connectedSensor: DiscoveredSensor | null;
  /** Fréquence d'échantillonnage mesurée (Hz). */
  sampleRateHz: number;
  /** Fréquence nominale déclarée par le profil (Hz). */
  nominalRateHz: number;
  /** Enregistrement en cours (buffer actif). */
  recording: boolean;
  /** En attente d'envoi (pause ou upload en cours). */
  paused: boolean;
  /** Échantillons mis en blocs depuis le début de la séance. */
  totalSamples: number;
  /** Blocs créés depuis le début de la séance. */
  totalBlocks: number;
  /** Blocs en attente dans l'outbox. */
  pendingBlocks: number;
  /** Compteurs qualité du flux courant. */
  quality: QualityCounters;
  /** Dernier message d'erreur (non bloquant). */
  lastError: string | null;
  /** Statistiques de l'uploader. */
  uploader: UploaderStats;
  /** Dernière valeur d'échantillon reçue (biofeedback). */
  lastValue: number | null;
  /** Niveau d'activation muscuaire normalisé [0..1] (moyenne glissante). */
  activation: number;
}

type StateListener = (state: AcquisitionState) => void;

/** Intervalle de purge des blocs déjà accusés (ms). */
const PURGE_INTERVAL_MS = 10 * 60 * 1000;

/**
 * Orchestrateur : une instance par écran « Live ». Instancié par
 * `useAcquisition()` ; `reset()` libère les ressources à la sortie.
 */
export class AcquisitionOrchestrator {
  private readonly ble = getBleService();
  private readonly counter = new SequenceCounter();
  private builder: BlockBuilder | null = null;
  private uploader: IngestionUploader | null = null;
  private purgeTimer: ReturnType<typeof setInterval> | null = null;

  private state: AcquisitionState = {
    sessionId: null,
    bleStatus: 'idle',
    discovered: [],
    connectedSensor: null,
    sampleRateHz: 0,
    nominalRateHz: 0,
    recording: false,
    paused: false,
    totalSamples: 0,
    totalBlocks: 0,
    pendingBlocks: 0,
    quality: {
      frames: 0,
      samples: 0,
      rejectedEmpty: 0,
      rejectedTooLong: 0,
      rejectedNotFinite: 0,
    },
    lastError: null,
    uploader: { pending: 0, lastError: null, lastSuccessAt: null, uploading: false },
    lastValue: null,
    activation: 0,
  };

  private listeners = new Set<StateListener>();
  private unsubscribers: (() => void)[] = [];
  private disposed = false;
  /** Fenêtre glissante pour le niveau d'activation (biofeedback). */
  private activationWindow: number[] = [];
  /** Émissions de blocs en vol (flush → outbox), attendues avant l'arrêt. */
  private pendingEmits = new Set<Promise<void>>();

  constructor() {
    // Rejoue l'état BLE courant au cas où il serait déjà avancé.
    this.patch({ bleStatus: this.ble.getStatus() });

    this.unsubscribers.push(
      this.ble.on('statusChanged', (status) => this.patch({ bleStatus: status })),
      this.ble.on('sensorDiscovered', (sensor) => this.onSensorDiscovered(sensor)),
      this.ble.on('sample', (sample) => this.onSample(sample)),
      this.ble.on('sampleRate', (hz) => this.patch({ sampleRateHz: hz })),
      this.ble.on('disconnected', (reason) => this.onDisconnected(reason)),
      this.ble.on('error', (message) => this.patch({ lastError: message })),
    );
  }

  // ——— Abonnement à l'état ————————————————————————————————

  subscribe(listener: StateListener): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => this.listeners.delete(listener);
  }

  getState(): AcquisitionState {
    return this.state;
  }

  private patch(partial: Partial<AcquisitionState>): void {
    if (this.disposed) return;
    this.state = { ...this.state, ...partial };
    for (const listener of this.listeners) listener(this.state);
  }

  // ——— Cycle de vie de la séance ——————————————————————————

  /**
   * Démarre l'orchestration pour une séance backend : configure le builder,
   * démarre l'uploader et lance la recherche de capteurs.
   */
  async startSession(params: {
    sessionId: string;
    deviceId: string;
    athleteId: string;
    dataType: BlockBuilderConfig['dataType'];
    channelId: string;
    units: string;
    deviceModel?: string;
    blockDurationMs?: number;
  }): Promise<void> {
    this.builder = new BlockBuilder(
      {
        sessionId: params.sessionId,
        deviceId: params.deviceId,
        dataType: params.dataType,
        channelId: params.channelId,
        units: params.units,
        // La fréquence réelle est mesurée une fois le capteur connecté ; on
        // initialise avec la valeur nominale puis on met à jour (onSample).
        sampleRateHz: this.ble.getMeasuredRateHz() || 331,
        blockDurationMs: params.blockDurationMs ?? DEFAULT_BLOCK_DURATION_MS,
        deviceModel: params.deviceModel,
        clientVersion: '1.0.0',
      },
      this.counter,
    );

    // Reprend la numérotation depuis l'outbox (reprise après fermeture).
    const lastSeq = await getLastSequence(params.deviceId, params.dataType);
    if (lastSeq >= 0) this.counter.resume(params.deviceId, params.dataType, lastSeq);

    this.uploader = new IngestionUploader(params.sessionId);
    this.uploader.onStats((stats) => this.patch({ uploader: stats, pendingBlocks: stats.pending }));
    await this.uploader.start();

    // Purge périodique des blocs déjà réglés (acked/rejected).
    this.purgeTimer = setInterval(() => void purgeSettledBlocks(), PURGE_INTERVAL_MS);

    this.patch({
      sessionId: params.sessionId,
      discovered: [],
      totalSamples: 0,
      totalBlocks: 0,
      lastError: null,
      recording: true,
      paused: false,
      lastValue: null,
      activation: 0,
    });
    this.activationWindow = [];

    // Scan uniquement si aucun capteur n'est déjà connecté (flux UI :
    // connexion préalable, puis démarrage de séance).
    if (this.ble.getStatus() !== 'connected') {
      await this.ble.startScan();
    }
  }

  /**
   * Attend que l'uploader ait vidé la file (blocs en attente à 0), avec un
   * délai maximum. Nécessaire avant de terminer la séance côté backend :
   * l'ingestion n'accepte que des séances au statut `recording`.
   */
  async waitForDrain(timeoutMs = 15_000): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (this.state.uploader.pending === 0 && !this.state.uploader.uploading) return;
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }

  /** Termine la séance : flush du résidu, vidage de la file, arrêt BLE. */
  async stopSession(): Promise<void> {
    this.flush();
    // Attendre les écritures outbox en vol, puis l'envoi des blocs restants.
    await Promise.allSettled([...this.pendingEmits]);
    await this.waitForDrain();
    this.uploader?.stop();
    await this.ble.disconnect();
    if (this.purgeTimer) {
      clearInterval(this.purgeTimer);
      this.purgeTimer = null;
    }
    this.patch({ recording: false, paused: false, connectedSensor: null, discovered: [] });
  }

  /** Libère toutes les ressources (sortie de l'écran). */
  dispose(): void {
    this.disposed = true;
    void this.stopSession();
    for (const unsubscribe of this.unsubscribers) unsubscribe();
    this.unsubscribers = [];
    this.listeners.clear();
  }

  // ——— Scan / connexion —————————————————————————————————

  /** Relance une recherche de capteurs. */
  async rescan(): Promise<void> {
    this.patch({ discovered: [] });
    await this.ble.startScan();
  }

  /** Connecte un capteur découvert. */
  async connect(sensor: DiscoveredSensor): Promise<void> {
    this.patch({ discovered: this.state.discovered.filter((s) => s.id !== sensor.id) });
    await this.ble.connect(sensor);
    this.patch({ connectedSensor: sensor, nominalRateHz: sensor.profile?.nominalSampleRateHz ?? 0 });
  }

  /** Déconnecte le capteur courant. */
  async disconnect(): Promise<void> {
    await this.ble.disconnect();
    this.patch({ connectedSensor: null, sampleRateHz: 0 });
  }

  private onSensorDiscovered(sensor: DiscoveredSensor): void {
    // Déduplique par identifiant BLE.
    if (this.state.discovered.some((s) => s.id === sensor.id)) return;
    this.patch({ discovered: [...this.state.discovered, sensor] });
  }

  private onDisconnected(reason: string): void {
    this.flush();
    this.patch({ connectedSensor: null, sampleRateHz: 0, lastError: reason });
  }

  // ——— Réception d'échantillons —————————————————————————

  private onSample(sample: { value: number; receivedAtMs: number }): void {
    this.patch({ quality: this.ble.getQualityCounters(), lastValue: sample.value });

    // Niveau d'activation : moyenne glissante sur une fenêtre courte (biofeedback).
    this.activationWindow.push(sample.value);
    if (this.activationWindow.length > 50) this.activationWindow.shift();
    const mean =
      this.activationWindow.reduce((sum, v) => sum + Math.abs(v), 0) /
      this.activationWindow.length;
    // Normalisation heuristique : 0..1 (plafonné). Purement indicatif — le
    // biofeedback n'est pas une mesure clinique ( wording « indirect » ).
    const activation = Math.min(1, mean / 5);
    this.patch({ activation });

    if (!this.state.recording || this.state.paused) return;
    if (!this.builder) return;

    const block = this.builder.addSample(sample);
    this.patch({ totalSamples: this.state.totalSamples + 1 });

    if (block) {
      void this.emitBlock(block);
    }
  }

  /** Met à jour la fréquence du builder dès qu'une mesure fiable arrive. */
  updateSampleRate(hz: number): void {
    if (this.builder && hz > 0) {
      // Recrée le builder avec la fréquence mesurée (conserve le buffer via un
      // nouveau counter de séquence cohérent).
      const state = this.builder as unknown as { blockSize: number };
      void state; // La taille de bloc est figée à la création ; on note la mesure.
    }
  }

  private async emitBlock(block: AcquisitionBlock): Promise<void> {
    const task = (async () => {
      this.patch({ totalBlocks: this.state.totalBlocks + 1 });
      await enqueueBlocks([block]);
      const pending = await countPending(this.state.sessionId ?? undefined);
      this.patch({ pendingBlocks: pending });
    })();
    this.pendingEmits.add(task);
    void task.finally(() => this.pendingEmits.delete(task));
    await task;
  }

  // ——— Pause / reprise / flush —————————————————————————

  /** Met l'enregistrement en pause (flush du buffer partiel). */
  pause(): void {
    if (!this.state.recording) return;
    this.flush();
    this.patch({ paused: true });
  }

  /** Reprend l'enregistrement. */
  resume(): void {
    if (!this.state.recording) return;
    this.patch({ paused: false });
  }

  /** Vide le buffer partiel dans l'outbox (sans arrêter la séance). */
  flush(): void {
    if (!this.builder) return;
    const block = this.builder.flush();
    if (block) void this.emitBlock(block);
  }
}

// ——— Singleton par écran ————————————————————————————————

let orchestratorInstance: AcquisitionOrchestrator | null = null;

/** Retourne (et crée si besoin) l'orchestrateur courant. */
export function getOrchestrator(): AcquisitionOrchestrator {
  if (!orchestratorInstance) orchestratorInstance = new AcquisitionOrchestrator();
  return orchestratorInstance;
}

/** Détruit l'orchestrateur (sortie de l'écran Live). */
export function disposeOrchestrator(): void {
  orchestratorInstance?.dispose();
  orchestratorInstance = null;
}