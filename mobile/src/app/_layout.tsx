import { useEffect, useState } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';

import { queryClient } from '@/api/queryClient';
import { restoreSession } from '@/auth/restoreSession';
import { initI18n } from '@/i18n';
import { ThemeProvider } from '@/theme/ThemeProvider';

import { BootScreen } from '@/components/BootScreen';

/**
 * Layout racine de l'application (Expo Router).
 *
 * Rôle :
 * 1. monter les providers (Query, Theme, Gesture, SafeArea) ;
 * 2. initialiser i18n (async) derrière un splash ;
 * 3. restaurer la session au démarrage ;
 * 4. exposer les deux groupes de routes — `(auth)` et `(tabs)` — dont les
 *    layouts respectifs redirigent selon l'état de session (SessionGate).
 *
 * Le Splash Screen natif est masqué une fois i18n + session prêts.
 */

// Garde le splash natif visible pendant l'initialisation.
SplashScreen.preventAutoHideAsync().catch(() => {
  // Déjà masqué (rechargement à froid) : non bloquant.
});

export default function RootLayout() {
  const [i18nReady, setI18nReady] = useState(false);

  // Initialisation i18n + restauration de session (une seule fois).
  useEffect(() => {
    let cancelled = false;
    (async () => {
      await initI18n();
      await restoreSession();
      if (!cancelled) setI18nReady(true);
    })().catch((error) => {
      // Même en cas d'échec, on débloque l'UI (état déconnecté) — mais on
      // journalise pour que la cause ne soit jamais silencieuse.
      console.error('[boot] initialisation incomplète :', error);
      if (!cancelled) setI18nReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Masque le splash natif dès que tout est prêt.
  useEffect(() => {
    if (i18nReady) {
      SplashScreen.hideAsync().catch(() => {});
    }
  }, [i18nReady]);

  // Pendant l'initialisation : écran de démarrage (aucun routage).
  if (!i18nReady) {
    return (
      <GestureHandlerRootView style={{ flex: 1 }}>
        <BootScreen />
      </GestureHandlerRootView>
    );
  }

  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <SafeAreaProvider>
          <StatusBar style="auto" />
          <Stack screenOptions={{ headerShown: false }}>
            <Stack.Screen name="(auth)" />
            <Stack.Screen name="(tabs)" />
          </Stack>
        </SafeAreaProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}