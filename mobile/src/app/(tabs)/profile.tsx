import { useRef, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { ScrollViewInstance } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';

import {
  Screen,
  ScreenHeader,
  Card,
  Button,
  SectionTitle,
  SegmentedControl,
  SettingsGroup,
  Badge,
  type SettingsItem,
} from '@/components/ui';
import { useScrollToTopOnTabPress } from '@/hooks/useScrollToTopOnTabPress';
import { useAuth } from '@/auth/useAuth';
import { useMyAthlete } from '@/hooks/useMyAthlete';
import { setLanguage, type AppLanguage } from '@/i18n';
import { resolveMediaUrl } from '@/features/exercises/exerciseApi';
import { env } from '@/lib/env';
import { useTheme } from '@/theme/ThemeProvider';
import type { ThemePreference } from '@/theme/preference';
import { radius, spacing, typography } from '@/theme/tokens';

/**
 * Onglet « Profil » — le hub du compte (miroir des Réglages d'iOS) : identité,
 * préférences (thème, langue), puis accès direct aux fonctionnalités de suivi,
 * coach, compte et confidentialité. La bibliothèque et la gestion du matériel
 * (capteurs, exercices, entraînements prédefinis, activations) vivent dans le
 * hub Réglages (`/settings`).
 */
export default function ProfileScreen() {
  const { t, i18n } = useTranslation();
  const { colors, preference, setPreference } = useTheme();
  const { user, signOut } = useAuth();
  const { athlete } = useMyAthlete();
  const router = useRouter();
  const [loggingOut, setLoggingOut] = useState(false);
  const scrollRef = useRef<ScrollViewInstance>(null);
  useScrollToTopOnTabPress(scrollRef);

  // Navigation des lignes du hub (SettingsGroup est présentationnel).
  const navigate = (href: string) => router.push(href as never);

  const currentLanguage: AppLanguage = i18n.language === 'en' ? 'en' : 'fr';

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
  const photoUrl = resolveMediaUrl(athlete?.photo, env.apiBaseUrl);

  // Sections du hub (libellés via `navigation.screens.*`, déjà traduits).
  const trackingItems: SettingsItem[] = [
    { href: '/settings/body-weight', icon: 'scale', label: t('navigation.screens.bodyWeight') },
    { href: '/settings/measurements', icon: 'resize', label: t('navigation.screens.measurements') },
    { href: '/settings/comparisons', icon: 'git-compare', label: t('navigation.screens.comparisons') },
    { href: '/settings/reports', icon: 'document-text', label: t('navigation.screens.reports') },
  ];
  const coachItems: SettingsItem[] = [
    { href: '/settings/coach', icon: 'ribbon', label: t('navigation.screens.coachSpace') },
    { href: '/settings/coach-ai', icon: 'sparkles', label: t('navigation.screens.coachAi') },
  ];
  const accountItems: SettingsItem[] = [
    { href: '/settings/account/profile', icon: 'person', label: t('navigation.screens.accountSport') },
    { href: '/settings/account/security', icon: 'lock-closed', label: t('navigation.screens.accountSecurity') },
    { href: '/settings/account/sharing', icon: 'share-social', label: t('navigation.screens.accountSharing') },
    { href: '/settings/account/teams', icon: 'people', label: t('navigation.screens.accountTeams') },
    { href: '/settings/account/billing', icon: 'card', label: t('navigation.screens.accountBilling') },
    { href: '/settings/account/clients', icon: 'laptop', label: t('navigation.screens.accountClients') },
  ];
  const privacyItems: SettingsItem[] = [
    { href: '/settings/privacy/history', icon: 'time', label: t('navigation.screens.privacyHistory') },
    { href: '/settings/privacy/consents', icon: 'checkbox', label: t('navigation.screens.privacyConsents') },
    { href: '/settings/privacy/export', icon: 'download', label: t('navigation.screens.privacyExport') },
    { href: '/settings/privacy/delete', icon: 'trash', label: t('navigation.screens.privacyDelete') },
  ];

  return (
    <Screen>
      <ScreenHeader title={t('navigation.tabs.profile')} />
      <ScrollView ref={scrollRef} contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        {/* Identité */}
        <Card>
          <View style={styles.identityRow}>
            {photoUrl ? (
              <Image
                source={{ uri: photoUrl }}
                style={[styles.avatar, { borderRadius: radius.full }]}
                contentFit="cover"
                transition={200}
              />
            ) : (
              <View style={[styles.avatar, { backgroundColor: colors.muted }]}>
                <Ionicons name="person" size={28} color={colors.mutedForeground} />
              </View>
            )}
            <View style={styles.identityInfo}>
              <Text style={[styles.name, { color: colors.foreground }]}>{displayName}</Text>
              <Text style={[styles.email, { color: colors.mutedForeground }]}>{user?.email}</Text>
              {athlete?.sport ? (
                <View style={styles.sportRow}>
                  <Badge label={athlete.sport} tone="volt" />
                </View>
              ) : null}
            </View>
          </View>
        </Card>

        {/* Préférences : thème + langue (segmentés iOS). */}
        <SectionTitle>{t('screens.profile.appearance')}</SectionTitle>
        <Card>
          <Text style={[styles.rowLabel, { color: colors.foreground }]}>
            {t('screens.profile.theme')}
          </Text>
          <SegmentedControl<ThemePreference>
            options={[
              { value: 'system', label: t('screens.profile.themeSystem') },
              { value: 'light', label: t('screens.profile.themeLight') },
              { value: 'dark', label: t('screens.profile.themeDark') },
            ]}
            value={preference}
            onChange={setPreference}
          />
          <Text style={[styles.rowLabel, styles.rowLabelSpaced, { color: colors.foreground }]}>
            {t('screens.profile.language')}
          </Text>
          <SegmentedControl<AppLanguage>
            options={[
              { value: 'fr', label: t('screens.profile.french') },
              { value: 'en', label: t('screens.profile.english') },
            ]}
            value={currentLanguage}
            onChange={setLanguage}
          />
        </Card>

        {/* Hub : suivi, coach, compte, confidentialité. */}
        <SettingsGroup title={t('settings.tracking')} items={trackingItems} onNavigate={navigate} />
        <SettingsGroup title={t('settings.sectionCoach')} items={coachItems} onNavigate={navigate} />
        <SettingsGroup title={t('settings.sectionAccount')} items={accountItems} onNavigate={navigate} />
        <SettingsGroup title={t('settings.sectionPrivacy')} items={privacyItems} onNavigate={navigate} />

        {/* Bibliothèque & matériel (capteurs, exercices, entraînements,
            notifications, imports, activation) : hub Réglages. */}
        <Button
          title={t('settings.title')}
          icon={<Ionicons name="settings-outline" size={18} color={colors.foreground} />}
          variant="secondary"
          onPress={() => router.push('/settings')}
          fullWidth
          style={styles.settingsButton}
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
    gap: spacing.xs,
  },
  name: {
    ...typography.subheading,
  },
  email: {
    ...typography.footnote,
  },
  sportRow: {
    flexDirection: 'row',
  },
  rowLabel: {
    ...typography.callout,
    fontWeight: '600',
    marginBottom: spacing.md,
  },
  rowLabelSpaced: {
    marginTop: spacing.lg,
  },
  settingsButton: {
    marginBottom: spacing.md,
  },
});
