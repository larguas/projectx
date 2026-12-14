import { Tabs } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';

import { RequireAuth } from '@/components/RequireAuth';
import { useTheme } from '@/theme/ThemeProvider';

/**
 * Coque à onglets (style Apple : bas de page flouté, icônes + libellés).
 * Cinq onglets : Accueil, Séances, Direct (acquisition live), Progression,
 * Profil. Le tab « Direct » est mis en avant (couleur volt).
 *
 * Garde d'authentification : redirection vers le login si aucune session.
 */
export default function TabsLayout() {
  const { t } = useTranslation();
  const { colors, scheme } = useTheme();

  return (
    <RequireAuth>
      <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.volt,
        tabBarInactiveTintColor: colors.mutedForeground,
        tabBarStyle: {
          backgroundColor: scheme === 'dark' ? '#0d0f15' : '#ffffff',
          borderTopColor: colors.border,
        },
        tabBarLabelStyle: {
          fontSize: 10,
          fontWeight: '600',
        },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: t('navigation.tabs.dashboard'),
          tabBarIcon: ({ color, size, focused }) => (
            <Ionicons name={focused ? 'home' : 'home-outline'} color={color as string} size={size} />
          ),
        }}
      />
      <Tabs.Screen
        name="sessions"
        options={{
          title: t('navigation.tabs.sessions'),
          tabBarIcon: ({ color, size, focused }) => (
            <Ionicons name={focused ? 'calendar' : 'calendar-outline'} color={color as string} size={size} />
          ),
        }}
      />
      <Tabs.Screen
        name="live"
        options={{
          title: t('navigation.tabs.live'),
          tabBarIcon: ({ color, size, focused }) => (
            <Ionicons name={focused ? 'bluetooth' : 'bluetooth-outline'} color={color as string} size={size} />
          ),
        }}
      />
      <Tabs.Screen
        name="progress"
        options={{
          title: t('navigation.tabs.progress'),
          tabBarIcon: ({ color, size, focused }) => (
            <Ionicons
              name={focused ? 'trending-up' : 'trending-up-outline'}
              color={color as string}
              size={size}
            />
          ),
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: t('navigation.tabs.profile'),
          tabBarIcon: ({ color, size, focused }) => (
            <Ionicons name={focused ? 'person' : 'person-outline'} color={color as string} size={size} />
          ),
        }}
      />
    </Tabs>
    </RequireAuth>
  );
}