import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Navigate, useLocation } from 'react-router'

import { ApiError } from '@/api/client'
import { ErrorState } from '@/components/ErrorState'
import { PageLoading } from '@/components/PageLoading'

import { useMyCoachProfile } from './useMyCoachProfile'

/**
 * Garde de rôle « coach » (F16) : les routes `/app/coach/*` sont réservées aux
 * utilisateurs ayant un profil coach activé (`GET /coaches/me/`). Un utilisateur
 * sans profil reçoit une 404 stable du backend : on le ramène au tableau de
 * bord plutôt que d'afficher une page d'erreur (le rôle est inconnu, pas une
 * erreur). Les autres échecs restent des états d'erreur avec réessai.
 */
export function RequireCoach({ children }: { children: ReactNode }) {
  const { t } = useTranslation()
  const { data, error, isPending, refetch } = useMyCoachProfile()
  const location = useLocation()

  if (isPending) return <PageLoading />
  if (error instanceof ApiError && error.status === 404) {
    return <Navigate to="/app" replace state={{ from: location.pathname }} />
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
