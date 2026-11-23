import {
  Activity,
  ArrowLeftRight,
  ClipboardList,
  Crosshair,
  Dumbbell,
  FileText,
  LayoutDashboard,
  Plug2,
  Settings,
  Users,
  type LucideIcon,
} from 'lucide-react'

export interface NavItem {
  id: string
  /** Clé i18n du libellé : `appShell.nav.<id>`. */
  labelKey: string
  /**
   * Route de l'entrée. `undefined` tant que la page n'existe pas : l'entrée
   * n'apparaît alors pas dans la navigation (règle F05).
   */
  path?: string
  icon: LucideIcon
}

/**
 * Entrées de la barre latérale (F05). Les features suivantes ajoutent leur
 * `path` ; aucune entrée fantôme n'est affichée avant l'existence de sa page.
 */
export const NAV_ITEMS: readonly NavItem[] = [
  { id: 'dashboard', labelKey: 'appShell.nav.dashboard', path: '/app', icon: LayoutDashboard },
  { id: 'sessions', labelKey: 'appShell.nav.sessions', path: '/app/sessions', icon: Activity },
  { id: 'athletes', labelKey: 'appShell.nav.athletes', path: '/app/athletes', icon: Users },
  { id: 'devices', labelKey: 'appShell.nav.devices', path: '/app/devices', icon: Plug2 },
  { id: 'exercises', labelKey: 'appShell.nav.exercises', path: '/app/exercises', icon: Dumbbell },
  { id: 'workouts', labelKey: 'appShell.nav.workouts', path: '/app/workouts', icon: ClipboardList },
  { id: 'placements', labelKey: 'appShell.nav.placements', path: '/app/setups', icon: Crosshair },
  {
    id: 'comparisons',
    labelKey: 'appShell.nav.comparisons',
    path: '/app/comparisons',
    icon: ArrowLeftRight,
  },
  { id: 'reports', labelKey: 'appShell.nav.reports', icon: FileText },
  { id: 'settings', labelKey: 'appShell.nav.settings', path: '/app/settings', icon: Settings },
]

/** Seules les entrées dont la route existe sont affichées (garde de type incluse). */
export function visibleNavItems(): ReadonlyArray<NavItem & { path: string }> {
  return NAV_ITEMS.filter((item): item is NavItem & { path: string } => item.path !== undefined)
}
