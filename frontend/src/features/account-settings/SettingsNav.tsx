import {
  CreditCard,
  MonitorSmartphone,
  ShieldCheck,
  SlidersHorizontal,
  User,
  type LucideIcon,
} from 'lucide-react'
import { NavLink } from 'react-router'
import { useTranslation } from 'react-i18next'

import { cn } from '@/lib/utils'

interface SettingsNavItem {
  id: string
  /** Clé i18n du libellé : `settings.nav.<id>`. */
  labelKey: string
  to: string
  icon: LucideIcon
}

/** Sections internes des paramètres (F06). */
const ITEMS: readonly SettingsNavItem[] = [
  { id: 'profile', labelKey: 'settings.nav.profile', to: '/app/settings/profile', icon: User },
  {
    id: 'security',
    labelKey: 'settings.nav.security',
    to: '/app/settings/security',
    icon: ShieldCheck,
  },
  {
    id: 'preferences',
    labelKey: 'settings.nav.preferences',
    to: '/app/settings/preferences',
    icon: SlidersHorizontal,
  },
  {
    id: 'clients',
    labelKey: 'settings.nav.clients',
    to: '/app/settings/clients',
    icon: MonitorSmartphone,
  },
  {
    id: 'billing',
    labelKey: 'settings.nav.billing',
    to: '/app/settings/billing',
    icon: CreditCard,
  },
]

/**
 * Navigation interne des paramètres (F06) : colonne verticale sur desktop,
 * rangée défilante horizontalement sur mobile. L'état actif suit la route.
 */
export function SettingsNav() {
  const { t } = useTranslation()

  return (
    <nav aria-label={t('settings.navLabel')}>
      <ul className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1 md:mx-0 md:flex-col md:overflow-visible md:p-0">
        {ITEMS.map((item) => (
          <li key={item.id} className="shrink-0 md:shrink">
            <NavLink
              to={item.to}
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
