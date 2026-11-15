import { Suspense } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, Outlet } from 'react-router'
import { Moon, Sun } from 'lucide-react'

import { LanguageSwitcher } from '@/components/LanguageSwitcher'
import { PageLoading } from '@/components/PageLoading'
import { Logo } from '@/components/Logo'
import { useTheme } from '@/components/theme/ThemeProvider'
import { Button } from '@/components/ui/button'
import { env } from '@/lib/env'

/** Bascule thème (même comportement que la vitrine). */
function ThemeToggle() {
  const { t } = useTranslation()
  const { resolved, setTheme } = useTheme()
  const next = resolved === 'dark' ? 'light' : 'dark'

  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={
        next === 'light' ? t('marketing.theme.toggleLight') : t('marketing.theme.toggleDark')
      }
      onClick={() => setTheme(next)}
    >
      {resolved === 'dark' ? <Sun /> : <Moon />}
    </Button>
  )
}

/**
 * Layout des pages d'authentification (F05) : colonne centrée sobre, logo en
 * tête, thème et langue accessibles sans quitter la page. Chaque page fournit
 * sa carte via `<AuthCard/>`.
 */
export function AuthLayout() {
  return (
    <div className="flex min-h-dvh flex-col bg-background">
      <header className="flex items-center justify-between px-4 py-4 sm:px-6">
        <Link to="/" className="flex items-center gap-2.5 rounded-full" aria-label={env.appName}>
          <Logo />
          <span className="text-base font-semibold tracking-tight">{env.appName}</span>
        </Link>
        <div className="flex items-center gap-1.5">
          <ThemeToggle />
          <LanguageSwitcher />
        </div>
      </header>

      <main className="flex flex-1 items-start justify-center px-4 pb-16 pt-6 sm:items-center sm:pt-0">
        {/* Les pages d'authentification sont chargées en différé (F05). */}
        <Suspense fallback={<PageLoading />}>
          <Outlet />
        </Suspense>
      </main>
    </div>
  )
}
