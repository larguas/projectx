import { Download, History, ShieldCheck, Trash2, Users, type LucideIcon } from 'lucide-react'
import { NavLink } from 'react-router'
import { useTranslation } from 'react-i18next'

import { cn } from '@/lib/utils'

interface PrivacyNavItem {
  id: string
  /** Clé i18n du libellé : `privacy.nav.<id>`. */
  labelKey: string
  to: string
  icon: LucideIcon
}

/** Sections internes de « Confidentialité » (F20). */
const ITEMS: readonly PrivacyNavItem[] = [
  { id: 'sharing', labelKey: 'privacy.nav.sharing', to: '/app/privacy', icon: Users },
  { id: 'history', labelKey: 'privacy.nav.history', to: '/app/privacy/history', icon: History },
  { id: 'export', labelKey: 'privacy.nav.export', to: '/app/privacy/export', icon: Download },
  { id: 'delete', labelKey: 'privacy.nav.delete', to: '/app/privacy/delete', icon: Trash2 },
  {
    id: 'consents',
    labelKey: 'privacy.nav.consents',
    to: '/app/privacy/consents',
    icon: ShieldCheck,
  },
]

/**
 * Navigation interne de « Confidentialité » (F20) : colonne verticale sur
 * desktop, rangée défilante horizontalement sur mobile. L'état actif suit la route.
 */
export function PrivacyNav() {
  const { t } = useTranslation()

  return (
    <nav aria-label={t('privacy.navLabel')}>
      <ul className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1 md:mx-0 md:flex-col md:overflow-visible md:p-0">
        {ITEMS.map((item) => (
          <li key={item.id} className="shrink-0 md:shrink">
            <NavLink
              to={item.to}
              end={item.id === 'sharing'}
              className={({ isActive }) =>
                cn(
                  'flex items-center gap-2.5 whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium transition-colors duration-(--duration-fast)',
                  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                  isActive
                    ? 'bg-accent text-accent-foreground'
                    : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                )
              }
            >
              <item.icon className="size-4 shrink-0" aria-hidden />
              {t(item.labelKey)}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  )
}
