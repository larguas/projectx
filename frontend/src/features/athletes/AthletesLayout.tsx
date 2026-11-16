import { Outlet } from 'react-router'
import { useTranslation } from 'react-i18next'

import { PageHeader } from '@/components/PageHeader'

import { AthletesNav } from './AthletesNav'

/**
 * Coque « Sportifs » (F07) : en-tête commun, navigation interne et contenu de
 * la section courante. Les pages `/app/athletes/*` sont fines : elles ne
 * rendent que leur panneau, monté dans l'Outlet.
 */
export function AthletesLayout() {
  const { t } = useTranslation()

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        eyebrow={t('appShell.nav.athletes')}
        title={t('athletes.title')}
        description={t('athletes.description')}
      />
      <div className="grid gap-6 md:grid-cols-[220px_minmax(0,1fr)] md:gap-10">
        <AthletesNav />
        <div className="min-w-0">
          <Outlet />
        </div>
      </div>
    </div>
  )
}
