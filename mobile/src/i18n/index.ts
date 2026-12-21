import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Localization from 'expo-localization';
import { createInstance } from 'i18next';
import { initReactI18next } from 'react-i18next';
import { isAppLanguage, SOURCE_LANGUAGE, type AppLanguage } from '@i18n/languages';

import { en } from './locales/en';
import { fr } from './locales/fr';

/**
 * i18n — `en` est la langue source et par défaut (F25) ; `fr` suivi, puis
 * `es`/`ar` (phase 5). Règle : aucun texte en dur dans les composants. La
 * langue est détectée depuis le réglage système de l'appareil puis mémorisée
 * (AsyncStorage).
 */

export type { AppLanguage };

/** Instance dédiée (pas d'instance globale i18next). */
const i18n = createInstance();

const STORAGE_KEY = 'emg.language';

/** Détermine la langue de départ : mémorisée → système → `en` (source). */
async function detectLanguage(): Promise<AppLanguage> {
  try {
    const stored = await AsyncStorage.getItem(STORAGE_KEY);
    if (stored !== null && isAppLanguage(stored)) return stored;
  } catch {
    // Stockage indisponible : détection système.
  }
  const device = Localization.getLocales()[0]?.languageCode?.toLowerCase() ?? '';
  return isAppLanguage(device) ? device : SOURCE_LANGUAGE;
}

export async function initI18n(): Promise<typeof i18n> {
  const language = await detectLanguage();
  await i18n.use(initReactI18next).init({
    // Les registres `fr`/`en` contiennent déjà la clé `translation`
    // (voir `locales/<lng>/index.ts`) : on les passe tels quels — un
    // re-empilement `{ translation: fr }` doublerait l'imbrication et
    // `t()` ne résoudrait plus aucune clé (clés brutes affichées).
    resources: { fr, en },
    lng: language,
    fallbackLng: SOURCE_LANGUAGE,
    interpolation: { escapeValue: false },
    returnNull: false,
  });

  i18n.on('languageChanged', (lng) => {
    void AsyncStorage.setItem(STORAGE_KEY, lng).catch(() => {
      // Non bloquant.
    });
  });

  return i18n;
}

/** Bascule de langue (mémorisée par l'écouteur `languageChanged`). */
export function setLanguage(language: AppLanguage): void {
  void i18n.changeLanguage(language);
}

export { i18n };
