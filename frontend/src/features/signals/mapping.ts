/**
 * F12 — Conversion de la réponse typée du client généré vers les modèles
 * d'affichage de `types.ts`.
 *
 * La réponse de `GET /sessions/{id}/signals/` est typée dans le schéma généré
 * (`SessionSignals`) : il n'y a plus de parsing défensif champ par champ, la
 * forme snake_case → camelCase suffit. Deux points du contrat sont traités
 * explicitement (le reste passe tel quel) :
 * - `channel: null` — flux IMU sans numéro de canal de séance : conservée telle
 *   quelle dans le modèle d'affichage ;
 * - les points `null` dans `min`/`max` — point non fini (jamais de `NaN` en
 *   sortie API) : convertis en `NaN`, qui casse le tracé uPlot sans décaler
 *   l'alignement avec `times`.
 */

import type { components } from '@/api/schema'

import type { SessionSignals, SignalChannelSeries, SignalStream } from './types'

type Schemas = components['schemas']

/** Point non fini (contrat : `null` en sortie API) → `NaN` (non tracé). */
function finiteOrNaN(value: number | null): number {
  return value === null ? Number.NaN : value
}

/** Un canal décimé (snake_case généré → camelCase d'affichage). */
function toChannelSeries(raw: Schemas['SessionSignalChannel']): SignalChannelSeries {
  return {
    channel: raw.channel,
    label: raw.label,
    startS: raw.start_s,
    endS: raw.end_s,
    nPoints: raw.n_points,
    // Copies : muter le modèle (ou la réponse) ne se voit pas de l'autre côté.
    times: [...raw.times],
    min: raw.min.map(finiteOrNaN),
    max: raw.max.map(finiteOrNaN),
  }
}

/** Un flux (appareil + type de donnée). */
function toStream(raw: Schemas['SessionSignalStream']): SignalStream {
  return {
    deviceId: raw.device_id,
    dataType: raw.data_type,
    sampleRate: raw.sample_rate,
    // Contrat : `units` nullable — chaîne vide dans le modèle d'affichage.
    units: raw.units ?? '',
    channels: raw.channels.map(toChannelSeries),
  }
}

/** Convertit la réponse typée du client généré en `SessionSignals`. */
export function toSessionSignals(raw: Schemas['SessionSignals']): SessionSignals {
  return {
    sessionId: raw.session_id,
    streams: raw.streams.map(toStream),
  }
}
