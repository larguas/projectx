import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { Screen, ScreenHeader, Card, LoadingState, ErrorState } from '@/components/ui';
import { ProgressCard } from '@/features/progress/ProgressCard';
import { useDashboardSummary } from '@/features/dashboard';
import { useMyAthlete } from '@/hooks/useMyAthlete';
import { errorKeyFromApiError } from '@/lib/apiErrors';
import { useTheme } from '@/theme/ThemeProvider';
import { spacing, typography } from '@/theme/tokens';

/**
 * Onglet « Progression » : la courbe d'indicateur sur la période choisie
 * (`GET /athletes/{pk}/progress/` — un point par séance terminée ET analysée),
 * avec un rappel d'activité en tête (compteurs 7/30/90 jours de la synthèse,
 * déjà en cache depuis l'accueil).
 *
 * Les valeurs, niveaux de comparabilité, baseline et réserves viennent
 * UNIQUEMENT du backend : le mobile affine et affiche, il ne recalcule rien
 * (règles F12/F14 portées du frontend).
 */
export default function ProgressScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();

  const { athlete, isLoading: athleteLoading, isError: athleteError, refetch: refetchAthlete } =
    useMyAthlete();
  // Synthèse par défaut (month/rms) : seuls les compteurs d'activité servent
  // ici ; la requête partage le cache de l'accueil.
  const summaryQuery = useDashboardSummary(athlete?.id ?? null);

  const isRefreshing = summaryQuery.isRefetching;
  const refetch = () => {
    void summaryQuery.refetch();
    void refetchAthlete();
  };

  return (
    <Screen>
      <ScreenHeader title={t('navigation.screens.progress')} />
      <ScrollView
        contentContainerStyle={styles.scroll}
        refreshControl={
          <RefreshControl refreshing={isRefreshing} tintColor={colors.volt} onRefresh={refetch} />
        }
        showsVerticalScrollIndicator={false}
      >
        {athleteLoading || summaryQuery.isPending ? (
          <LoadingState message={t('common.loading')} />
        ) : athleteError || summaryQuery.isError ? (
          <ErrorState
            message={t(`errors.${errorKeyFromApiError(athleteError ?? summaryQuery.error)}`)}
            onRetry={refetch}
            retryLabel={t('common.retry')}
          />
        ) : (
          <>
            {/* Rappel d'activité (compteurs backend, fenêtre glissante). */}
            <Card flush style={styles.activityCard}>
              <View style={styles.activityRow}>
                <ActivityStat
                  label={t('dashboard.stats.sessionsLast7Days')}
                  value={summaryQuery.data?.sessions.count_7d ?? 0}
                />
                <View style={[styles.activityDivider, { backgroundColor: colors.border }]} />
                <ActivityStat
                  label={t('dashboard.stats.sessionsLast30Days')}
                  value={summaryQuery.data?.sessions.count_30d ?? 0}
                />
                <View style={[styles.activityDivider, { backgroundColor: colors.border }]} />
                <ActivityStat
                  label={t('dashboard.stats.sessionsLast90Days')}
                  value={summaryQuery.data?.sessions.count_90d ?? 0}
                />
              </View>
            </Card>

            {/* Courbe de progression (indicateur + période, détail du point). */}
            <ProgressCard athleteId={athlete?.id ?? null} />
          </>
        )}
      </ScrollView>
    </Screen>
  );
}

/** Compteur d'activité compact (valeur + libellé court). */
function ActivityStat({ label, value }: { label: string; value: number }) {
  const { colors } = useTheme();
  return (
    <View style={styles.activityStat}>
      <Text style={[styles.activityValue, { color: colors.foreground }]}>{value}</Text>
      <Text style={[styles.activityLabel, { color: colors.mutedForeground }]} numberOfLines={2}>
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  scroll: {
    paddingBottom: spacing.xxxl,
  },
  activityCard: {
    marginBottom: spacing.lg,
  },
  activityRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
  },
  activityStat: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: spacing.md,
    gap: 2,
  },
  activityDivider: {
    width: StyleSheet.hairlineWidth,
    marginVertical: spacing.sm,
  },
  activityValue: {
    ...typography.title,
  },
  activityLabel: {
    ...typography.caption,
    fontSize: 11,
    textAlign: 'center',
  },
});
