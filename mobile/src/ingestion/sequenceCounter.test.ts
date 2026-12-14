/**
 * Tests du compteur de séquence par flux (logique pure).
 */

import { SequenceCounter } from './sequenceCounter';

describe('SequenceCounter', () => {
  it('commence à 0 et incrémente par flux', () => {
    const counter = new SequenceCounter();
    expect(counter.next('dev-1', 'emg_raw')).toBe(0);
    expect(counter.next('dev-1', 'emg_raw')).toBe(1);
    expect(counter.next('dev-1', 'emg_raw')).toBe(2);
  });

  it('les flux différents sont indépendants', () => {
    const counter = new SequenceCounter();
    expect(counter.next('dev-1', 'emg_raw')).toBe(0);
    expect(counter.next('dev-2', 'emg_raw')).toBe(0);
    expect(counter.next('dev-1', 'imu_accel')).toBe(0);
    expect(counter.next('dev-1', 'emg_raw')).toBe(1);
  });

  it('peek renvoie la dernière séquence émise (-1 si aucune)', () => {
    const counter = new SequenceCounter();
    expect(counter.peek('dev-1', 'emg_raw')).toBe(-1);
    counter.next('dev-1', 'emg_raw');
    counter.next('dev-1', 'emg_raw');
    expect(counter.peek('dev-1', 'emg_raw')).toBe(1);
    expect(counter.peek('dev-2', 'emg_raw')).toBe(-1);
  });

  it('resume reprend après la dernière séquence persistée', () => {
    const counter = new SequenceCounter();
    counter.resume('dev-1', 'emg_raw', 41);
    expect(counter.peek('dev-1', 'emg_raw')).toBe(41);
    expect(counter.next('dev-1', 'emg_raw')).toBe(42);
  });

  it('reset réinitialise tous les flux', () => {
    const counter = new SequenceCounter();
    counter.next('dev-1', 'emg_raw');
    counter.next('dev-2', 'imu_accel');
    counter.reset();
    expect(counter.peek('dev-1', 'emg_raw')).toBe(-1);
    expect(counter.peek('dev-2', 'imu_accel')).toBe(-1);
    expect(counter.next('dev-1', 'emg_raw')).toBe(0);
  });
});