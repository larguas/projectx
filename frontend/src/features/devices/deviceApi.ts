import { api, ApiError, toApiError } from '@/api/client'
import type { components } from '@/api/schema'

type Device = components['schemas']['Device']
type DeviceModel = components['schemas']['DeviceModel']
type PaginatedDeviceList = components['schemas']['PaginatedDeviceList']
type DeviceStatus = components['schemas']['DeviceStatusEnum']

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
