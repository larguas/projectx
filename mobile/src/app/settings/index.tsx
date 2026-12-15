import { ScrollView, StyleSheet } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useRouter } from 'expo-router';

import { Screen, ScreenHeader, SettingsGroup, type SettingsItem } from '@/components/ui';
import { spacing } from '@/theme/tokens';

/**
 * Hub « Réglages » — bibliothèque, capteurs et réglages applicatifs.
 *
 * Les fonctionnalités personnelles (suivi, coach, compte, confidentialité) et
 * les préférences (thème, langue) vivent désormais dans l'onglet **Profil** :
 * ce hub ne conserve que la gestion de la bibliothèque et du matériel, plus
 * les réglages applicatifs secondaires (notifications, imports, activation).
 */
export default function SettingsHubScreen() {
  const { t } = useTranslation();
  const router = useRouter();

  // Navigation des lignes du hub (SettingsGroup est présentationnel).
  const navigate = (href: string) => router.push(href as never);

  const libraryItems: SettingsItem[] = [
    { href: '/settings/devices', icon: 'bluetooth', label: t('navigation.screens.devices') },
    { href: '/settings/exercises', icon: 'barbell', label: t('navigation.screens.exercises') },
    { href: '/settings/workouts', icon: 'list', label: t('navigation.screens.workouts') },
    { href: '/settings/setups', icon: 'grid', label: t('navigation.screens.setups') },
  ];

  const otherItems: SettingsItem[] = [
    { href: '/settings/notifications', icon: 'notifications', label: t('navigation.screens.notifications') },
    { href: '/settings/imports', icon: 'cloud-upload', label: t('navigation.screens.imports') },
    { href: '/settings/activate', icon: 'flash', label: t('navigation.screens.activate') },
  ];

  return (
    <Screen>
      <ScreenHeader title={t('settings.title')} subtitle={t('settings.subtitle')} />
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <SettingsGroup title={t('settings.library')} items={libraryItems} onNavigate={navigate} />
        <SettingsGroup title={t('settings.other')} items={otherItems} onNavigate={navigate} />
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  scroll: {
    paddingBottom: spacing.xxxl,
  },
});
