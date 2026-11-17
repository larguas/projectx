import { api, ApiError, toApiError } from '@/api/client'
import type { components } from '@/api/schema'

type Device = components['schemas']['Device']
type DeviceModel = components['schemas']['DeviceModel']
type PaginatedDeviceList = components['schemas']['PaginatedDeviceList']
type PaginatedDeviceModelList = components['schemas']['PaginatedDeviceModelList']
type DeviceStatus = components['schemas']['DeviceStatusEnum']

/**
 * Corps d'enregistrement d'un capteur (`CreateDeviceSerializer`) : modèle du
 * catalogue (PK), numéro de série (max 100), nom et firmware optionnels. Le
 * client généré déclare `DeviceRequest` sans `device_model`/`serial_number`
 * (schéma obsolète — à corriger côté backend) ; la forme réelle est ici.
 */
export interface CreateDeviceInput {
  device_model: string
  serial_number: string
  name?: string
  firmware_version?: string
}

/** Corps de mise à jour partielle (`PatchedDeviceRequest`) : `serial_number` et modèle ne sont pas modifiables. */
export type UpdateDeviceInput = components['schemas']['PatchedDeviceRequest']

type ApiResult<TData> = { data?: TData; error?: unknown; response: Response }

/** Appelle un endpoint et renvoie les données typées (même convention que `authApi`). */
async function call<TData>(fn: () => Promise<ApiResult<TData>>): Promise<TData> {
  let result: ApiResult<TData>
  try {
    result = await fn()
  } catch {
    throw ApiError.network()
  }
  if (!result.response.ok || result.data === undefined) {
    throw toApiError(result.response.status, result.error)
  }
  return result.data
}

/** Appelle un endpoint sans corps de réponse (204). */
async function callVoid(fn: () => Promise<ApiResult<unknown>>): Promise<void> {
  let result: ApiResult<unknown>
  try {
    result = await fn()
  } catch {
    throw ApiError.network()
  }
  if (!result.response.ok) {
    throw toApiError(result.response.status, result.error)
  }
}

/** Capteurs visibles (propres + sportifs partagés avec `devices:read`) : liste paginée. */
export function listDevices(
  page = 1,
  filters?: { device_model?: string; status?: DeviceStatus },
): Promise<PaginatedDeviceList> {
  return call(() => api.GET('/api/v1/devices/', { params: { query: { page, ...filters } } }))
}

/**
 * Enregistre un capteur pour le compte courant (201). Erreurs stables :
 * `validation` (400), `conflict` (409, numéro de série déjà enregistré).
 */
export function createDevice(input: CreateDeviceInput): Promise<Device> {
  return call(() =>
    // Le client généré déclare `DeviceRequest` sans `device_model` ni
    // `serial_number` (schéma obsolète — à corriger côté backend) : on caste
    // pour transmettre le corps typé réel.
    api.POST('/api/v1/devices/', { body: input as never }),
  )
}

/** Détail d'un capteur. Erreurs stables : `not_found` (404), `forbidden` (403). */
export function getDevice(id: string): Promise<Device> {
  return call(() => api.GET('/api/v1/devices/{id}/', { params: { path: { id } } }))
}

/** Met à jour nom / firmware / défauts de calibration. Erreurs stables : `forbidden` (403), `not_found` (404). */
export function updateDevice(id: string, input: UpdateDeviceInput): Promise<Device> {
  return call(() => api.PATCH('/api/v1/devices/{id}/', { params: { path: { id } }, body: input }))
}

/** Désactivation logique (le capteur passe « retiré », aucune re-réactivation). Erreurs stables : `forbidden` (403), `not_found` (404). */
export function retireDevice(id: string): Promise<void> {
  return callVoid(() => api.DELETE('/api/v1/devices/{id}/', { params: { path: { id } } }))
}

/** Catalogue des modèles de capteurs (lecture seule) : liste paginée. */
export function listDeviceModels(page = 1): Promise<PaginatedDeviceModelList> {
  return call(() => api.GET('/api/v1/device-models/', { params: { query: { page } } }))
}

/**
 * Le client généré déclare `capabilities` et `connection_types` comme
 * `unknown`. Formes réellement observées sur le backend (affichage seulement —
 * les valeurs manquantes s'affichent « — »).
 */
export interface DeviceModelCapabilities {
  imu?: boolean | null
  sample_rates?: number[] | null
  resolution_bits?: number | null
  emg_channels_max?: number | null
}

/** Capacités d'un modèle, retypées pour l'affichage (voir note ci-dessus). */
export function modelCapabilities(model: DeviceModel): DeviceModelCapabilities {
  return (model.capabilities ?? {}) as DeviceModelCapabilities
}

/** Types de connexion d'un modèle (`ble`, `usb`, `serial`), retypés pour l'affichage. */
export function modelConnectionTypes(model: DeviceModel): string[] {
  const value = model.connection_types
  return Array.isArray(value) ? (value as string[]) : []
}

export type { Device, DeviceModel, DeviceStatus }
