import {
  ArrowLeftRight,
  GraduationCap,
  Inbox,
  LayoutDashboard,
  MonitorSmartphone,
  UserRound,
  UsersRound,
  type LucideIcon,
} from 'lucide-react'
import { Outlet } from 'react-router'
import { useTranslation } from 'react-i18next'
import { NavLink } from 'react-router'

import { PageHeader } from '@/components/PageHeader'
import { cn } from '@/lib/utils'

interface CoachNavItem {
  id: string
  /** Clé i18n du libellé : `coachSpace.nav.<id>`. */
  labelKey: string
  to: string
  icon: LucideIcon
}

/**
 * Sections internes de l'espace coach (F16). La fiche d'un sportif
 * (`/app/coach/athletes/:athleteId`) n'est pas une section : elle se visite
 * depuis le tableau de bord.
 */
const ITEMS: readonly CoachNavItem[] = [
  {
    id: 'dashboard',
    labelKey: 'coachSpace.nav.dashboard',
    to: '/app/coach',
    icon: LayoutDashboard,
  },
  {
    id: 'profile',
    labelKey: 'coachSpace.nav.profile',
    to: '/app/coach/profile',
    icon: GraduationCap,
  },
  {
    id: 'myAthletes',
    labelKey: 'coachSpace.nav.myAthletes',
    to: '/app/coach/my-athletes',
    icon: UserRound,
  },
  {
    id: 'invitations',
    labelKey: 'coachSpace.nav.invitations',
    to: '/app/coach/invitations',
    icon: Inbox,
  },
  {
    id: 'compare',
    labelKey: 'coachSpace.nav.compare',
    to: '/app/coach/compare',
    icon: ArrowLeftRight,
  },
  { id: 'teams', labelKey: 'coachSpace.nav.teams', to: '/app/coach/teams', icon: UsersRound },
  {
    id: 'module',
    labelKey: 'coachSpace.nav.module',
    to: '/app/coach/module',
    icon: MonitorSmartphone,
  },
]

/**
 * Coque « Espace coach » (F16) : en-tête commun, navigation interne et contenu
 * de la section courante. Les pages `/app/coach/*` sont fines : elles ne rendent
 * que leur panneau, monté dans l'Outlet. La garde de rôle (`RequireCoach`) est
 * portée par la route parente (router.tsx).
 */
export function CoachLayout() {
  const { t } = useTranslation()

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        eyebrow={t('appShell.nav.coach')}
        title={t('coachSpace.title')}
        description={t('coachSpace.description')}
      />
      {/* `grid-cols-1` (minmax(0,1fr)) en base : même règle que la coque F07. */}
      <div className="grid grid-cols-1 gap-6 md:grid-cols-[220px_minmax(0,1fr)] md:gap-10">
        <nav aria-label={t('coachSpace.navLabel')}>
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
        <div className="min-w-0">
          <Outlet />
        </div>
      </div>
    </div>
  )
}
