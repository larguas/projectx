import {
  Activity,
  ArrowLeftRight,
  ClipboardList,
  Crosshair,
  Dumbbell,
  FileText,
  LayoutDashboard,
  Plug2,
  Scale,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  Upload,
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
  /**
   * Entrée réservée au rôle coach (F16) : masquée pour les utilisateurs sans
   * profil coach, même si la route existe.
   */
  requiresCoach?: boolean
}

/**
 * Entrées de la barre latérale (F05). Les features suivantes ajoutent leur
 * `path` ; aucune entrée fantôme n'est affichée avant l'existence de sa page.
 */
export const NAV_ITEMS: readonly NavItem[] = [
  { id: 'dashboard', labelKey: 'appShell.nav.dashboard', path: '/app', icon: LayoutDashboard },
  { id: 'sessions', labelKey: 'appShell.nav.sessions', path: '/app/sessions', icon: Activity },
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
  // Suivi du poids de corps (F22) : personnel — le sélecteur d'athlète actif
  // ne s'y applique pas (API propriétaire uniquement).
  {
    id: 'bodyWeight',
    labelKey: 'appShell.nav.bodyWeight',
    path: '/app/body-weight',
    icon: Scale,
  },
  {
    // Coach IA génératif (F23 / feature backend 16) : chat avec un LLM local.
    id: 'coachAi',
    labelKey: 'appShell.nav.coachAi',
    path: '/app/coach-ai',
    icon: Sparkles,
  },
  // Espace coach (F16) : visible uniquement avec un profil coach activé.
  {
    id: 'coach',
    labelKey: 'appShell.nav.coach',
    path: '/app/coach',
    icon: Stethoscope,
    requiresCoach: true,
  },
  // Raccourcis de rapports (F16) ; la génération automatique arrive avec F17.
  { id: 'reports', labelKey: 'appShell.nav.reports', path: '/app/reports', icon: FileText },
  // Import CSV sans capteur (F17).
  { id: 'imports', labelKey: 'appShell.nav.imports', path: '/app/imports', icon: Upload },
  // Confidentialité (F20) : synthèse des partages, historique, export, suppression, consentements.
  { id: 'privacy', labelKey: 'appShell.nav.privacy', path: '/app/privacy', icon: ShieldCheck },
]

/** Seules les entrées dont la route existe sont affichées (garde de type incluse). */
export function visibleNavItems(isCoach = false): ReadonlyArray<NavItem & { path: string }> {
  return NAV_ITEMS.filter(
    (item): item is NavItem & { path: string } =>
      item.path !== undefined && (!item.requiresCoach || isCoach),
  )
}
