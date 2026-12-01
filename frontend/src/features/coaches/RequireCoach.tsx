import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { ApiError } from '@/api/client'
import { ErrorState } from '@/components/ErrorState'
import { PageLoading } from '@/components/PageLoading'

import { CoachAccessUpgrade } from './CoachAccessUpgrade'
import { useMyCoachProfile } from './useMyCoachProfile'

/**
 * Garde de rôle « coach » (F16) : les routes `/app/coach/*` sont réservées aux
 * utilisateurs ayant un abonnement Coach actif ET un profil coach activé
 * (`GET /coaches/me/`). Sans profil (404) ou sans abonnement (403), l'utilisateur
 * voit la page d'offre requise — le rôle est inconnu, pas une erreur à réessayer.
 * Les autres échecs restent des états d'erreur avec réessai.
 */
export function RequireCoach({ children }: { children: ReactNode }) {
  const { t } = useTranslation()
  const { data, error, isPending, refetch } = useMyCoachProfile()

  if (isPending) return <PageLoading />
  if (
    error instanceof ApiError &&
    (error.status === 404 || (error.status === 403 && error.code === 'subscription_required'))
  ) {
    return <CoachAccessUpgrade />
  }
  if (error !== null || data === undefined) {
    return (
      <div className="mx-auto w-full max-w-3xl px-4 py-12 sm:px-6">
        <ErrorState
          title={t('coachSpace.guard.errorTitle')}
          message={t('coachSpace.guard.errorMessage')}
          onRetry={() => void refetch()}
        />
      </div>
    )
  }

  return <>{children}</>
}
