import { Tabs } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';

import { RequireAuth } from '@/components/RequireAuth';
import { useTheme } from '@/theme/ThemeProvider';
import { radius } from '@/theme/tokens';

/**
 * Coque à onglets (style Apple × fitness) : Accueil, Séances (hub : liste des
 * séances + programmes), Capturer (bouton d'action central volt — acquisition
 * live), Progression, Profil.
 *
 * La bibliothèque d'exercices et les détails (séance, exercice, plan) sont des
 * routes de pile (retour natif), pas des onglets.
 *
 * Garde d'authentification : redirection vers le login si aucune session.
 */
export default function TabsLayout() {
  const { t } = useTranslation();
  const { colors } = useTheme();

  return (
    <RequireAuth>
      <Tabs
        screenOptions={{
          headerShown: false,
          tabBarActiveTintColor: colors.volt,
          tabBarInactiveTintColor: colors.mutedForeground,
          tabBarStyle: {
            backgroundColor: colors.card,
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
              <Ionicons
                name={focused ? 'pulse' : 'pulse-outline'}
                color={color as string}
                size={size}
              />
            ),
          }}
        />
        <Tabs.Screen
          name="live"
          options={{
            title: t('navigation.tabs.live'),
            // Bouton d'action central : pastille volt pleine (la capture est
            // l'action signature de l'app — miroir du bouton « capture »
            // d'OpenGym).
            tabBarIcon: ({ size }) => (
              <Ionicons
                name="bluetooth"
                color={colors.voltForeground}
                size={size - 4}
                style={{
                  backgroundColor: colors.volt,
                  borderRadius: radius.full,
                  padding: 6,
                }}
              />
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