import { Outlet } from 'react-router'
import { useTranslation } from 'react-i18next'

import { PageHeader } from '@/components/PageHeader'

import { PrivacyNav } from './PrivacyNav'

/**
 * Coque « Confidentialité » (F20) : en-tête commun, navigation interne et
 * contenu de la section courante. Les pages `/app/privacy/*` sont fines : elles
 * ne rendent que leur panneau, monté dans l'Outlet.
 */
export function PrivacyLayout() {
  const { t } = useTranslation()

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        eyebrow={t('appShell.nav.privacy')}
        title={t('privacy.title')}
        description={t('privacy.description')}
      />
      <div className="grid grid-cols-1 gap-6 md:grid-cols-[220px_minmax(0,1fr)] md:gap-10">
        <PrivacyNav />
        <div className="min-w-0">
          <Outlet />
        </div>
      </div>
    </div>
  )
}
