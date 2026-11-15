import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'

/** Préférence utilisateur : suit le système, ou impose clair / sombre. */
export type ThemePreference = 'system' | 'light' | 'dark'

/** Thème effectivement appliqué (résolu). */
export type ResolvedTheme = 'light' | 'dark'

const STORAGE_KEY = 'theme'

interface ThemeContextValue {
  /** Préférence choisie par l'utilisateur. */
  theme: ThemePreference
  /** Thème résolu réellement appliqué sur <html>. */
  resolved: ResolvedTheme
  setTheme: (preference: ThemePreference) => void
}

const ThemeContext = createContext<ThemeContextValue | null>(null)

/** Lit la préférence mémorisée ; le stockage peut être indisponible (mode privé). */
function readStoredPreference(): ThemePreference | null {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY)
    return stored === 'light' || stored === 'dark' || stored === 'system' ? stored : null
  } catch {
    return null
  }
}

/** Thème imposé par le système (défaut clair si l'API est indisponible). */
function systemTheme(): ResolvedTheme {
  try {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  } catch {
    return 'light'
  }
}

/** Thème résolu déjà posé par le script d'avant-peinture de index.html. */
function initialResolvedTheme(): ResolvedTheme {
  if (typeof document === 'undefined') return 'light'
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'
}

/**
 * Applique la préférence de thème sur <html> (data-theme) et la mémorise.
 * Sans flash au chargement : index.html pose le thème avant la première peinture ;
 * ce composant ne fait que reprendre la main (bascule, suivi du système).
 */
export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<ThemePreference>(() => readStoredPreference() ?? 'system')
  const [resolved, setResolved] = useState<ResolvedTheme>(initialResolvedTheme)

  // Applique la préférence (ou le thème système) et synchronise <html>.
  useEffect(() => {
    const apply = theme === 'system' ? systemTheme() : theme
    document.documentElement.dataset.theme = apply
    setResolved(apply)
  }, [theme])

  // En mode « système », suit les changements de préférence du système.
  useEffect(() => {
    if (theme !== 'system') return
    let media: MediaQueryList | null = null
    try {
      media = window.matchMedia('(prefers-color-scheme: dark)')
    } catch {
      media = null
    }
    if (!media) return
    const onChange = () => {
      document.documentElement.dataset.theme = systemTheme()
      setResolved(systemTheme())
    }
    media.addEventListener('change', onChange)
    return () => media.removeEventListener('change', onChange)
  }, [theme])

  const setTheme = useCallback((preference: ThemePreference) => {
    setThemeState(preference)
    try {
      window.localStorage.setItem(STORAGE_KEY, preference)
    } catch {
      // Stockage indisponible (mode privé…) : la préférence reste pour la session.
    }
  }, [])

  const value = useMemo(() => ({ theme, resolved, setTheme }), [theme, resolved, setTheme])

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}

/** Accès au contexte de thème (à utiliser sous <ThemeProvider>). */
export function useTheme(): ThemeContextValue {
  const context = useContext(ThemeContext)
  if (!context) throw new Error('useTheme doit être utilisé sous <ThemeProvider>')
  return context
}
