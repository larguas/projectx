import { Stack } from 'expo-router';

import { RequireAuth } from '@/components/RequireAuth';
import { useTheme } from '@/theme/ThemeProvider';

/**
 * Pile des réglages et fonctionnalités secondaires (hub « Réglages » depuis
 * l'onglet Profil). Protégée par l'authentification ; en-têtes natifs.
 */
export default function SettingsLayout() {
  const { colors } = useTheme();

  return (
    <RequireAuth>
      <Stack
        screenOptions={{
          headerShown: true,
          headerStyle: { backgroundColor: colors.background },
          headerTintColor: colors.foreground,
          headerShadowVisible: false,
          animation: 'slide_from_right',
        }}
      >
        <Stack.Screen name="index" options={{ headerShown: false }} />
      </Stack>
    </RequireAuth>
  );
}