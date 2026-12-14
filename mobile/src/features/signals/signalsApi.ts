/**
 * API des signaux décimés (F12 simplifiée) — portage mobile de
 * `frontend/src/features/signals/signalsApi.ts` + `mapping.ts`.
 *
 * `GET /sessions/{id}/signals/` : séries décimées min/max par bucket, bornes
 * en secondes (`start`/`end`), `max_points` plafonné par les settings backend.
 * Erreur stable : 409 `session_not_completed` (séance créée/annulée/échouée).
 *
 * Mapping : snake_case → camelCase ; les points `null` de `min`/`max` (jamais
 * de `NaN` en sortie API) deviennent `NaN`, ce qui casse le tracé sans
 * décaler l'alignement avec `times`.
 */

import { useQuery } from '@tanstack/react-query';

import { api, ApiError, toApiError } from '@/api/client';
import { queryKeys } from '@/api/queryKeys';
import type { components } from '@/api/schema';

import type { SessionSignals, SignalChannelSeries, SignalStream } from './types';

type Schemas = components['schemas'];

type ApiResult<TData> = { data?: TData; error?: unknown; response: Response };

/** Point non fini (contrat : `null` en sortie API) → `NaN` (non tracé). */
function finiteOrNaN(value: number | null): number {
  return value === null ? Number.NaN : value;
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
  };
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
  };
}

/** Convertit la réponse typée du client généré en `SessionSignals`. */
export function toSessionSignals(raw: Schemas['SessionSignals']): SessionSignals {
  return {
    sessionId: raw.session_id,
    streams: raw.streams.map(toStream),
  };
}

/** Séries décimées d'une séance (toute la séance par défaut). */
export async function getSignals(sessionId: string): Promise<SessionSignals> {
  let result: ApiResult<Schemas['SessionSignals']>;
  try {
    result = await api.GET('/api/v1/sessions/{id}/signals/', {
      params: { path: { id: sessionId } },
    });
  } catch {
    throw ApiError.network();
  }
  if (!result.response.ok || result.data === undefined) {
    throw toApiError(result.response.status, result.error);
  }
  return toSessionSignals(result.data);
}

/**
 * Hook TanStack Query des signaux décimés. Erreurs stables gérées par
 * l'appelant : 409 `session_not_completed`, 404 séance inconnue.
 */
export function useSignals(sessionId: string) {
  return useQuery({
    queryKey: queryKeys.sessionSignals(sessionId, {}),
    queryFn: () => getSignals(sessionId),
    enabled: Boolean(sessionId),
  });
}