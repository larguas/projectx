/**
 * Tests du builder de blocs (logique pure) — machine à blocs du protocole v1.0.
 */

import { BlockBuilder, type BlockBuilderConfig, type TimedSample } from './blockBuilder';
import { SequenceCounter } from './sequenceCounter';
import { PROTOCOL_VERSION } from './types';

/** Config de test : 331 Hz, blocs de 200 ms → 67 échantillons (miroir MyoWare). */
function makeConfig(overrides?: Partial<BlockBuilderConfig>): BlockBuilderConfig {
  return {
    sessionId: 'session-1',
    deviceId: 'device-1',
    dataType: 'emg_raw',
    channelId: 'ch-1',
    units: 'mV',
    sampleRateHz: 331,
    blockDurationMs: 200,
    deviceModel: 'myoware_2_0',
    clientVersion: '1.0.0',
    ...overrides,
  };
}

/** Échantillon horodaté (1 ms d'écart par index). */
function sample(index: number): TimedSample {
  return { value: index * 0.1, receivedAtMs: 1_000 + index };
}

describe('BlockBuilder', () => {
  it('calcule la taille de bloc : 331 Hz × 200 ms → 67 échantillons', () => {
    const builder = new BlockBuilder(makeConfig(), new SequenceCounter());
    expect(builder.blockSize).toBe(67);
  });

  it('arrondit la taille de bloc au supérieur (min 1)', () => {
    // 100 Hz × 150 ms = 15 exactement.
    const exact = new BlockBuilder(makeConfig({ sampleRateHz: 100, blockDurationMs: 150 }), new SequenceCounter());
    expect(exact.blockSize).toBe(15);
    // 10 Hz × 50 ms = 0,5 → 1.
    const tiny = new BlockBuilder(makeConfig({ sampleRateHz: 10, blockDurationMs: 50 }), new SequenceCounter());
    expect(tiny.blockSize).toBe(1);
  });

  it('n’émet rien tant que le buffer n’est pas plein', () => {
    const builder = new BlockBuilder(makeConfig(), new SequenceCounter());
    for (let i = 0; i < 66; i += 1) {
      expect(builder.addSample(sample(i))).toBeNull();
    }
    expect(builder.bufferedSamples).toBe(66);
  });

  it('émet un bloc complet avec la bonne forme', () => {
    const builder = new BlockBuilder(makeConfig(), new SequenceCounter());
    let block = null;
    for (let i = 0; i < 67; i += 1) {
      block = builder.addSample(sample(i));
    }
    expect(block).not.toBeNull();
    if (block === null) return;
    expect(block.protocol_version).toBe(PROTOCOL_VERSION);
    expect(block.session_id).toBe('session-1');
    expect(block.device_id).toBe('device-1');
    expect(block.sequence_number).toBe(0);
    expect(block.sample_rate).toBe(331);
    expect(block.data_type).toBe('emg_raw');
    expect(block.channels).toHaveLength(1);
    expect(block.channels[0]?.channel_id).toBe('ch-1');
    expect(block.channels[0]?.units).toBe('mV');
    expect(block.channels[0]?.samples).toHaveLength(67);
    expect(block.channels[0]?.samples[0]).toBe(0);
    expect(block.metadata?.source).toBe('mobile');
    expect(block.metadata?.connection_type).toBe('ble');
    expect(block.metadata?.device_model).toBe('myoware_2_0');
    // Horodatage = premier échantillon du bloc (ISO).
    expect(block.acquisition_timestamp).toBe(new Date(1_000).toISOString());
    expect(builder.bufferedSamples).toBe(0);
  });

  it('numérote les blocs consécutivement par flux', () => {
    const counter = new SequenceCounter();
    const builder = new BlockBuilder(makeConfig(), counter);
    const sequences: number[] = [];
    for (let i = 0; i < 67 * 3; i += 1) {
      const block = builder.addSample(sample(i));
      if (block !== null) sequences.push(block.sequence_number);
    }
    expect(sequences).toEqual([0, 1, 2]);
  });

  it('flush émet le résidu partiel puis plus rien', () => {
    const builder = new BlockBuilder(makeConfig(), new SequenceCounter());
    for (let i = 0; i < 10; i += 1) builder.addSample(sample(i));
    const partial = builder.flush();
    expect(partial).not.toBeNull();
    expect(partial?.channels[0]?.samples).toHaveLength(10);
    expect(partial?.sequence_number).toBe(0);
    expect(builder.flush()).toBeNull();
  });

  it('flush sur buffer vide → null', () => {
    const builder = new BlockBuilder(makeConfig(), new SequenceCounter());
    expect(builder.flush()).toBeNull();
  });

  it('discard vide le buffer sans émettre', () => {
    const builder = new BlockBuilder(makeConfig(), new SequenceCounter());
    for (let i = 0; i < 10; i += 1) builder.addSample(sample(i));
    builder.discard();
    expect(builder.bufferedSamples).toBe(0);
    expect(builder.flush()).toBeNull();
  });

  it('le premier échantillon d’un nouveau bloc réinitialise l’horodatage', () => {
    const builder = new BlockBuilder(makeConfig(), new SequenceCounter());
    for (let i = 0; i < 67; i += 1) builder.addSample(sample(i));
    const second = builder.addSample(sample(100));
    expect(second).toBeNull();
    const partial = builder.flush();
    expect(partial?.acquisition_timestamp).toBe(new Date(1_100).toISOString());
  });
});