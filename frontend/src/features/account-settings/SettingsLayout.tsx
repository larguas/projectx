import { Outlet } from 'react-router'
import { useTranslation } from 'react-i18next'

import { PageHeader } from '@/components/PageHeader'

import { SettingsNav } from './SettingsNav'

/**
 * Coque des paramètres (F06) : en-tête commun, navigation interne et contenu
 * de la section courante. Les pages `/app/settings/*` sont fines : elles ne
 * rendent que leur panneau, monté dans l'Outlet.
 */
export function SettingsLayout() {
  const { t } = useTranslation()

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        eyebrow={t('appShell.nav.settings')}
        title={t('settings.title')}
        description={t('settings.description')}
      />
      <div className="grid gap-6 md:grid-cols-[220px_minmax(0,1fr)] md:gap-10">
        <SettingsNav />
        <div className="min-w-0">
          <Outlet />
        </div>
      </div>
    </div>
  )
}
