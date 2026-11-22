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
  useDashboardRuns,
  useDashboardSessions,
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
  const sessionsQuery = useDashboardSessions()
  // Compte neuf (aucun profil visible) : la requête est désactivée et resterait
  // « pending » indéfiniment — on la traite comme un état vide déjà résolu, pas
  // comme un chargement en cours.
  const sessionsPending = athleteId !== null && sessionsQuery.isPending
  const runsQuery = useDashboardRuns(sessionsQuery.data?.results ?? [])
  const onboarding = useOnboardingSignals()

  const [isCreateOpen, setCreateOpen] = useState(false)
  const openCreateSession = () => setCreateOpen(true)
  const retrySessions = () => void sessionsQuery.refetch()

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        eyebrow={t('appShell.nav.dashboard')}
        title={t('appDashboard.title')}
        description={firstName ? t('appDashboard.welcome', { name: firstName }) : undefined}
      />

      <StatCardsRow
        isPending={sessionsPending}
        isError={sessionsQuery.isError}
        sessions={sessionsQuery.data?.results}
        onRetry={retrySessions}
      />

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <div className="flex min-w-0 flex-col gap-6 xl:col-span-2">
          <TrendCard
            isPending={sessionsPending || runsQuery.isPending}
            isError={sessionsQuery.isError}
            onRetry={retrySessions}
            sessions={sessionsQuery.data?.results}
            runs={runsQuery.runs}
            onCreateSession={openCreateSession}
          />
          <AttentionList sessions={sessionsQuery.data?.results} />
          <RecentSessionsList
            isPending={sessionsPending}
            isError={sessionsQuery.isError}
            sessions={sessionsQuery.data?.results}
            onRetry={retrySessions}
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
