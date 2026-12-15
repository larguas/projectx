import { useState } from 'react';
import { ScrollView, StyleSheet } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';

import { api, toApiError } from '@/api/client';
import { queryKeys } from '@/api/queryKeys';
import { errorKeyFromApiError } from '@/lib/apiErrors';
import {
  Screen,
  ScreenHeader,
  Badge,
  EmptyState,
  ErrorState,
  LoadingState,
  SegmentedControl,
} from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { AnalysisTab } from '@/features/analytics/AnalysisTab';
import { InsightsTab } from '@/features/insights/InsightsTab';
import { SignalsTab } from '@/features/signals/SignalsTab';
import { AnnotationsTab } from '@/features/sessions/AnnotationsTab';
import { SessionSummaryTab } from '@/features/sessions/SessionSummaryTab';
import { spacing } from '@/theme/tokens';
import type { components } from '@/api/schema';

type SessionDetail = components['schemas']['SessionDetail'];

/** Onglets du détail de séance (ordre d'affichage, miroir du frontend). */
const TABS = ['summary', 'analysis', 'insights', 'signals', 'annotations', 'integrity'] as const;
type Tab = (typeof TABS)[number];

/**
 * Écran de détail d'une séance : onglets Résumé / Analyse / Insights /
 * Signaux / Annotations / Intégrité. Chaque vue affiche les données du
 * backend telles quelles (règle de contenu scientifique : jamais de
 * recalcul ni de différence affichée quand le backend interdit la comparaison).
 */
export default function SessionDetailScreen() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const [tab, setTab] = useState<Tab>('summary');
  const { colors } = useTheme();

  const query = useQuery({
    queryKey: queryKeys.session(id),
    enabled: !!id,
    queryFn: async () => {
      const { data, error, response } = await api.GET('/api/v1/sessions/{id}/', {
        params: { path: { id } },
      });
      if (error) throw toApiError(response.status, error);
      return data as SessionDetail;
    },
  });

  if (query.isPending) {
    return (
      <Screen>
        <ScreenHeader
          title={t('navigation.screens.sessionDetail')}
          onBack={() => router.back()}
          backLabel={t('common.back')}
        />
        <LoadingState message={t('common.loading')} />
      </Screen>
    );
  }

  if (query.isError || !query.data) {
    return (
      <Screen>
        <ScreenHeader
          title={t('navigation.screens.sessionDetail')}
          onBack={() => router.back()}
          backLabel={t('common.back')}
        />
        <ErrorState
          message={t(`errors.${errorKeyFromApiError(query.error)}`)}
          onRetry={() => void query.refetch()}
          retryLabel={t('common.retry')}
        />
      </Screen>
    );
  }

  const session = query.data;
  const statusLabel = t(`common.sessionStatus.${session.status}`);
  const statusTone =
    session.status === 'completed'
      ? 'success'
      : session.status === 'recording'
        ? 'volt'
        : session.status === 'failed' || session.status === 'cancelled'
          ? 'destructive'
          : 'neutral';

  return (
    <Screen>
      <ScreenHeader
        title={session.exercise?.name ?? t('navigation.screens.sessionDetail')}
        onBack={() => router.back()}
        backLabel={t('common.back')}
        right={<Badge label={statusLabel} tone={statusTone as never} />}
      />
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <SegmentedControl<Tab>
          value={tab}
          onChange={setTab}
          options={TABS.map((value) => ({
            value,
            label: t(`sessions.detail.tabs.${value}`),
          }))}
          style={styles.tabs}
        />

        {tab === 'summary' ? <SessionSummaryTab session={session} /> : null}
        {tab === 'analysis' ? <AnalysisTab sessionId={session.id} session={session} /> : null}
        {tab === 'insights' ? <InsightsTab sessionId={session.id} /> : null}
        {tab === 'signals' ? <SignalsTab sessionId={session.id} session={session} /> : null}
        {tab === 'annotations' ? (
          <AnnotationsTab sessionId={session.id} session={session} />
        ) : null}
        {tab === 'integrity' ? (
          // Miroir du frontend : emplacement prêt, aucune donnée inventée
          // (l'endpoint d'ingestion existe mais la vue reste à brancher).
          <EmptyState
            icon={<Ionicons name="shield-checkmark-outline" size={40} color={colors.mutedForeground} />}
            title={t('sessions.placeholders.integrityTitle')}
            description={t('sessions.placeholders.integrityMessage')}
          />
        ) : null}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  scroll: {
    paddingBottom: spacing.xxxl,
    gap: spacing.md,
  },
  tabs: {
    marginBottom: spacing.sm,
  },
});