import {
  CreditCard,
  Dumbbell,
  MonitorSmartphone,
  Share2,
  ShieldCheck,
  SlidersHorizontal,
  User,
  Users,
  type LucideIcon,
} from 'lucide-react'
import { NavLink } from 'react-router'
import { useTranslation } from 'react-i18next'

import { cn } from '@/lib/utils'

interface AccountNavItem {
  id: string
  /** Clé i18n du libellé : `account.nav.<id>`. */
  labelKey: string
  to: string
  icon: LucideIcon
}

/**
 * Sections internes de « Espace utilisateur » (F06+F07). Regroupe identité,
 * sportif, partages, équipes, sécurité, préférences, applications connectées
 * et abonnement dans un seul espace accessible depuis l'icône utilisateur.
 */
const ITEMS: readonly AccountNavItem[] = [
  { id: 'profile', labelKey: 'account.nav.profile', to: '/app/account/profile', icon: User },
  {
    id: 'athleteProfile',
    labelKey: 'account.nav.athleteProfile',
    to: '/app/account/sport',
    icon: Dumbbell,
  },
  { id: 'sharing', labelKey: 'account.nav.sharing', to: '/app/account/sharing', icon: Share2 },
  { id: 'teams', labelKey: 'account.nav.teams', to: '/app/account/teams', icon: Users },
  {
    id: 'security',
    labelKey: 'account.nav.security',
    to: '/app/account/security',
    icon: ShieldCheck,
  },
  {
    id: 'preferences',
    labelKey: 'account.nav.preferences',
    to: '/app/account/preferences',
    icon: SlidersHorizontal,
  },
  {
    id: 'clients',
    labelKey: 'account.nav.clients',
    to: '/app/account/clients',
    icon: MonitorSmartphone,
  },
  { id: 'billing', labelKey: 'account.nav.billing', to: '/app/account/billing', icon: CreditCard },
]

/**
 * Navigation interne de « Espace utilisateur » : colonne verticale sur desktop,
 * rangée défilante horizontalement sur mobile. L'état actif suit la route.
 */
export function AccountNav() {
  const { t } = useTranslation()

  return (
    <nav aria-label={t('account.navLabel')}>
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
