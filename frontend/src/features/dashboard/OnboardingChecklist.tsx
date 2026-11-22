/**
 * F13 — Checklist de démarrage, dérivée de l'état réel du serveur (profil,
 * capteur, module PC, première séance) : jamais d'état local arbitraire.
 * Masquée quand tout est fait ; squelette tant que les signaux chargent.
 */

import { CheckCircle2, Circle } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'

import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

import { deriveOnboarding } from './aggregate'
import type { OnboardingSignals, OnboardingStepId } from './types'

/** Écran visé par chaque étape de la checklist. */
const STEP_HREF: Record<OnboardingStepId, string> = {
  profile: '/app/athletes/profile',
  device: '/app/devices',
  pcClient: '/app/settings/clients',
  firstSession: '/app/sessions',
}

interface OnboardingChecklistProps {
  signals: OnboardingSignals | undefined
  isPending: boolean
}

/** Checklist « Pour commencer » (étapes cochées par des données serveur). */
export function OnboardingChecklist({ signals, isPending }: OnboardingChecklistProps) {
  const { t } = useTranslation()
  const state = signals === undefined ? null : deriveOnboarding(signals)

  if (state !== null && state.allDone) return null

  return (
    <Card>
      <CardContent className="p-0">
        <div className="px-4 pt-4 sm:px-6">
          <h2 className="text-subheading font-semibold tracking-tight">
            {t('appDashboard.onboarding.title')}
          </h2>
          <p className="text-sm text-muted-foreground">
            {t('appDashboard.onboarding.description')}
          </p>
        </div>

        {isPending || state === null ? (
          <ul className="flex flex-col gap-1 p-4 sm:p-6 sm:pt-3" aria-hidden="true">
            {Array.from({ length: 4 }, (_, index) => (
              <li key={index} className="px-3 py-2.5">
                <Skeleton className="h-4 w-2/3" />
              </li>
            ))}
          </ul>
        ) : (
          <ul className="flex flex-col gap-1 p-2 sm:p-3">
            {state.steps.map((step) => (
              <li key={step.id} className="flex items-center gap-3 px-3 py-2.5">
                {step.done ? (
                  <CheckCircle2 aria-hidden="true" className="size-5 shrink-0 text-success" />
                ) : (
                  <Circle aria-hidden="true" className="size-5 shrink-0 text-muted-foreground/40" />
                )}
                <span
                  className={cn(
                    'min-w-0 flex-1 truncate text-sm',
                    step.done ? 'text-muted-foreground' : 'font-medium',
                  )}
                >
                  {t(`appDashboard.onboarding.steps.${step.id}`)}
                </span>
                {step.done ? (
                  <span className="sr-only">{t('appDashboard.onboarding.done')}</span>
                ) : (
                  // `text-link` (et non `text-primary`) : AA en texte sur fonds sombres.
                  <Link
                    to={STEP_HREF[step.id]}
                    className="shrink-0 text-sm font-medium text-link hover:underline"
                  >
                    {t('appDashboard.onboarding.go')}
                  </Link>
                )}
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}
