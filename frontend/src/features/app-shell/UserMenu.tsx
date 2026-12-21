import { LogOut, UserRound } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'

import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useTheme, type ThemePreference } from '@/components/theme/ThemeProvider'
import { useAuth, type SessionUser } from '@/features/authentication/useAuth'
import { LANGUAGES, resolveLanguage } from '@i18n/languages'

/** Initiales de l'avatar (prénom + nom, repli sur l'e-mail). */
function initialsOf(user: SessionUser | null): string {
  if (!user) return '?'
  const fromName = [user.first_name, user.last_name]
    .map((part) => part?.trim().charAt(0).toUpperCase())
    .filter(Boolean)
    .join('')
  if (fromName) return fromName.slice(0, 2)
  return user.email.charAt(0).toUpperCase() || '?'
}

/**
 * Menu du compte (F05) : thème et langue dans le menu utilisateur, puis
 * déconnexion (appel `logout` côté backend, effacement local, redirection).
 */
export function UserMenu() {
  const { i18n, t } = useTranslation()
  const navigate = useNavigate()
  const { theme, setTheme } = useTheme()
  const { user, logout } = useAuth()
  const [signingOut, setSigningOut] = useState(false)

  const current = resolveLanguage(i18n.language)
  const nameParts = user ? [user.first_name, user.last_name].filter(Boolean).join(' ') : ''
  const displayName = nameParts || user?.email || ''

  const onSignOut = async () => {
    if (signingOut) return
    setSigningOut(true)
    try {
      await logout()
    } finally {
      // La session est déjà effacée localement : retour à la connexion
      // (le garde `RequireAuth` ferait de même sans cette navigation).
      navigate('/login', { replace: true })
    }
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        {/* Pas d'aria-label : le nom visible du compte est le libellé accessible.
            Sur mobile, où le nom n'est pas affiché, un span sr-only le garde
            dans le nom accessible (axe « label-content-name-mismatch »). */}
        <Button variant="ghost" size="sm" className="gap-2 px-2">
          <Avatar className="size-7">
            <AvatarImage src={user?.photo ?? undefined} alt="" />
            <AvatarFallback className="text-xs">{initialsOf(user)}</AvatarFallback>
          </Avatar>
          <span className="sr-only sm:hidden">{displayName}</span>
          <span className="hidden max-w-40 truncate text-sm font-medium sm:inline-block">
            {displayName}
          </span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel className="flex flex-col gap-0.5 px-2 py-1.5 font-normal">
          <span className="truncate text-sm font-medium text-foreground">{displayName}</span>
          {user ? (
            <span className="truncate text-xs text-muted-foreground">{user.email}</span>
          ) : null}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => navigate('/app/account')}>
          <UserRound className="size-4" aria-hidden />
          {t('appShell.topbar.userSpace')}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>{t('appShell.topbar.appearance')}</DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            <DropdownMenuRadioGroup
              value={theme}
              onValueChange={(value) => setTheme(value as ThemePreference)}
            >
              <DropdownMenuRadioItem value="system">
                {t('appShell.topbar.themeSystem')}
              </DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="light">
                {t('appShell.topbar.themeLight')}
              </DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="dark">
                {t('appShell.topbar.themeDark')}
              </DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        {/* Sélecteur de langue : registre partagé (F25/D8), noms natifs. */}
        <DropdownMenuRadioGroup
          value={current.code}
          onValueChange={(value) => void i18n.changeLanguage(value)}
          aria-label={t('language.select')}
        >
          {LANGUAGES.map((language) => (
            <DropdownMenuRadioItem key={language.code} value={language.code}>
              {language.label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem disabled={signingOut} onClick={() => void onSignOut()}>
          <LogOut className="size-4" aria-hidden />
          {signingOut ? t('appShell.topbar.signingOut') : t('appShell.topbar.signOut')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
