import type { FieldValues, Path, UseFormReturn } from 'react-hook-form'

import { ApiError } from '@/api/client'

/**
 * Rattache les erreurs de champs du backend (enveloppe `error.details`,
 * format DRF : `{ champ: [messages] }`) aux champs du formulaire.
 *
 * - tableau : la clé du backend est le nom du champ du formulaire ;
 * - objet : mapping explicite `clé backend → champ du formulaire`
 *   (ex. le reset du mot de passe renvoie `new_password`, le champ s'appelle
 *   `password`).
 *
 * Renvoie `true` si au moins une erreur a été rattachée (pas de bandeau).
 */
export function attachFieldErrors<T extends FieldValues>(
  form: UseFormReturn<T>,
  error: ApiError,
  fields: ReadonlyArray<keyof T & string> | Record<string, keyof T & string>,
): boolean {
  const details = error.details
  if (!details || typeof details !== 'object') return false

  const mapping = Array.isArray(fields)
    ? Object.fromEntries(fields.map((f) => [f, f] as const))
    : fields

  let attached = false
  for (const [backendKey, formField] of Object.entries(mapping)) {
    const value = (details as Record<string, unknown>)[backendKey]
    const message = Array.isArray(value)
      ? String(value[0] ?? '')
      : typeof value === 'string'
        ? value
        : ''
    if (message) {
      // Les formulaires d'authentification sont plats : une clé de premier
      // niveau est toujours un chemin RHF valide.
      form.setError(formField as Path<T>, { message })
      attached = true
    }
  }
  return attached
}

/**
 * Message d'erreur générique pour un appel d'authentification.
 * Ne divulgue jamais l'URL, le jeton ni les détails internes du serveur.
 */
export function authErrorMessage(
  error: unknown,
  messages: { network: string; invalidCredentials?: string; fallback: string },
): string {
  if (error instanceof ApiError) {
    if (error.status === 0) return messages.network
    if (error.status === 401 && messages.invalidCredentials) return messages.invalidCredentials
  }
  return messages.fallback
}
