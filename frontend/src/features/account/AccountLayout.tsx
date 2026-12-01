import { Outlet } from 'react-router'
import { useTranslation } from 'react-i18next'

import { PageHeader } from '@/components/PageHeader'

import { AccountNav } from './AccountNav'

/**
 * Coque de l'« Espace utilisateur » (F06+F07) : en-tête commun, navigation
 * interne et contenu de la section courante. Les pages `/app/account/*` sont
 * fines : elles ne rendent que leur panneau, monté dans l'Outlet.
 */
export function AccountLayout() {
  const { t } = useTranslation()

  return (
    <div className="flex flex-col gap-8">
      <PageHeader title={t('account.title')} description={t('account.description')} />
      {/* `grid-cols-1` (minmax(0,1fr)) en base : sans piste définie, la colonne
          implicite est dimensionnée au contenu et la rangée d'onglets non
          wrappable étire toute la page sur mobile. */}
      <div className="grid grid-cols-1 gap-6 md:grid-cols-[220px_minmax(0,1fr)] md:gap-10">
        <AccountNav />
        <div className="min-w-0">
          <Outlet />
        </div>
      </div>
    </div>
  )
}
