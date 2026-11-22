import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { PageHeader } from '@/components/PageHeader'
import { useAuth } from '@/features/authentication/useAuth'
import { AttentionList } from '@/features/dashboard/AttentionList'
import { OnboardingChecklist } from '@/features/dashboard/OnboardingChecklist'
import { QuickActions } from '@/features/dashboard/QuickActions'
import { RecentSessionsList } from '@/features/dashboard/RecentSessionsList'
import { StatCardsRow } from '@/features/dashboard/StatCardsRow'
import { TrendCard } from '@/features/dashboard/TrendCard'
import {
  useActiveAthleteId,
  useAthleteSummary,
  useDashboardRecentSessions,
  useOnboardingSignals,
} from '@/features/dashboard/hooks'
import { SessionCreateDialog } from '@/features/sessions/SessionCreateDialog'

/**
 * Tableau de bord (F13) — page fine : la récupération des données vit dans les
 * hooks `features/dashboard`, chaque section rend son propre état chargement /
 * erreur / vide, pour qu'une indisponibilité partielle n'emporte pas le reste
 * de la page. Le dialogue de création de séance est géré ici (actions rapides,
 * états vides).
 */
export function DashboardPage() {
  const { t } = useTranslation()
  const { user } = useAuth()
  const firstName = user?.first_name?.trim() || ''

  const athleteId = useActiveAthleteId()
  // Synthèse par défaut (month/rms) : partagée avec l'onboarding (même clé).
  const summaryQuery = useAthleteSummary(athleteId)
  const recentSessionsQuery = useDashboardRecentSessions()
  const onboarding = useOnboardingSignals()

  const [isCreateOpen, setCreateOpen] = useState(false)
  const openCreateSession = () => setCreateOpen(true)
  // Compte neuf (aucun profil visible) : les requêtes sont désactivées et
  // resteraient « pending » indéfiniment — on les traite comme des états vides
  // déjà résolus, pas comme un chargement en cours.
  const summaryPending = athleteId !== null && summaryQuery.isPending
  const sessionsPending = athleteId !== null && recentSessionsQuery.isPending

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        eyebrow={t('appShell.nav.dashboard')}
        title={t('appDashboard.title')}
        description={firstName ? t('appDashboard.welcome', { name: firstName }) : undefined}
      />

      <StatCardsRow
        isPending={summaryPending}
        isError={summaryQuery.isError}
        sessions={summaryQuery.data?.sessions}
        onRetry={() => void summaryQuery.refetch()}
      />

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <div className="flex min-w-0 flex-col gap-6 xl:col-span-2">
          <TrendCard athleteId={athleteId} onCreateSession={openCreateSession} />
          <AttentionList sessions={summaryQuery.data?.sessions} />
          <RecentSessionsList
            isPending={sessionsPending}
            isError={recentSessionsQuery.isError}
            sessions={recentSessionsQuery.data?.results}
            onRetry={() => void recentSessionsQuery.refetch()}
            onCreateSession={openCreateSession}
          />
        </div>
        <div className="flex min-w-0 flex-col gap-6">
          <OnboardingChecklist signals={onboarding.signals} isPending={onboarding.isPending} />
          <QuickActions onCreateSession={openCreateSession} />
        </div>
      </div>

      <SessionCreateDialog open={isCreateOpen} onOpenChange={setCreateOpen} />
    </div>
  )
}
