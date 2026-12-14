import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { Screen, ScreenHeader, SectionTitle } from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing, typography } from '@/theme/tokens';
import type { ComponentProps } from 'react';

type IconName = ComponentProps<typeof Ionicons>['name'];

/** Entrée du hub : icône + libellé (clés i18n `navigation.screens.*`). */
interface HubEntry {
  href: string;
  icon: IconName;
  labelKey: string;
}

/**
 * Hub « Réglages » : point d'entrée de toutes les fonctionnalités secondaires
 * (miroir de la navigation du frontend web), regroupées par domaine.
 */
export default function SettingsHubScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const router = useRouter();

  const sections: { title: string; entries: HubEntry[] }[] = [
    {
      title: t('settings.library'),
      entries: [
        { href: '/settings/devices', icon: 'bluetooth', labelKey: 'navigation.screens.devices' },
        { href: '/settings/exercises', icon: 'barbell', labelKey: 'navigation.screens.exercises' },
        { href: '/settings/workouts', icon: 'list', labelKey: 'navigation.screens.workouts' },
        { href: '/settings/setups', icon: 'grid', labelKey: 'navigation.screens.setups' },
      ],
    },
    {
      title: t('settings.tracking'),
      entries: [
        { href: '/settings/body-weight', icon: 'scale', labelKey: 'navigation.screens.bodyWeight' },
        { href: '/settings/measurements', icon: 'resize', labelKey: 'navigation.screens.measurements' },
        { href: '/settings/comparisons', icon: 'git-compare', labelKey: 'navigation.screens.comparisons' },
        { href: '/settings/reports', icon: 'document-text', labelKey: 'navigation.screens.reports' },
      ],
    },
    {
      title: t('settings.sectionAccount'),
      entries: [
        { href: '/settings/account/profile', icon: 'person', labelKey: 'navigation.screens.accountSport' },
        { href: '/settings/account/security', icon: 'lock-closed', labelKey: 'navigation.screens.accountSecurity' },
        { href: '/settings/account/sharing', icon: 'share-social', labelKey: 'navigation.screens.accountSharing' },
        { href: '/settings/account/teams', icon: 'people', labelKey: 'navigation.screens.accountTeams' },
        { href: '/settings/account/billing', icon: 'card', labelKey: 'navigation.screens.accountBilling' },
        { href: '/settings/account/clients', icon: 'laptop', labelKey: 'navigation.screens.accountClients' },
      ],
    },
    {
      title: t('settings.sectionPrivacy'),
      entries: [
        { href: '/settings/privacy/history', icon: 'time', labelKey: 'navigation.screens.privacyHistory' },
        { href: '/settings/privacy/consents', icon: 'checkbox', labelKey: 'navigation.screens.privacyConsents' },
        { href: '/settings/privacy/export', icon: 'download', labelKey: 'navigation.screens.privacyExport' },
        { href: '/settings/privacy/delete', icon: 'trash', labelKey: 'navigation.screens.privacyDelete' },
      ],
    },
    {
      title: t('settings.other'),
      entries: [
        { href: '/settings/notifications', icon: 'notifications', labelKey: 'navigation.screens.notifications' },
        { href: '/settings/imports', icon: 'cloud-upload', labelKey: 'navigation.screens.imports' },
        { href: '/settings/coach', icon: 'ribbon', labelKey: 'navigation.screens.coachSpace' },
        { href: '/settings/coach-ai', icon: 'sparkles', labelKey: 'navigation.screens.coachAi' },
        { href: '/settings/activate', icon: 'flash', labelKey: 'navigation.screens.activate' },
      ],
    },
  ];

  return (
    <Screen>
      <ScreenHeader title={t('settings.title')} subtitle={t('settings.subtitle')} />
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        {sections.map((section) => (
          <View key={section.title}>
            <SectionTitle>{section.title}</SectionTitle>
            <View style={[styles.group, { backgroundColor: colors.card }]}>
              {section.entries.map((entry, index) => (
                <Pressable
                  key={entry.href}
                  onPress={() => router.push(entry.href as never)}
                  style={({ pressed }) => [
                    styles.row,
                    index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
                    pressed && { opacity: 0.7 },
                  ]}
                >
                  <View style={[styles.iconBox, { backgroundColor: colors.muted }]}>
                    <Ionicons name={entry.icon} size={18} color={colors.volt} />
                  </View>
                  <Text style={[styles.rowLabel, { color: colors.foreground }]}>
                    {t(entry.labelKey)}
                  </Text>
                  <Ionicons name="chevron-forward" size={16} color={colors.mutedForeground} />
                </Pressable>
              ))}
            </View>
          </View>
        ))}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  scroll: {
    paddingBottom: spacing.xxxl,
  },
  group: {
    borderRadius: radius.lg,
    overflow: 'hidden',
    marginBottom: spacing.lg,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    minHeight: 52,
  },
  iconBox: {
    width: 32,
    height: 32,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowLabel: {
    ...typography.callout,
    flex: 1,
  },
});