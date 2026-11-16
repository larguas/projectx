import { GraduationCap, Inbox, Share2, User, UserRound, Users, type LucideIcon } from 'lucide-react'
import { NavLink } from 'react-router'
import { useTranslation } from 'react-i18next'

import { cn } from '@/lib/utils'

interface AthletesNavItem {
  id: string
  /** Clé i18n du libellé : `athletes.nav.<id>`. */
  labelKey: string
  to: string
  icon: LucideIcon
}

/**
 * Sections internes de « Sportifs » (F07). Une section n'apparaît que lorsque
 * sa page existe (même règle que la barre latérale, F05).
 */
const ITEMS: readonly AthletesNavItem[] = [
  {
    id: 'athleteProfile',
    labelKey: 'athletes.nav.athleteProfile',
    to: '/app/athletes/profile',
    icon: User,
  },
  {
    id: 'coachProfile',
    labelKey: 'athletes.nav.coachProfile',
    to: '/app/athletes/coach',
    icon: GraduationCap,
  },
  {
    id: 'grants',
    labelKey: 'athletes.nav.grants',
    to: '/app/athletes/sharing',
    icon: Share2,
  },
  {
    id: 'invitations',
    labelKey: 'athletes.nav.invitations',
    to: '/app/athletes/invitations',
    icon: Inbox,
  },
  {
    id: 'myAthletes',
    labelKey: 'athletes.nav.myAthletes',
    to: '/app/athletes/my-athletes',
    icon: UserRound,
  },
  {
    id: 'teams',
    labelKey: 'athletes.nav.teams',
    to: '/app/athletes/teams',
    icon: Users,
  },
]

/**
 * Navigation interne de « Sportifs » (F07) : colonne verticale sur desktop,
 * rangée défilante horizontalement sur mobile. L'état actif suit la route.
 */
export function AthletesNav() {
  const { t } = useTranslation()

  return (
    <nav aria-label={t('athletes.navLabel')}>
      <ul className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1 md:mx-0 md:flex-col md:overflow-visible md:p-0">
        {ITEMS.map((item) => (
          <li key={item.id} className="shrink-0 md:shrink">
            <NavLink
              to={item.to}
              end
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
