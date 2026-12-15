import { ApiError } from '@/api/client';
import type { TFunction } from 'i18next';

/**
 * F09 — Codes d'erreurs stables du backend pour les écritures de setups →
 * messages localisés dédiés (jamais de message brut).
 *
 * Adaptation mobile : un mapper partagé aux quatre opérations (le frontend le
 * duplique par dialogue). Seul `setup_frozen` dépend du contexte : en édition,
 * on oriente vers une nouvelle version ; en suppression, on constate que la
 * suppression est impossible.
 */
export type SetupWriteContext = 'create' | 'edit' | 'delete' | 'newVersion';

/** Message dédié à une erreur d'écriture de setup (repli : erreur générique). */
export function setupErrorMessage(
  error: unknown,
  t: TFunction,
  context: SetupWriteContext,
): string {
  if (error instanceof ApiError) {
    switch (error.code) {
      case 'name_taken':
        return t('settings.setups.errors.nameTaken');
      case 'setup_frozen':
        return context === 'delete'
          ? t('settings.setups.errors.deleteFrozen')
          : t('settings.setups.errors.frozen');
      case 'has_newer_version':
        return t('settings.setups.errors.deleteNewerVersion');
      case 'has_calibrations':
        return t('settings.setups.errors.deleteCalibrations');
      // Les deux codes 403 possibles : `forbidden` (services setups) et
      // `permission_denied` (repli générique du cœur).
      case 'forbidden':
      case 'permission_denied':
        return t('settings.setups.errors.forbidden');
      case 'validation':
      case 'invalid':
        return t('settings.setups.errors.validation');
    }
  }
  // Repli générique (réseau, 5xx, code inconnu).
  return t('errors.generic');
}