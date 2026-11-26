import { useTranslation } from 'react-i18next'

import { PageHeader } from '@/components/PageHeader'
import { NotificationsPanel } from '@/features/notifications/NotificationsPanel'

/**
 * Centre de notifications (F18) : alertes liées aux séances, partages et
 * analyses. La logique vit dans `features/notifications`.
 */
export function NotificationsPage() {
  const { t } = useTranslation()

  return (
    <>
      <PageHeader
        eyebrow={t('notifications.title')}
        title={t('notifications.title')}
        description={t('notifications.description')}
      />
      <NotificationsPanel />
    </>
  )
}
