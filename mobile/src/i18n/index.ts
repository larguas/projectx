import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Localization from 'expo-localization';
import { createInstance } from 'i18next';
import { initReactI18next } from 'react-i18next';

import { en } from './locales/en';
import { fr } from './locales/fr';

/**
 * i18n — fr par défaut, en prévu dès le départ (règle frontend : aucun texte
 * en dur dans les composants). La langue est détectée depuis le réglage
 * système de l'appareil puis mémorisée ( AsyncStorage ).
 */

export type AppLanguage = 'fr' | 'en';

/** Instance dédiée (pas d'instance globale i18next). */
const i18n = createInstance();

const STORAGE_KEY = 'emg.language';

/** Détermine la langue de départ : mémorisée → système → fr. */
async function detectLanguage(): Promise<AppLanguage> {
  try {
    const stored = await AsyncStorage.getItem(STORAGE_KEY);
    if (stored === 'fr' || stored === 'en') return stored;
  } catch {
    // Stockage indisponible : détection système.
  }
  const device = Localization.getLocales()[0]?.languageCode;
  return device === 'en' ? 'en' : 'fr';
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
    fallbackLng: 'fr',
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

/** Bascule fr/en (mémorisée par l'écouteur `languageChanged`). */
export function setLanguage(language: AppLanguage): void {
  void i18n.changeLanguage(language);
}

export { i18n };