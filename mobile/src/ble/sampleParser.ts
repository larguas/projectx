/**
 * Parseur de notifications BLE — logique pure (testée sans device).
 *
 * Miroir exact du parseur du module PC (`desktop/sensor-relay/src/ble.rs`,
 * `parse_notification()`) : le capteur MyoWare 2.0 émet une notification BLE
 * par échantillon, payload = un float ASCII (ex. `b"12.34"`). Pas de framing,
 * pas de compteur, pas de CRC.
 *
 * Règles (identiques au relais) :
 * - décodage UTF-8, trim des caractères de contrôle/espaces aux deux extrémités ;
 * - rejet si vide ou > 64 caractères ;
 * - rejet si la valeur n'est pas un float fini (NaN/Inf).
 */

/** Caractères trimés aux extrémités du payload (miroir de ble.rs). */
const TRIM_CHARS = new Set(['\x00', ' ', '\t', '\r', '\n', '\x0b', '\x0c']);

/** Longueur maximale d'un payload valide (miroir de ble.rs). */
export const MAX_PAYLOAD_LENGTH = 64;

/** Résultat du parseur : valeur ou cause de rejet (pour les compteurs qualité). */
export type ParseResult =
  | { ok: true; value: number }
  | { ok: false; reason: 'empty' | 'too_long' | 'not_finite' };

/**
 * Parse une notification BLE en un échantillon.
 *
 * @param payload Octets bruts de la notification (Uint8Array).
 */
export function parseSample(payload: Uint8Array): ParseResult {
  // Décodage UTF-8 lossy (les octets invalides deviennent U+FFFD puis sont
  // rejetés plus bas s'ils ne forment pas un float).
  const text = new TextDecoder('utf-8', { fatal: false }).decode(payload);

  // Trim des caractères de contrôle/espaces aux deux extrémités.
  let start = 0;
  let end = text.length;
  while (start < end && TRIM_CHARS.has(text[start] as string)) start += 1;
  while (end > start && TRIM_CHARS.has(text[end - 1] as string)) end -= 1;
  const trimmed = text.slice(start, end);

  if (trimmed.length === 0) return { ok: false, reason: 'empty' };
  if (trimmed.length > MAX_PAYLOAD_LENGTH) return { ok: false, reason: 'too_long' };

  const value = Number(trimmed);
  if (!Number.isFinite(value)) return { ok: false, reason: 'not_finite' };

  return { ok: true, value };
}

/**
 * Compteurs qualité d'un flux (miroir du `QualityReport` du module PC) :
 * frames reçues, échantillons valides, rejets par cause.
 */
export interface QualityCounters {
  frames: number;
  samples: number;
  rejectedEmpty: number;
  rejectedTooLong: number;
  rejectedNotFinite: number;
}

/** Crée des compteurs qualité initialisés à zéro. */
export function createQualityCounters(): QualityCounters {
  return {
    frames: 0,
    samples: 0,
    rejectedEmpty: 0,
    rejectedTooLong: 0,
    rejectedNotFinite: 0,
  };
}

/** Enregistre une notification parsée dans les compteurs qualité. */
export function recordParse(result: ParseResult, counters: QualityCounters): void {
  counters.frames += 1;
  if (result.ok) {
    counters.samples += 1;
    return;
  }
  switch (result.reason) {
    case 'empty':
      counters.rejectedEmpty += 1;
      break;
    case 'too_long':
      counters.rejectedTooLong += 1;
      break;
    case 'not_finite':
      counters.rejectedNotFinite += 1;
      break;
  }
}