/**
 * Profil coach (mobile) — logique pure du formulaire d'activation/édition
 * (miroir du `CoachProfileForm` frontend).
 *
 * Le backend renvoie des codes d'erreur stables : `conflict` (409 — un profil
 * existe déjà), `forbidden` (403 — pas le propriétaire), `subscription_required`
 * (403 — abonnement Coach requis) et 404 (profil supprimé côté backend →
 * retour au mode activation). La validation minimaliste suit le frontend :
 * valeurs tronquées, corps optionnel — aucune règle métier dupliquée.
 */

import { ApiError } from '@/api/client';

/** Valeurs saisies du formulaire (contrôlées par l'écran). */
export interface CoachProfileValues {
  organizationName: string;
  bio: string;
}

/** Corps `CoachProfileRequest` (champs optionnels côté schéma). */
export interface CoachProfilePayload {
  organization_name: string;
  bio: string;
}

/** Payload du formulaire : valeurs tronquées (miroir frontend). */
export function buildCoachProfilePayload(values: CoachProfileValues): CoachProfilePayload {
  return {
    organization_name: values.organizationName.trim(),
    bio: values.bio.trim(),
  };
}

/**
 * Erreur du formulaire → clé i18n (sous `settings.coach.profile.errors`).
 * Les erreurs non mappées (réseau, serveur) retombent sur une clé générique :
 * le backend reste l'autorité, on ne devine pas le message.
 */
export function coachProfileErrorKey(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 409) return 'settings.coach.profile.errors.conflict';
    if (error.status === 403 && error.code === 'subscription_required') {
      return 'settings.coach.profile.errors.subscriptionRequired';
    }
    if (error.status === 403) return 'settings.coach.profile.errors.forbidden';
  }
  return 'settings.coach.profile.errors.generic';
}

/**
 * 404 sur l'édition : le profil n'existe plus côté backend → l'écran doit
 * revenir au mode activation (invalider `me`, qui renverra 404).
 */
export function isProfileGone(error: unknown): boolean {
  return error instanceof ApiError && error.status === 404;
}