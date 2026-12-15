import { StyleSheet, Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import { ApiError } from '@/api/client';
import { queryKeys } from '@/api/queryKeys';
import { useMuscleCatalog } from '@/features/exercises/useMuscleCatalog';
import { EmptyState, ErrorState, LoadingState, SectionTitle } from '@/components/ui';
import { errorKeyFromApiError } from '@/lib/apiErrors';
import { useTheme } from '@/theme/ThemeProvider';
import { spacing, typography } from '@/theme/tokens';

import { AssistantPanel } from './AssistantPanel';
import { InsightCard } from './InsightCard';
import { getInsights, type Insight } from './insightsApi';

/** Ordre fixe des insights renvoyés par le backend (feature 12). */
const INSIGHT_ORDER = ['muscle', 'movement', 'fatigue', 'balance', 'progress'] as const;

/**
 * Vue « Insights » d'une séance (F15, feature 12 backend) : lecture
 * structurée — 5 cartes dans l'ordre du contrat + assistant structuré. Le
 * panneau assistant gère lui-même son absence (404 → rien).
 */
export function InsightsTab({ sessionId }: { sessionId: string }) {
  const { t } = useTranslation();
  const { colors } = useTheme();

  const insightsQuery = useQuery({
    queryKey: queryKeys.sessionInsights(sessionId),
    queryFn: () => getInsights(sessionId),
  });

  const { data: catalog } = useMuscleCatalog();
  const muscleNames = catalog ? new Map(catalog.muscles.map((m) => [m.code, m.name])) : null;

  if (insightsQuery.isPending) {
    return <LoadingState message={t('common.loading')} />;
  }

  if (insightsQuery.isError) {
    const error = insightsQuery.error;
    // Séance non terminée (409) ou aucun run (404) : état vide honnête, pas d'erreur technique.
    if (
      error instanceof ApiError &&
      (error.code === 'session_not_completed' || error.code === 'no_run')
    ) {
      return (
        <EmptyState
          title={t('insights.title')}
          description={
            error.code === 'session_not_completed'
              ? t('insights.errors.notCompleted')
              : t('insights.errors.noRun')
          }
        />
      );
    }
    return (
      <ErrorState
        message={t(`errors.${errorKeyFromApiError(error)}`)}
        onRetry={() => void insightsQuery.refetch()}
        retryLabel={t('common.retry')}
      />
    );
  }

  const insights = insightsQuery.data.insights;
  const ordered: Insight[] = [
    ...INSIGHT_ORDER.map((type) => insights.find((i) => i.type === type)).filter(
      (i): i is Insight => i !== undefined,
    ),
    // Types inattendus (évolution du contrat) : affichés en fin de liste.
    ...insights.filter((i) => !(INSIGHT_ORDER as readonly string[]).includes(i.type)),
  ];

  return (
    <View style={styles.stack}>
      <View>
        <SectionTitle>{t('insights.title')}</SectionTitle>
        <Text style={[styles.mutedText, { color: colors.mutedForeground }]}>
          {t('insights.description')}
        </Text>
        <Text style={[styles.mutedText, { color: colors.mutedForeground }]}>
          {t('insights.algorithmVersion', { version: insightsQuery.data.algorithm_version })}
        </Text>
      </View>

      {ordered.map((insight) => (
        <InsightCard key={insight.type} insight={insight} muscleNames={muscleNames} />
      ))}

      <AssistantPanel sessionId={sessionId} />
    </View>
  );
}

const styles = StyleSheet.create({
  stack: {
    gap: spacing.md,
  },
  mutedText: {
    ...typography.footnote,
  },
});