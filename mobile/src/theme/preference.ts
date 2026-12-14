import AsyncStorage from '@react-native-async-storage/async-storage';
import { type ColorSchemeName } from 'react-native';

/**
 * Préférence de thème : système / clair / sombre (miroir du ThemeProvider web).
 * La préférence est mémorisée ; l'accès au stockage est protégé par try/catch.
 */

export type ThemePreference = 'system' | 'light' | 'dark';

const STORAGE_KEY = 'emg.theme';

export async function loadThemePreference(): Promise<ThemePreference> {
  try {
    const stored = await AsyncStorage.getItem(STORAGE_KEY);
    if (stored === 'system' || stored === 'light' || stored === 'dark') return stored;
  } catch {
    // Stockage indisponible : on retombe sur la préférence système.
  }
  return 'system';
}

export async function saveThemePreference(preference: ThemePreference): Promise<void> {
  try {
    await AsyncStorage.setItem(STORAGE_KEY, preference);
  } catch {
    // Non bloquant : la préférence ne sera pas mémorisée.
  }
}

/** Résout le schéma effectif à partir de la préférence et du système. */
export function resolveColorScheme(
  preference: ThemePreference,
  system: ColorSchemeName | null,
): 'light' | 'dark' {
  if (preference === 'system') return system === 'dark' ? 'dark' : 'light';
  return preference;
}