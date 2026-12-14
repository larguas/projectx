/**
 * Tests du parseur de notifications BLE (logique pure).
 * Miroir des règles du relais PC (`desktop/sensor-relay/src/ble.rs`).
 */

import {
  createQualityCounters,
  MAX_PAYLOAD_LENGTH,
  parseSample,
  recordParse,
  type QualityCounters,
} from './sampleParser';

/** Encode une chaîne en octets UTF-8. */
function bytes(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

describe('parseSample', () => {
  it('parse un float ASCII simple', () => {
    expect(parseSample(bytes('12.34'))).toEqual({ ok: true, value: 12.34 });
  });

  it('parse un entier et un négatif', () => {
    expect(parseSample(bytes('-3'))).toEqual({ ok: true, value: -3 });
    expect(parseSample(bytes('0'))).toEqual({ ok: true, value: 0 });
  });

  it('accepte la notation exponentielle', () => {
    const result = parseSample(bytes('1.5e-3'));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value).toBeCloseTo(0.0015);
  });

  it('trie les caractères de contrôle et espaces aux extrémités', () => {
    expect(parseSample(bytes('\r\n12.34\x00'))).toEqual({ ok: true, value: 12.34 });
    expect(parseSample(bytes('  \t7.5\n'))).toEqual({ ok: true, value: 7.5 });
  });

  it('rejette un payload vide ou blanc', () => {
    expect(parseSample(bytes(''))).toEqual({ ok: false, reason: 'empty' });
    expect(parseSample(bytes('   '))).toEqual({ ok: false, reason: 'empty' });
    expect(parseSample(bytes('\x00\x0b\x0c'))).toEqual({ ok: false, reason: 'empty' });
  });

  it('rejette un payload trop long (> 64 caractères)', () => {
    const long = '1'.repeat(MAX_PAYLOAD_LENGTH + 1);
    expect(parseSample(bytes(long))).toEqual({ ok: false, reason: 'too_long' });
    // Exactement 64 caractères : valide (bornes incluses).
    expect(parseSample(bytes('1'.repeat(MAX_PAYLOAD_LENGTH))).ok).toBe(true);
  });

  it('rejette NaN et Inf', () => {
    expect(parseSample(bytes('NaN'))).toEqual({ ok: false, reason: 'not_finite' });
    expect(parseSample(bytes('Infinity'))).toEqual({ ok: false, reason: 'not_finite' });
    expect(parseSample(bytes('-Infinity'))).toEqual({ ok: false, reason: 'not_finite' });
  });

  it('rejette un texte non numérique', () => {
    expect(parseSample(bytes('hello'))).toEqual({ ok: false, reason: 'not_finite' });
    expect(parseSample(bytes('12abc'))).toEqual({ ok: false, reason: 'not_finite' });
  });
});

describe('compteurs qualité', () => {
  function counters(): QualityCounters {
    return createQualityCounters();
  }

  it('initialise tout à zéro', () => {
    expect(counters()).toEqual({
      frames: 0,
      samples: 0,
      rejectedEmpty: 0,
      rejectedTooLong: 0,
      rejectedNotFinite: 0,
    });
  });

  it('compte frames, samples et rejets par cause', () => {
    const c = counters();
    recordParse(parseSample(bytes('1.0')), c);
    recordParse(parseSample(bytes('')), c);
    recordParse(parseSample(bytes('1'.repeat(65))), c);
    recordParse(parseSample(bytes('NaN')), c);
    expect(c).toEqual({
      frames: 4,
      samples: 1,
      rejectedEmpty: 1,
      rejectedTooLong: 1,
      rejectedNotFinite: 1,
    });
  });
});