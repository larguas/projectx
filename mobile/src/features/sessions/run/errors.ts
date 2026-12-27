import type { TFunction } from 'i18next';

import { ApiError } from '@/api/client';

/**
 * Messages d'erreur du lecteur guidé (portage de `errors.ts` du frontend) :
 * chaque code stable du backend (`setlog_blocked`, `plan_required`,
 * `set_index_invalid`, `duplicate_set_log`) a son libellé ; le reste retombe
 * sur la messagerie réseau/serveur générique.
 */
export function setLogErrorMessage(error: unknown, t: TFunction): string {
  if (error instanceof ApiError) {
    switch (error.code) {
      case 'plan_required':
        return t('sessionRun.errors.planRequired');
      case 'duplicate_set_log':
        return t('sessionRun.errors.duplicate');
      case 'set_index_invalid':
        return t('sessionRun.errors.setIndex');
      case 'setlog_blocked':
        return t('sessionRun.errors.blocked');
      default:
        break;
    }
    if (error.status === 403) return t('sessionRun.errors.forbidden');
    if (error.status === 409) return t('sessionRun.errors.conflict');
    // 0 = échec réseau (`ApiError.network()`) ; le reste (400, 5xx) = serveur.
    return error.status === 0 ? t('sessionRun.errors.network') : t('sessionRun.errors.server');
  }
  return t('sessionRun.errors.network');
}