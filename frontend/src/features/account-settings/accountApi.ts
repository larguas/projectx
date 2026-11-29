import { api, ApiError, toApiError } from '@/api/client'
import type { components } from '@/api/schema'
import { useSessionStore } from '@/features/authentication/sessionStore'

type User = components['schemas']['User']
type PatchedUserRequest = components['schemas']['PatchedUserRequest']
type DeviceAuthorization = components['schemas']['DeviceAuthorization']
type PaginatedClientList = components['schemas']['PaginatedDeviceAuthorizationList']
type DeviceApproveStatus = components['schemas']['DeviceApproveResponseStatusEnum']
type DeviceClientInfo = components['schemas']['DeviceClientInfo']

type ApiResult<TData> = { data?: TData; error?: unknown; response: Response }

/**
 * Appelle un endpoint et renvoie les données typées (même convention que
 * `authApi` : réponse non 2xx → `ApiError`, échec réseau → `ApiError` 0).
 */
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

/** Profil de l'utilisateur connecté (`GET /users/me/`). */
export function fetchProfile(): Promise<User> {
  return call(() => api.GET('/api/v1/users/me/'))
}

/**
 * Met à jour le profil (`PATCH /users/me/`) et synchronise le store de session :
 * le menu utilisateur (nom) et les pages qui lisent `user` se mettent à jour
 * immédiatement, sans rechargement.
 */
export function updateProfile(input: PatchedUserRequest): Promise<User> {
  return call(() => api.PATCH('/api/v1/users/me/', { body: input })).then((user) => {
    useSessionStore.getState().setUser(user)
    return user
  })
}

/** Corps multipart d'un upload de photo (clé unique `photo`). */
function buildPhotoUploadForm(file: File): FormData {
  const form = new FormData()
  form.append('photo', file)
  return form
}

/**
 * Remplace (ou retire, `file=null`) la photo de profil (`POST /users/me/photo/`).
 * Le backend renvoie le profil (avec la photo servie en URL `/media/...` ou
 * `null`) ; le store de session est synchronisé pour que le menu du compte en
 * reflète immédiatement la photo.
 */
export function setUserPhoto(file: File | null): Promise<User> {
  const result = call(() =>
    file
      ? // Le schéma type le corps en JSON ; le format multipart à clé unique (`photo`)
        // accepté par le backend n'est pas modélisé — cast justifié (même convention
        // que `setExerciseImage`). openapi-fetch transmet un FormData tel quel.
        api.POST('/api/v1/users/me/photo/', {
          body: buildPhotoUploadForm(file) as never,
        })
      : api.POST('/api/v1/users/me/photo/', { body: { photo: null } }),
  )
  return result.then((user) => {
    useSessionStore.getState().setUser(user)
    return user
  })
}

/** Change le mot de passe ; renvoie le message du backend. */
export function changePassword(oldPassword: string, newPassword: string): Promise<string> {
  return call(() =>
    api.POST('/api/v1/auth/password/change/', {
      body: { old_password: oldPassword, new_password: newPassword },
    }),
  ).then((message) => message.message)
}

/** Clients autorisés (module PC / mobile), paginés côté backend. */
export function listClients(page = 1): Promise<PaginatedClientList> {
  return call(() => api.GET('/api/v1/auth/clients/', { params: { query: { page } } }))
}

/** Révocation d'un client (204, sans corps de réponse). */
export async function revokeClient(authorizationId: string): Promise<void> {
  let result: ApiResult<undefined>
  try {
    result = await api.DELETE('/api/v1/auth/clients/{authorization_id}/', {
      params: { path: { authorization_id: authorizationId } },
    })
  } catch {
    throw ApiError.network()
  }
  if (!result.response.ok) throw toApiError(result.response.status, result.error)
}

/**
 * Approbation / refus d'une demande d'autorisation (throttlé côté backend).
 * Erreurs stables : `invalid_request` (400), `expired_token` (400),
 * `conflict` (409, déjà traitée).
 */
export function approveDevice(userCode: string, approve: boolean): Promise<DeviceApproveStatus> {
  return call(() =>
    api.POST('/api/v1/auth/device/approve/', { body: { user_code: userCode, approve } }),
  ).then((response) => response.status)
}

/**
 * Identité du client avant approbation (page `/activate`, throttlé côté backend).
 * Appelable sans jeton. Renvoie un 404 générique (code stable `invalid_request`)
 * pour un code inconnu, expiré ou déjà traité : l'existence d'un code n'est
 * jamais révélée ni son état distingué.
 */
export function getDeviceClientInfo(userCode: string): Promise<DeviceClientInfo> {
  return call(() =>
    api.GET('/api/v1/auth/device/{user_code}/', { params: { path: { user_code: userCode } } }),
  )
}

export type { DeviceAuthorization, DeviceClientInfo, PatchedUserRequest, User }
