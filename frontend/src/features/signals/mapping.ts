/**
 * F12 — Parsing défensif de la réponse backend (`GET /sessions/{id}/signals/`,
 * feature 09) vers les modèles d'affichage de `types.ts`.
 *
 * Le schéma généré type cet endpoint `{[key: string]: unknown}` : tout est lu
 * défensivement ici. Contrat F12 — jamais de crash, jamais de donnée inventée :
 * - un champ manquant/mauvais type retombe sur `null` (nombres) ou `''` (chaînes) ;
 * - les trois séries (`times`/`min`/`max`) ne gardent que des nombres finis et
 *   sont tronquées à la plus courte longueur (cohérence des buckets min/max) ;
 * - `n_points` est conservé s'il est un entier ≥ 0, sinon il retombe sur la
 *   longueur des séries tronquées ;
 * - les tableaux renvoyés sont des copies (aucune référence au JSON source).
 */

import type { SessionSignals, SignalChannelSeries, SignalStream } from './types'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function asNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

/** Numéro de canal : entier ≥ 0, sinon `null` (flux IMU ou champ absent). */
function asChannelId(value: unknown): number | null {
  const n = asNumber(value)
  return n !== null && Number.isInteger(n) && n >= 0 ? n : null
}

/** Entier ≥ 0, sinon `null`. */
function asNonNegativeInt(value: unknown): number | null {
  const n = asNumber(value)
  return n !== null && Number.isInteger(n) && n >= 0 ? n : null
}

/** Tableaux de nombres finis uniquement (NaN/Infinity/non-nombres écartés). */
function asFiniteNumbers(value: unknown): number[] {
  if (!Array.isArray(value)) return []
  return value.filter(
    (entry): entry is number => typeof entry === 'number' && Number.isFinite(entry),
  )
}

/** Une série de canal : les trois tableaux sont tronqués à la plus courte longueur. */
function parseChannel(raw: Record<string, unknown>): SignalChannelSeries {
  const times = asFiniteNumbers(raw.times)
  const min = asFiniteNumbers(raw.min)
  const max = asFiniteNumbers(raw.max)
  // Cohérence des buckets : on tronque les trois à la plus courte longueur.
  const length = Math.min(times.length, min.length, max.length)
  return {
    channel: asChannelId(raw.channel),
    label: asString(raw.label),
    startS: asNumber(raw.start_s),
    endS: asNumber(raw.end_s),
    nPoints: asNonNegativeInt(raw.n_points) ?? length,
    // `slice` renvoie des copies : muter le JSON source ne touche pas le modèle.
    times: times.slice(0, length),
    min: min.slice(0, length),
    max: max.slice(0, length),
  }
}

/** Un flux (appareil + type de donnée). */
function parseStream(raw: Record<string, unknown>): SignalStream {
  const channelsRaw = Array.isArray(raw.channels) ? raw.channels : []
  return {
    deviceId: asString(raw.device_id),
    // Un stream sans type est conservé (il sera ignoré en affichage) : on ne
    // jette jamais une donnée du backend.
    dataType: asString(raw.data_type),
    sampleRate: asNumber(raw.sample_rate),
    units: asString(raw.units),
    channels: channelsRaw.filter(isRecord).map(parseChannel),
  }
}

/** Convertit la réponse brute (non typée dans le schéma généré) en `SessionSignals`. */
export function toSessionSignals(raw: unknown): SessionSignals {
  if (!isRecord(raw)) return { sessionId: '', streams: [] }
  const streamsRaw = Array.isArray(raw.streams) ? raw.streams : []
  return {
    sessionId: asString(raw.session_id),
    streams: streamsRaw.filter(isRecord).map(parseStream),
  }
}
