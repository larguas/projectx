import { useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { useAuth } from '@/auth/useAuth';
import { setLanguage, type AppLanguage } from '@/i18n';
import { useTheme } from '@/theme/ThemeProvider';
import type { ThemePreference } from '@/theme/preference';
import { Screen, ScreenHeader, Card, Button, SectionTitle } from '@/components/ui';
import { radius, spacing, typography } from '@/theme/tokens';

/**
 * Écran « Profil » : identité du compte, préférences (thème, langue) et
 * déconnexion. Point d'entrée des réglages du compte.
 */
export default function ProfileScreen() {
  const { t, i18n } = useTranslation();
  const { colors, preference, setPreference } = useTheme();
  const { user, signOut } = useAuth();
  const router = useRouter();
  const [loggingOut, setLoggingOut] = useState(false);

  const currentLanguage = (i18n.language as AppLanguage) === 'en' ? 'en' : 'fr';

  const onLogout = () => {
    Alert.alert(t('auth.logoutConfirm.title'), t('auth.logoutConfirm.message'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('auth.logout'),
        style: 'destructive',
        onPress: async () => {
          setLoggingOut(true);
          await signOut();
          setLoggingOut(false);
        },
      },
    ]);
  };

  const displayName =
    [user?.first_name, user?.last_name].filter(Boolean).join(' ') || user?.email || '';

  return (
    <Screen>
      <ScreenHeader title={t('navigation.tabs.profile')} />
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        {/* Identité */}
        <Card>
          <View style={styles.identityRow}>
            <View style={[styles.avatar, { backgroundColor: colors.muted }]}>
              <Ionicons name="person" size={28} color={colors.mutedForeground} />
            </View>
            <View style={styles.identityInfo}>
              <Text style={[styles.name, { color: colors.foreground }]}>{displayName}</Text>
              <Text style={[styles.email, { color: colors.mutedForeground }]}>{user?.email}</Text>
            </View>
          </View>
        </Card>

        {/* Thème */}
        <SectionTitle>{t('screens.profile.appearance')}</SectionTitle>
        <Card>
          <Text style={[styles.rowLabel, { color: colors.foreground }]}>
            {t('screens.profile.theme')}
          </Text>
          <View style={styles.segmentRow}>
            {(['system', 'light', 'dark'] as ThemePreference[]).map((option) => (
              <Button
                key={option}
                title={
                  option === 'system'
                    ? t('screens.profile.themeSystem')
                    : option === 'light'
                      ? t('screens.profile.themeLight')
                      : t('screens.profile.themeDark')
                }
                size="sm"
                variant={preference === option ? 'primary' : 'secondary'}
                onPress={() => setPreference(option)}
                style={{ flex: 1 }}
              />
            ))}
          </View>
        </Card>

        {/* Langue */}
        <Card>
          <Text style={[styles.rowLabel, { color: colors.foreground }]}>
            {t('screens.profile.language')}
          </Text>
          <View style={styles.segmentRow}>
            <Button
              title={t('screens.profile.french')}
              size="sm"
              variant={currentLanguage === 'fr' ? 'primary' : 'secondary'}
              onPress={() => setLanguage('fr')}
              style={{ flex: 1 }}
            />
            <Button
              title={t('screens.profile.english')}
              size="sm"
              variant={currentLanguage === 'en' ? 'primary' : 'secondary'}
              onPress={() => setLanguage('en')}
              style={{ flex: 1 }}
            />
          </View>
        </Card>

        {/* Réglages : hub des fonctionnalités secondaires. */}
        <Button
          title={t('settings.title')}
          icon={<Ionicons name="settings-outline" size={18} color={colors.foreground} />}
          variant="secondary"
          onPress={() => router.push('/settings')}
          fullWidth
        />

        {/* Déconnexion */}
        <Button
          title={t('auth.logout')}
          variant="destructive"
          onPress={onLogout}
          loading={loggingOut}
          fullWidth
        />
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  scroll: {
    paddingBottom: spacing.xxxl,
  },
  identityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.lg,
  },
  avatar: {
    width: 56,
    height: 56,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  identityInfo: {
    flex: 1,
  },
  name: {
    ...typography.subheading,
  },
  email: {
    ...typography.footnote,
    marginTop: 2,
  },
  rowLabel: {
    ...typography.callout,
    fontWeight: '600',
    marginBottom: spacing.md,
  },
  segmentRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
});