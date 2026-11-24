import { useTranslation } from 'react-i18next'

import { PageHeader } from '@/components/PageHeader'
import { ReportsPanel } from '@/features/coach-space/ReportsPanel'

/** Rapports (F16) : raccourcis vers les vues de synthèse existantes. */
export function ReportsPage() {
  const { t } = useTranslation()

  return (
    <>
      <PageHeader
        eyebrow={t('appShell.nav.reports')}
        title={t('coachSpace.reports.title')}
        description={t('coachSpace.reports.description')}
      />
      <ReportsPanel />
    </>
  )
}
