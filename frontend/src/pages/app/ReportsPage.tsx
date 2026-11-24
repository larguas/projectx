import { FileText } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { EmptyState } from '@/components/EmptyState'
import { PageHeader } from '@/components/PageHeader'
import { ReportsPanel } from '@/features/coach-space/ReportsPanel'
import { useActiveAthleteId } from '@/features/dashboard/hooks'

/**
 * Rapports (F17) : liste des rapports de l'athlète actif. Sans athlète
 * sélectionné, la page invite à en choisir un — pas de faux état vide.
 */
export function ReportsPage() {
  const { t } = useTranslation()
  const athleteId = useActiveAthleteId()

  return (
    <>
      <PageHeader
        eyebrow={t('appShell.nav.reports')}
        title={t('reports.title')}
        description={t('reports.description')}
      />
      {athleteId ? (
        <ReportsPanel athleteId={athleteId} />
      ) : (
        <EmptyState
          icon={FileText}
          title={t('reports.noAthleteTitle')}
          message={t('reports.noAthleteMessage')}
        />
      )}
    </>
  )
}
