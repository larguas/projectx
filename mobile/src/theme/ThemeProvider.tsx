import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Appearance, type ColorSchemeName } from 'react-native';

import { darkColors, lightColors, type ThemeColors } from './tokens';
import {
  loadThemePreference,
  resolveColorScheme,
  saveThemePreference,
  type ThemePreference,
} from './preference';

/**
 * Thème clair/sombre : suit le système, commutable, préférence mémorisée.
 * Fournit les tokens (`colors`) et la préférence aux composants.
 */

interface ThemeContextValue {
  /** Tokens de couleurs du thème effectif. */
  colors: ThemeColors;
  /** Thème effectif résolu. */
  scheme: 'light' | 'dark';
  /** Préférence choisie par l'utilisateur (system/light/dark). */
  preference: ThemePreference;
  /** Change et mémorise la préférence. */
  setPreference: (preference: ThemePreference) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [preference, setPreferenceState] = useState<ThemePreference>('system');
  // `getColorScheme()` peut retourner null (plateforme sans support).
  const [systemScheme, setSystemScheme] = useState<ColorSchemeName | null>(
    Appearance.getColorScheme(),
  );

  useEffect(() => {
    let mounted = true;
    loadThemePreference().then((stored) => {
      if (mounted) setPreferenceState(stored);
    });
    const subscription = Appearance.addChangeListener(({ colorScheme }) => {
      setSystemScheme(colorScheme);
    });
    return () => {
      mounted = false;
      subscription.remove();
    };
  }, []);

  const setPreference = useCallback((next: ThemePreference) => {
    setPreferenceState(next);
    void saveThemePreference(next);
  }, []);

  const scheme = resolveColorScheme(preference, systemScheme);

  const value = useMemo<ThemeContextValue>(
    () => ({
      colors: scheme === 'dark' ? darkColors : lightColors,
      scheme,
      preference,
      setPreference,
    }),
    [scheme, preference, setPreference],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

/** Hook d'accès aux tokens et au thème (doit être sous `<ThemeProvider>`). */
export function useTheme(): ThemeContextValue {
  const context = useContext(ThemeContext);
  if (!context) throw new Error('useTheme doit être utilisé dans <ThemeProvider>');
  return context;
}