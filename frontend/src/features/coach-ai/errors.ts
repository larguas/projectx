/**
 * F23 — Messages d'erreur du Coach IA.
 *
 * Les codes viennent du backend (`ApiError.code`, voir `errors.py` feature 16
 * et les `LLMError` de `llm.py`) : le frontend ne fabrique jamais de message
 * brut, il localise par code.
 */

import type { TFunction } from 'i18next'

import { ApiError } from '@/api/client'

/**
 * Message localisé d'une erreur d'API (mise en file, consentement,
 * application…). Codes stables du backend — voir `_ERROR_STATUS`.
 */
export function coachAiErrorMessage(error: unknown, t: TFunction): string {
  if (error instanceof ApiError) {
    switch (error.code) {
      case 'ai_not_configured':
        return t('coachAi.errors.notConfigured')
      case 'consent_required':
        return t('coachAi.errors.consentRequired')
      case 'busy':
        return t('coachAi.errors.busy')
      case 'cap_reached':
        return t('coachAi.errors.capReached')
      case 'owner_only':
        return t('coachAi.errors.ownerOnly')
      case 'not_found':
      case 'no_session':
        return t('coachAi.errors.notFound')
      case 'not_pending':
        return t('coachAi.errors.notPending')
      case 'stale':
        return t('coachAi.errors.stale')
      case 'no_workouts':
        return t('coachAi.errors.noWorkouts')
      case 'not_undoable':
        return t('coachAi.errors.notUndoable')
      case 'invalid_input':
      case 'validation_error':
        return t('coachAi.errors.validation')
      case 'consent_version':
        return t('coachAi.errors.consentVersion')
      case 'message_too_long':
        return t('coachAi.errors.messageTooLong')
      case 'payload_too_large':
        return t('coachAi.errors.payloadTooLarge')
    }
    if (error.status === 0) return t('coachAi.errors.network')
  }
  return t('coachAi.errors.generic')
}

/** Message d'échec d'un TRAVAIL (`job.error.code`) : le travail a tourné
 * côté serveur puis a échoué (modèle, validation, budget). */
export function jobFailureMessage(code: string | undefined, t: TFunction): string {
  switch (code) {
    case 'ai_truncated':
      return t('coachAi.jobErrors.truncated')
    case 'validation_failed':
      return t('coachAi.jobErrors.validationFailed')
    case 'ai_upstream_unavailable':
      return t('coachAi.jobErrors.unavailable')
    case 'ai_timeout':
      return t('coachAi.jobErrors.timeout')
    case 'ai_not_configured':
      return t('coachAi.errors.notConfigured')
    case 'payload_too_large':
      return t('coachAi.jobErrors.payloadTooLarge')
    default:
      return t('coachAi.jobErrors.generic')
  }
}
