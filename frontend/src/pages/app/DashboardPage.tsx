import { useTranslation } from 'react-i18next'

import { PageHeader } from '@/components/PageHeader'
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { useAuth } from '@/features/authentication/useAuth'

/**
 * Tableau de bord — placeholder (F05) : le contenu arrive avec les features
 * suivantes ; la coque (navigation, session, erreurs) est déjà complète.
 */
export function DashboardPage() {
  const { t } = useTranslation()
  const { user } = useAuth()
  const firstName = user?.first_name?.trim() || ''

  return (
    <div className="flex flex-col gap-8">
      <PageHeader eyebrow={t('appShell.nav.dashboard')} title={t('appDashboard.title')} />
      <Card>
        <CardHeader>
          <CardTitle>
            {firstName
              ? t('appDashboard.welcome', { name: firstName })
              : t('appDashboard.placeholderTitle')}
          </CardTitle>
          <CardDescription>{t('appDashboard.placeholderMessage')}</CardDescription>
        </CardHeader>
      </Card>
    </div>
  )
}
