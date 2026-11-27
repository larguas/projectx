import { PanelLeftClose, PanelLeftOpen } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { NavLink } from 'react-router'

import { Logo } from '@/components/Logo'
import { Button } from '@/components/ui/button'
import { env } from '@/lib/env'
import { cn } from '@/lib/utils'
import { useUiStore } from '@/stores/uiStore'

import { useVisibleNavItems } from './useVisibleNavItems'

/**
 * Barre latérale desktop (F05) : matière translucide, repliable. La préférence
 * est persistée (`uiStore`) ; repliée, les libellés passent en `sr-only` et le
 * lien garde son nom accessible via `aria-label`.
 */
export function Sidebar() {
  const { t } = useTranslation()
  const collapsed = useUiStore((s) => s.sidebarCollapsed)
  const setCollapsed = useUiStore((s) => s.setSidebarCollapsed)
  const items = useVisibleNavItems()

  return (
    <aside
      className={cn(
        'glass fixed inset-y-0 left-0 z-40 hidden flex-col border-r border-border/60 transition-[width] duration-200 md:flex',
        collapsed ? 'w-16' : 'w-64',
      )}
    >
      <div
        className={cn(
          'flex h-14 shrink-0 items-center border-b border-border/60',
          collapsed ? 'justify-center px-2' : 'gap-2.5 px-4',
        )}
      >
        <Logo className="size-7" />
        {!collapsed && (
          <span className="truncate text-base font-semibold tracking-tight">{env.appName}</span>
        )}
      </div>

      <nav aria-label={t('appShell.nav.label')} className="flex-1 space-y-1 overflow-y-auto p-2">
        {items.map((item) => {
          const Icon = item.icon
          return (
            <NavLink
              key={item.id}
              to={item.path}
              end={item.path === '/app'}
              aria-label={t(item.labelKey)}
              className={({ isActive }) =>
                cn(
                  'flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition-colors',
                  collapsed && 'justify-center px-0',
                  isActive
                    ? 'bg-[image:var(--gradient-volt)] text-volt-foreground shadow-soft'
                    : 'text-muted-foreground hover:bg-accent/70 hover:text-foreground',
                )
              }
            >
              <Icon className="size-4 shrink-0" aria-hidden />
              <span className={cn(collapsed && 'sr-only')}>{t(item.labelKey)}</span>
            </NavLink>
          )
        })}
      </nav>

      <div className="shrink-0 border-t border-border/60 p-2">
        <Button
          variant="ghost"
          size="sm"
          className={cn('w-full justify-start gap-3', collapsed && 'justify-center px-0')}
          aria-label={collapsed ? t('appShell.sidebar.expand') : t('appShell.sidebar.collapse')}
          onClick={() => setCollapsed(!collapsed)}
        >
          {collapsed ? (
            <PanelLeftOpen className="size-4" aria-hidden />
          ) : (
            <PanelLeftClose className="size-4" aria-hidden />
          )}
          {!collapsed && <span>{t('appShell.sidebar.collapse')}</span>}
        </Button>
      </div>
    </aside>
  )
}
