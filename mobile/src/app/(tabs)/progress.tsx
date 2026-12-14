import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import { api, toApiError } from '@/api/client';
import { queryKeys } from '@/api/queryKeys';
import { useSessionStore } from '@/auth/sessionStore';
import { errorKeyFromApiError } from '@/lib/apiErrors';
import { Screen, ScreenHeader, Card, LoadingState, ErrorState, EmptyState, SectionTitle } from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { spacing, typography } from '@/theme/tokens';
import type { components } from '@/api/schema';

type AthleteSummary = components['schemas']['AthleteSummary'];
type AthleteProfile = components['schemas']['AthleteProfile'];

/**
 * Écran « Progression » : tendance d'activité et répartition musculaire de
 * l'athlète courant. Les indicateurs viennent du backend (`summary`) — jamais
 * recalculés ni interprétés cliniquement côté client.
 */
export default function ProgressScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const user = useSessionStore((s) => s.user);

  const athletesQuery = useQuery({
    queryKey: queryKeys.athletes,
    queryFn: async () => {
      const { data, error, response } = await api.GET('/api/v1/athletes/');
      if (error) throw toApiError(response.status, error);
      return (data?.results ?? []) as AthleteProfile[];
    },
  });
  const myAthlete = athletesQuery.data?.find((a) => a.email === user?.email);

  const summaryQuery = useQuery({
    queryKey: myAthlete ? queryKeys.athleteSummary(myAthlete.id) : ['summary', 'none'],
    enabled: !!myAthlete,
    queryFn: async () => {
      const { data, error, response } = await api.GET('/api/v1/athletes/{athlete_pk}/summary/', {
        params: { path: { athlete_pk: myAthlete!.id } },
      });
      if (error) throw toApiError(response.status, error);
      return data as AthleteSummary;
    },
  });

  if (athletesQuery.isPending || summaryQuery.isPending) {
    return (
      <Screen>
        <ScreenHeader title={t('navigation.screens.progress')} />
        <LoadingState message={t('common.loading')} />
      </Screen>
    );
  }

  if (athletesQuery.isError || summaryQuery.isError) {
    return (
      <Screen>
        <ScreenHeader title={t('navigation.screens.progress')} />
        <ErrorState
          message={t(`errors.${errorKeyFromApiError(athletesQuery.error ?? summaryQuery.error)}`)}
          onRetry={() => {
            void athletesQuery.refetch();
            void summaryQuery.refetch();
          }}
          retryLabel={t('common.retry')}
        />
      </Screen>
    );
  }

  const summary = summaryQuery.data;
  const trend = summary?.trend;

  return (
    <Screen>
      <ScreenHeader title={t('navigation.screens.progress')} />
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        {!summary ? (
          <EmptyState title={t('navigation.screens.progress')} />
        ) : (
          <>
            {/* Activité 7 / 30 / 90 jours */}
            <SectionTitle>{t('navigation.tabs.progress')}</SectionTitle>
            <Card>
              <View style={styles.row}>
                <Metric label="7 j" value={String(summary.sessions.count_7d)} />
                <Metric label="30 j" value={String(summary.sessions.count_30d)} />
                <Metric label="90 j" value={String(summary.sessions.count_90d)} />
              </View>
            </Card>

            {/* Tendance */}
            {trend && trend.points.length > 0 ? (
              <>
                <SectionTitle>
                  {t('navigation.screens.progress')} · {trend.metric}
                </SectionTitle>
                <Card>
                  {trend.caveats.length > 0 ? (
                    <Text style={[styles.caveat, { color: colors.warning }]}>
                      {trend.caveats.join(' · ')}
                    </Text>
                  ) : null}
                  <Text style={[styles.hint, { color: colors.mutedForeground }]}>
                    {trend.points.length} {t('live.session.samples')}
                  </Text>
                </Card>
              </>
            ) : (
              <EmptyState title={t('navigation.screens.progress')} description={t('live.session.noSensorMessage')} />
            )}
          </>
        )}
      </ScrollView>
    </Screen>
  );
}

/** Metric compacte (valeur + label). */
function Metric({ label, value }: { label: string; value: string }) {
  const { colors } = useTheme();
  return (
    <View style={styles.metric}>
      <Text style={[styles.metricValue, { color: colors.foreground }]}>{value}</Text>
      <Text style={[styles.metricLabel, { color: colors.mutedForeground }]}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  scroll: {
    paddingBottom: spacing.xxxl,
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-around',
  },
  metric: {
    alignItems: 'center',
  },
  metricValue: {
    ...typography.heading,
  },
  metricLabel: {
    ...typography.footnote,
    marginTop: 2,
  },
  caveat: {
    ...typography.footnote,
    marginBottom: spacing.sm,
  },
  hint: {
    ...typography.footnote,
  },
});