import { Bell, Menu, Users } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { NavLink } from 'react-router'

import { Logo } from '@/components/Logo'
import { Button } from '@/components/ui/button'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { env } from '@/lib/env'
import { cn } from '@/lib/utils'

import { visibleNavItems } from './nav'
import { UserMenu } from './UserMenu'

/**
 * Barre supérieure (F05) : sur mobile, ouvre le tiroir de navigation ; à
 * droite, l'emplacement du sélecteur d'athlète (F07), la cloche (F18) et le
 * menu du compte. Matière translucide, collée en haut.
 */
export function Topbar() {
  const { t } = useTranslation()
  const [mobileOpen, setMobileOpen] = useState(false)

  return (
    <header className="glass sticky top-0 z-30 flex h-14 shrink-0 items-center gap-2 border-b border-border/60 px-4 sm:px-6">
      {/* Mobile : tiroir de navigation. */}
      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent side="left" className="w-72 p-0">
          <SheetHeader className="sr-only space-y-0">
            <SheetTitle>{t('appShell.nav.label')}</SheetTitle>
            <SheetDescription>{env.appName}</SheetDescription>
          </SheetHeader>
          <div className="flex h-14 items-center gap-2.5 border-b border-border/60 px-4">
            <Logo className="size-7" />
            <span className="truncate text-base font-semibold tracking-tight">{env.appName}</span>
          </div>
          <nav aria-label={t('appShell.nav.label')} className="space-y-1 p-2">
            {visibleNavItems().map((item) => {
              const Icon = item.icon
              return (
                <NavLink
                  key={item.id}
                  to={item.path}
                  end={item.path === '/app'}
                  onClick={() => setMobileOpen(false)}
                  className={({ isActive }) =>
                    cn(
                      'flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
                      isActive
                        ? 'bg-accent text-accent-foreground'
                        : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground',
                    )
                  }
                >
                  <Icon className="size-4 shrink-0" aria-hidden />
                  {t(item.labelKey)}
                </NavLink>
              )
            })}
          </nav>
        </SheetContent>
      </Sheet>

      <Button
        variant="ghost"
        size="icon"
        className="md:hidden"
        aria-label={t('appShell.topbar.openMenu')}
        onClick={() => setMobileOpen(true)}
      >
        <Menu />
      </Button>
      <span className="truncate text-base font-semibold tracking-tight md:hidden">
        {env.appName}
      </span>

      <div className="ml-auto flex items-center gap-1">
        {/* Emplacement du sélecteur d'athlète (F07) : réservé tant que la
            feature n'existe pas. */}
        <Button
          variant="ghost"
          size="icon"
          disabled
          aria-label={t('appShell.topbar.athleteSlot')}
          title={t('appShell.topbar.athleteSlot')}
        >
          <Users />
        </Button>
        {/* Cloche de notifications (F18). */}
        <Button
          variant="ghost"
          size="icon"
          disabled
          aria-label={t('appShell.topbar.notifications')}
          title={t('appShell.topbar.notifications')}
        >
          <Bell />
        </Button>
        <UserMenu />
      </div>
    </header>
  )
}
