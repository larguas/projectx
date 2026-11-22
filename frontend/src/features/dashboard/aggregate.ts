/**
 * F13 — Checklist d'onboarding du tableau de bord (fonction pure).
 *
 * Les agrégations (compteurs 7/30/90 jours, durée cumulée, dernière séance,
 * séances à examiner, tendance) sont calculées côté serveur
 * (`GET /athletes/{id}/summary/`) : aucune logique d'agrégation n'est
 * dupliquée côté frontend (décision d'architecture n°6). Il ne reste ici que
 * la dérivation de la checklist depuis les signaux réels — pure et sans i18n,
 * testable unitairement.
 */

import type { OnboardingSignals, OnboardingState, OnboardingStepId } from './types'

/** Ordre des étapes de la checklist (parcours de démarrage). */
const ONBOARDING_STEP_ORDER: readonly OnboardingStepId[] = [
  'profile',
  'device',
  'pcClient',
  'firstSession',
]

/** Checklist dérivée de l'état réel : chaque étape est cochée par une donnée serveur. */
export function deriveOnboarding(signals: OnboardingSignals): OnboardingState {
  const doneByStep: Record<OnboardingStepId, boolean> = {
    profile: signals.hasOwnProfile,
    device: signals.hasDevice,
    pcClient: signals.hasPcClient,
    firstSession: signals.hasFirstSession,
  }
  const steps = ONBOARDING_STEP_ORDER.map((id) => ({ id, done: doneByStep[id] }))
  return { steps, allDone: steps.every((step) => step.done) }
}
