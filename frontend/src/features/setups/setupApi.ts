import { api, ApiError, toApiError } from '@/api/client'
import type { components } from '@/api/schema'

type RawPaginatedSensorSetupList = components['schemas']['PaginatedSensorSetupList']
type RawPaginatedSetupChannelList = components['schemas']['PaginatedSetupChannelList']

export type SensorSetup = components['schemas']['SensorSetup']
export type SetupChannel = components['schemas']['SetupChannel']
export type SetupComparison = components['schemas']['SetupComparison']
export type DetailLevel = components['schemas']['DetailLevelEnum']
export type Side = components['schemas']['SideEnum']

export type PaginatedSensorSetupList = RawPaginatedSensorSetupList

/** Corps de création d'un setup (`CreateSetupSerializer`) : `athlete` est requis. */
export interface CreateSetupInput {
  name: string
  athlete: string
  notes?: string
}

/** Corps de mise à jour partielle (`UpdateSetupSerializer`) : seuls `name`/`notes`. */
export interface UpdateSetupInput {
  name?: string
  notes?: string
}

/**
 * Une entrée du remplacement des canaux (`SetupChannelInputSerializer`).
 * `photo` est un `File` côté client (multipart uniquement) ; les champs
 * détaillés sont optionnels — leur absence fait un canal « simple ».
 */
export interface SetupChannelInput {
  device?: string | null
  channel_id: number
  muscle: string
  side: Side
  position_note?: string
  inter_electrode_distance_mm?: number | null
  skin_prep_done?: boolean | null
  photo?: File | null
}

type ApiResult<TData> = { data?: TData; error?: unknown; response: Response }

/** Appelle un endpoint et renvoie les données typées (même convention que `exerciseApi`). */
async function call<TData>(fn: () => Promise<ApiResult<TData>>): Promise<TData> {
  let result: ApiResult<TData>
  try {
    result = await fn()
  } catch {
    throw ApiError.network()
  }
  if (result.error !== undefined) throw toApiError(result.response.status, result.error)
  return result.data as TData
}

/** Versions courantes des setups d'un sportif (`GET /athletes/{id}/setups/current/`). */
export function listCurrentSetups(
  athleteId: string,
  page: number,
): Promise<PaginatedSensorSetupList> {
  return call(() =>
    api.GET('/api/v1/athletes/{athlete_pk}/setups/current/', {
      params: { path: { athlete_pk: athleteId }, query: { page } },
    }),
  )
}

/** Détail d'une version de setup (`GET /setups/{id}/`), canaux inclus. */
export function getSetup(id: string): Promise<SensorSetup> {
  return call(() => api.GET('/api/v1/setups/{id}/', { params: { path: { id } } }))
}

/** Création d'un setup pour un sportif (`POST /setups/`) : identité `(athlete, name, version)`. */
export function createSetup(input: CreateSetupInput): Promise<SensorSetup> {
  return call(() =>
    // Le schéma OpenAPI ne déclare pas le corps de création (à corriger côté
    // backend) : on passe le JSON réel via un cast explicite.
    api.POST('/api/v1/setups/', {
      body: {
        name: input.name,
        athlete: input.athlete,
        ...(input.notes !== undefined ? { notes: input.notes } : {}),
      } as never,
    }),
  )
}

/** Mise à jour partielle `name`/`notes` (`PATCH /setups/{id}/`) — refusé si figé (409). */
export function updateSetup(id: string, input: UpdateSetupInput): Promise<SensorSetup> {
  return call(() =>
    // Idem : corps non déclaré dans le schéma OpenAPI.
    api.PATCH('/api/v1/setups/{id}/', { params: { path: { id } }, body: input as never }),
  )
}

/** Suppression (`DELETE /setups/{id}/`) — refusé si utilisé ou s'il a des versions enfants. */
export function deleteSetup(id: string): Promise<void> {
  return call(() => api.DELETE('/api/v1/setups/{id}/', { params: { path: { id } } }))
}

/**
 * Formulaire multipart du remplacement de canaux : clés indexées
 * `channels[i][champ]` (seul format permettant l'upload des photos). Les
 * champs vides sont omis — le backend applique ses défauts (`side=na`, note
 * vide, etc.). Fonction pure : le contrat d'envoi est testé sans réseau.
 */
export function buildChannelsForm(channels: SetupChannelInput[]): FormData {
  const form = new FormData()
  channels.forEach((channel, index) => {
    const prefix = `channels[${index}]`
    if (channel.device !== undefined && channel.device !== null) {
      form.append(`${prefix}[device]`, channel.device)
    }
    form.append(`${prefix}[channel_id]`, String(channel.channel_id))
    form.append(`${prefix}[muscle]`, channel.muscle)
    form.append(`${prefix}[side]`, channel.side)
    if (channel.position_note) form.append(`${prefix}[position_note]`, channel.position_note)
    if (
      channel.inter_electrode_distance_mm !== undefined &&
      channel.inter_electrode_distance_mm !== null
    ) {
      form.append(
        `${prefix}[inter_electrode_distance_mm]`,
        String(channel.inter_electrode_distance_mm),
      )
    }
    if (channel.skin_prep_done !== undefined && channel.skin_prep_done !== null) {
      form.append(`${prefix}[skin_prep_done]`, String(channel.skin_prep_done))
    }
    if (channel.photo instanceof File) form.append(`${prefix}[photo]`, channel.photo)
  })
  return form
}

/**
 * Remplacement ATOMIQUE de la liste complète des canaux (`PUT /setups/{id}/channels/`).
 *
 * Deux formats d'envoi, convergents côté backend : JSON quand aucun canal ne
 * porte de photo, sinon multipart via `buildChannelsForm`. La réponse est
 * paginée ; on renvoie la liste des canaux.
 */
export async function replaceChannels(
  id: string,
  channels: SetupChannelInput[],
): Promise<SetupChannel[]> {
  const hasPhoto = channels.some((channel) => channel.photo instanceof File)

  if (!hasPhoto) {
    const page = await call(() =>
      api.PUT('/api/v1/setups/{id}/channels/', {
        params: { path: { id } },
        body: {
          channels: channels.map(({ photo: _photo, ...rest }) => ({
            device: rest.device ?? null,
            channel_id: rest.channel_id,
            muscle: rest.muscle,
            side: rest.side,
            position_note: rest.position_note ?? '',
            inter_electrode_distance_mm: rest.inter_electrode_distance_mm ?? null,
            skin_prep_done: rest.skin_prep_done ?? null,
          })),
        },
      }),
    )
    return page.results
  }

  const page = await call<RawPaginatedSetupChannelList>(() =>
    // Le schéma OpenAPI ne modélise pas le multipart (à corriger côté backend) :
    // openapi-fetch transmet tel quel un `FormData` en `multipart/form-data`.
    api.PUT('/api/v1/setups/{id}/channels/', {
      params: { path: { id } },
      body: buildChannelsForm(channels) as never,
    }),
  )
  return page.results
}

/**
 * Nouvelle version (`POST /setups/{id}/new-version/`) : copie complète du setup
 * (canaux, photos) ; `placement_unchanged` rattache les calibrations à la
 * nouvelle version. Fonctionne aussi sur un setup figé.
 */
export function createNewVersion(id: string, placement_unchanged: boolean): Promise<SensorSetup> {
  return call(() =>
    api.POST('/api/v1/setups/{id}/new-version/', {
      params: { path: { id } },
      body: { placement_unchanged },
    }),
  )
}

/** Comparabilité de deux setups (`GET /setups/compare/?a=&b=`) — niveau + raisons du backend. */
export function compareSetups(a: string, b: string): Promise<SetupComparison> {
  return call(() => api.GET('/api/v1/setups/compare/', { params: { query: { a, b } } }))
}

/** Plafond de sécurité : ne pas suivre `parent` indéfiniment si la donnée est corrompue. */
const MAX_LINEAGE_DEPTH = 50

/**
 * Lignée d'un setup (plus ancienne → plus récente) : il n'y a pas d'endpoint
 * dédié, on remonte la chaîne `parent` via le détail de chaque version. Le
 * champ est typé non-nul dans le schéma mais vaut `null` en v1 à l'exécution.
 */
export async function getSetupLineage(setupId: string): Promise<SensorSetup[]> {
  const chain: SensorSetup[] = []
  let cursor: string | null = setupId
  while (cursor !== null && chain.length < MAX_LINEAGE_DEPTH) {
    const version = await getSetup(cursor)
    chain.unshift(version)
    cursor = (version.parent as string | null) ?? null
  }
  return chain
}

/**
 * URL d'affichage d'une photo de placement : le backend renvoie un chemin
 * relatif (`setups/photos/…`) servi sous `/media/` (proxy Vite en dev).
 */
export function setupPhotoUrl(photo: string | null): string | null {
  return photo === null || photo === '' ? null : `/media/${photo.replace(/^\//, '')}`
}
