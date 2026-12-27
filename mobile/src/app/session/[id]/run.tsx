import { ScrollView, StyleSheet } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useLocalSearchParams, useRouter } from 'expo-router';

import { Screen, ScreenHeader } from '@/components/ui';
import { SessionRunPanel } from '@/features/sessions/run/SessionRunPanel';
import { spacing } from '@/theme/tokens';

/**
 * Écran « Séance guidée » (lecteur F10, portage mobile de
 * `/app/sessions/:id/run`) : écran fin — la logique vit dans
 * `features/sessions/run/`. Entrée depuis le détail de séance quand la séance
 * porte un plan.
 */
export default function SessionRunScreen() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();

  return (
    <Screen>
      <ScreenHeader
        title={t('sessionRun.title')}
        onBack={() => router.back()}
        backLabel={t('sessionRun.back')}
      />
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        {id ? <SessionRunPanel sessionId={id} /> : null}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  scroll: {
    paddingBottom: spacing.xxxl,
    gap: spacing.md,
  },
});