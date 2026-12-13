import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, Outlet, useLocation, useNavigate } from 'react-router'
import { Menu, Moon, Sun, X } from 'lucide-react'

import { LanguageSwitcher } from '@/components/LanguageSwitcher'
import { Logo } from '@/components/Logo'
import { prefersReducedMotion } from '@/components/motion/Reveal'
import { useTheme } from '@/components/theme/ThemeProvider'
import { Button } from '@/components/ui/button'
import { useAuth } from '@/features/authentication/useAuth'
import { marketingAuthHref, useMarketingNext } from '@/components/marketing/useMarketingNext'
import { env } from '@/lib/env'

/** Liens d'ancre de la page d'accueil (les cibles existent sur `/`). */
const ANCHORS = [
  { id: 'produit', key: 'marketing.nav.product' },
  { id: 'application', key: 'marketing.nav.app' },
  { id: 'coachs', key: 'marketing.nav.coaches' },
  { id: 'tarifs', key: 'marketing.nav.pricing' },
  { id: 'faq', key: 'marketing.nav.faq' },
] as const

/** Bascule thème clair/sombre (icône = état cible, libellé explicite). */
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
 * Layout du site vitrine (F04) : en-tête fixe translucide (flou), pied de
 * page, thème et sélecteur de langue. Les liens d'ancre font défiler en fluide
 * (désactivé avec `prefers-reduced-motion`, cf. globals.css) et placent le
 * focus sur la section cible pour les lecteurs d'écran.
 */
export function MarketingLayout() {
  const { t } = useTranslation()
  const location = useLocation()
  const navigate = useNavigate()
  const [menuOpen, setMenuOpen] = useState(false)

  // FERMER LE MENU : à chaque navigation et sur Échap (clavier).
  useEffect(() => {
    setMenuOpen(false)
  }, [location.pathname, location.search])

  useEffect(() => {
    if (!menuOpen) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [menuOpen])

  /** Défilement fluide vers une ancre + focus de la cible (accessibilité). */
  const scrollToAnchor = (event: React.MouseEvent<HTMLAnchorElement>) => {
    const hash = event.currentTarget.getAttribute('href') ?? ''
    if (!hash.startsWith('#')) return
    const target = document.getElementById(hash.slice(1))
    if (!target) {
      // La section n'existe pas sur cette page : on l'ouvre depuis l'accueil.
      event.preventDefault()
      navigate(`/${hash}`)
      return
    }
    event.preventDefault()
    window.history.pushState(null, '', `${window.location.pathname}${hash}`)
    target.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' })
    target.focus({ preventScroll: true })
    setMenuOpen(false)
  }

  // F05 : connecté → « Ouvrir l'application » ; sinon connexion / inscription.
  const { status } = useAuth()
  const authenticated = status === 'authenticated'
  const next = useMarketingNext()
  const loginHref = marketingAuthHref('/login', next)
  const registerHref = marketingAuthHref('/register', next)

  return (
    <div className="flex min-h-screen flex-col">
      <a
        href="#contenu"
        onClick={(event) => {
          event.preventDefault()
          document.getElementById('contenu')?.focus({ preventScroll: true })
        }}
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-60 focus:rounded-full focus:bg-card focus:px-4 focus:py-2 focus:text-sm focus:shadow-popover"
      >
        {t('marketing.nav.skipToContent')}
      </a>

      <header className="glass fixed inset-x-0 top-0 z-50 border-b border-border/60">
        <div className="mx-auto flex h-16 w-full max-w-(--container-marketing) items-center justify-between gap-4 px-4 sm:px-6">
          <Link
            to="/"
            className="flex shrink-0 items-center gap-2.5 rounded-full"
            aria-label={env.appName}
          >
            <Logo />
            <span className="text-base font-semibold tracking-tight">{env.appName}</span>
          </Link>

          {/* Navigation par ancre (desktop ≥ lg : cinq ancres + actions ne
              tiennent pas dans l'en-tête sous 1024 px — le menu compact prend
              le relais en dessous). */}
          <nav
            className="hidden items-center gap-1 lg:flex"
            aria-label={t('marketing.nav.sectionsLabel')}
          >
            {ANCHORS.map((anchor) => (
              <a
                key={anchor.id}
                href={`#${anchor.id}`}
                onClick={scrollToAnchor}
                className="rounded-full px-3.5 py-2 text-sm text-muted-foreground transition-colors duration-(--duration-fast) hover:text-foreground"
              >
                {t(anchor.key)}
              </a>
            ))}
          </nav>

          <div className="hidden items-center gap-1.5 lg:flex">
            <ThemeToggle />
            <LanguageSwitcher />
            {authenticated ? (
              <Button asChild size="sm">
                <Link to="/app">{t('marketing.nav.openApp')}</Link>
              </Button>
            ) : (
              <>
                <Button asChild variant="ghost" size="sm">
                  <Link to={loginHref}>{t('marketing.nav.login')}</Link>
                </Button>
                <Button asChild size="sm">
                  <Link to={registerHref}>{t('marketing.nav.start')}</Link>
                </Button>
              </>
            )}
          </div>

          {/* Actions compactes (tablette et mobile). */}
          <div className="flex items-center gap-1 lg:hidden">
            <ThemeToggle />
            <Button
              variant="ghost"
              size="icon"
              aria-expanded={menuOpen}
              aria-controls="menu-mobile"
              aria-label={menuOpen ? t('marketing.nav.menuClose') : t('marketing.nav.menuOpen')}
              onClick={() => setMenuOpen((open) => !open)}
            >
              {menuOpen ? <X /> : <Menu />}
            </Button>
          </div>
        </div>

        {/* Menu mobile déroulant. */}
        {menuOpen && (
          <nav
            id="menu-mobile"
            className="flex flex-col gap-1 border-t border-border/60 px-4 pb-5 pt-2 lg:hidden"
          >
            {ANCHORS.map((anchor) => (
              <a
                key={anchor.id}
                href={`#${anchor.id}`}
                onClick={scrollToAnchor}
                className="rounded-lg px-3 py-2.5 text-base font-medium hover:bg-accent"
              >
                {t(anchor.key)}
              </a>
            ))}
            <div className="mt-3 flex flex-col gap-2 border-t border-border/60 pt-4">
              <LanguageSwitcher />
              {authenticated ? (
                <Button asChild className="w-full">
                  <Link to="/app">{t('marketing.nav.openApp')}</Link>
                </Button>
              ) : (
                <>
                  <Button asChild variant="secondary" className="w-full">
                    <Link to={loginHref}>{t('marketing.nav.login')}</Link>
                  </Button>
                  <Button asChild className="w-full">
                    <Link to={registerHref}>{t('marketing.nav.start')}</Link>
                  </Button>
                </>
              )}
            </div>
          </nav>
        )}
      </header>

      <main id="contenu" tabIndex={-1} className="flex-1 pt-16 outline-none">
        <Outlet />
      </main>

      <footer className="border-t border-border/60">
        <div className="mx-auto grid w-full max-w-(--container-marketing) gap-10 px-4 py-12 sm:grid-cols-3 sm:px-6">
          <nav aria-label={t('marketing.footer.productTitle')} className="flex flex-col gap-2.5">
            <h2 className="text-sm font-semibold">{t('marketing.footer.productTitle')}</h2>
            {ANCHORS.map((anchor) => (
              <a
                key={anchor.id}
                href={`#${anchor.id}`}
                onClick={scrollToAnchor}
                className="w-fit text-sm text-muted-foreground transition-colors duration-(--duration-fast) hover:text-foreground"
              >
                {t(anchor.key)}
              </a>
            ))}
          </nav>

          <nav aria-label={t('marketing.footer.legalTitle')} className="flex flex-col gap-2.5">
            <h2 className="text-sm font-semibold">{t('marketing.footer.legalTitle')}</h2>
            <Link
              to="/legal/mentions"
              className="w-fit text-sm text-muted-foreground transition-colors duration-(--duration-fast) hover:text-foreground"
            >
              {t('marketing.footer.mentions')}
            </Link>
            <Link
              to="/legal/confidentialite"
              className="w-fit text-sm text-muted-foreground transition-colors duration-(--duration-fast) hover:text-foreground"
            >
              {t('marketing.footer.privacy')}
            </Link>
            <Link
              to="/legal/cgu"
              className="w-fit text-sm text-muted-foreground transition-colors duration-(--duration-fast) hover:text-foreground"
            >
              {t('marketing.footer.terms')}
            </Link>
          </nav>

          <div className="flex flex-col gap-2.5">
            <h2 className="text-sm font-semibold">{t('marketing.footer.contactTitle')}</h2>
            {/* Pas d'endpoint backend pour l'instant : lien mailto (F04). */}
            <a
              href={`mailto:${t('marketing.footer.contactEmail')}`}
              className="w-fit text-sm text-muted-foreground transition-colors duration-(--duration-fast) hover:text-foreground"
            >
              {t('marketing.footer.contactAction')}
            </a>
          </div>
        </div>

        <div className="border-t border-border/60">
          <div className="mx-auto flex w-full max-w-(--container-marketing) flex-col gap-1.5 px-4 py-6 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between sm:px-6">
            <p>
              {t('marketing.footer.rights', { year: new Date().getFullYear(), app: env.appName })}
            </p>
            <p>{t('marketing.footer.provisional')}</p>
            {/* Crédit des photos auto-hébergées (licence libre, cf. docs/photo-credits.md). */}
            <p>{t('marketing.footer.photoCredit')}</p>
          </div>
        </div>
      </footer>
    </div>
  )
}
