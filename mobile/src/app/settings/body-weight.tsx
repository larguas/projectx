import { useState } from 'react';
import {
  Alert,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Ionicons } from '@expo/vector-icons';

import { api, toApiError } from '@/api/client';
import { queryKeys } from '@/api/queryKeys';
import { useMyAthlete } from '@/hooks/useMyAthlete';
import { errorKeyFromApiError } from '@/lib/apiErrors';
import { parseIsoDateLocal } from '@/features/body-weight/bodyWeightForm';
import { WeightEntrySheet } from '@/features/body-weight/WeightEntrySheet';
import { WeightPlanSheet } from '@/features/body-weight/WeightPlanSheet';
import {
  Screen,
  ScreenHeader,
  Card,
  SectionTitle,
  Button,
  LoadingState,
  ErrorState,
  EmptyState,
} from '@/components/ui';
import { AreaChart } from '@/components/charts';
import { useTheme } from '@/theme/ThemeProvider';
import { spacing, typography } from '@/theme/tokens';
import type { components } from '@/api/schema';

type WeightEntry = components['schemas']['WeightEntry'];
type BodyWeightProgress = components['schemas']['BodyWeightProgress'];
type WeightPlan = components['schemas']['WeightPlan'];

/** Formate une masse (Intl selon la langue active — jamais de recalcul). */
function formatMass(value: number, language: string): string {
  return new Intl.NumberFormat(language, { maximumFractionDigits: 1 }).format(value);
}

/**
 * Formate une date ISO (YYYY-MM-DD) selon la langue active. Le parsing est
 * manuel (fuseau local) : `new Date('AAAA-MM-JJ')` est parsé en UTC et ferait
 * glisser le jour affiché à un offset négatif.
 */
function formatDate(iso: string, language: string, style: 'medium' | 'dayMonth'): string {
  const date = parseIsoDateLocal(iso);
  if (!date) return iso;
  const options =
    style === 'medium'
      ? { dateStyle: 'medium' as const }
      : { day: 'numeric' as const, month: 'short' as const };
  return new Intl.DateTimeFormat(language, options).format(date);
}

/**
 * Écran « Poids de corps » (F22) : synthèse, check-in, courbe avec ligne
 * d'objectif, plan de suivi et historique des pesées. Toutes les valeurs de
 * progression viennent du backend (`progress/`, `plan/`) — le mobile formate
 * et traduit, il ne recalcule rien.
 */
export default function BodyWeightScreen() {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const queryClient = useQueryClient();
  const { athlete, isLoading, isError, error, refetch } = useMyAthlete();
  const [entrySheet, setEntrySheet] = useState<{ open: boolean; entry: WeightEntry | null }>({
    open: false,
    entry: null,
  });
  const [planOpen, setPlanOpen] = useState(false);

  const athleteId = athlete?.id ?? null;
  const language = i18n.language;

  const entriesQuery = useQuery({
    queryKey: queryKeys.bodyWeight(athleteId ?? ''),
    enabled: athleteId != null,
    queryFn: async () => {
      const { data, error: apiError, response } = await api.GET(
        '/api/v1/athletes/{athlete_pk}/body-weight/',
        { params: { path: { athlete_pk: athleteId as string }, query: { page_size: 100 } } },
      );
      if (apiError) throw toApiError(response.status, apiError);
      return (data?.results ?? []) as WeightEntry[];
    },
  });

  const progressQuery = useQuery({
    queryKey: queryKeys.bodyWeightProgress(athleteId ?? ''),
    enabled: athleteId != null,
    queryFn: async () => {
      const { data, error: apiError, response } = await api.GET(
        '/api/v1/athletes/{athlete_pk}/body-weight/progress/',
        { params: { path: { athlete_pk: athleteId as string } } },
      );
      if (apiError) throw toApiError(response.status, apiError);
      return data as BodyWeightProgress;
    },
  });

  // Plan effectif (GET renvoie les valeurs calculées par défaut côté serveur).
  const planQuery = useQuery({
    queryKey: queryKeys.bodyWeightPlan(athleteId ?? ''),
    enabled: athleteId != null,
    queryFn: async () => {
      const { data, error: apiError, response } = await api.GET(
        '/api/v1/athletes/{athlete_pk}/body-weight/plan/',
        { params: { path: { athlete_pk: athleteId as string } } },
      );
      if (apiError) throw toApiError(response.status, apiError);
      return data as WeightPlan;
    },
  });

  // Le préfixe `body-weight` couvre liste, plan ET progression (clés imbriquées) :
  // une pesée changée met à jour le check-in, un plan changé met à jour la date due.
  const invalidateBodyWeight = () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.bodyWeight(athleteId ?? '') });
  };

  const deleteMutation = useMutation({
    mutationFn: async (entryId: string) => {
      const { error: apiError, response } = await api.DELETE(
        '/api/v1/athletes/{athlete_pk}/body-weight/{id}/',
        { params: { path: { athlete_pk: athleteId as string, id: entryId } } },
      );
      if (apiError) throw toApiError(response.status, apiError);
    },
    onSuccess: invalidateBodyWeight,
  });

  const confirmDelete = (entry: WeightEntry) => {
    Alert.alert(
      t('settings.bodyWeight.deleteConfirm.title'),
      t('settings.bodyWeight.deleteConfirm.message', {
        date: formatDate(entry.measured_on, language, 'medium'),
      }),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('common.delete'),
          style: 'destructive',
          onPress: () => deleteMutation.mutate(entry.id),
        },
      ],
    );
  };

  if (isLoading) {
    return (
      <Screen>
        <ScreenHeader title={t('navigation.screens.bodyWeight')} />
        <LoadingState message={t('common.loading')} />
      </Screen>
    );
  }

  if (isError || !athlete) {
    return (
      <Screen>
        <ScreenHeader title={t('navigation.screens.bodyWeight')} />
        <ErrorState
          message={error ? t(`errors.${errorKeyFromApiError(error)}`) : t('errors.generic')}
          onRetry={() => void refetch()}
          retryLabel={t('common.retry')}
        />
      </Screen>
    );
  }

  const athletePk = athlete.id;
  const progress = progressQuery.data;
  const entries = entriesQuery.data ?? [];
  const plan = planQuery.data;

  // Écart à l'objectif : formulation selon la direction calculée par le backend.
  const goalSub =
    progress?.target_weight_kg == null || progress.distance_to_goal_kg == null
      ? t('settings.bodyWeight.goalNoTarget')
      : progress.direction === 'maintain'
        ? t('settings.bodyWeight.goalReached')
        : progress.direction === 'gain'
          ? t('settings.bodyWeight.toGain', {
              kg: formatMass(Math.abs(progress.distance_to_goal_kg), language),
            })
          : t('settings.bodyWeight.toLose', {
              kg: formatMass(Math.abs(progress.distance_to_goal_kg), language),
            });

  // Tendance hebdomadaire : absente sous deux pesées (le backend renvoie null).
  const trend = progress?.trend_kg_per_week ?? null;
  const trendPercent = progress?.trend_percent_per_week ?? null;
  const trendSub =
    trend === null
      ? t('settings.bodyWeight.trendNeedMore')
      : trendPercent !== null
        ? t('settings.bodyWeight.trendPercentPerWeek', {
            percent: `${trendPercent > 0 ? '+' : ''}${formatMass(trendPercent, language)} %`,
          })
        : t('settings.bodyWeight.trendPerWeek');

  const openCreate = () => setEntrySheet({ open: true, entry: null });

  return (
    <Screen padded={false}>
      <ScreenHeader
        title={t('navigation.screens.bodyWeight')}
        subtitle={t('settings.bodyWeight.subtitle')}
        right={<Button title={t('settings.bodyWeight.add')} size="sm" onPress={openCreate} />}
      />
      <FlatList
        contentContainerStyle={styles.list}
        data={entries}
        keyExtractor={(item) => item.id}
        refreshControl={
          <RefreshControl
            refreshing={entriesQuery.isRefetching}
            tintColor={colors.volt}
            onRefresh={() => void entriesQuery.refetch()}
          />
        }
        ListHeaderComponent={
          <>
            {/* Synthèse + check-in + courbe — valeurs serveur uniquement. */}
            {progressQuery.isError ? (
              <View style={styles.section}>
                <ErrorState
                  message={t(`errors.${errorKeyFromApiError(progressQuery.error)}`)}
                  onRetry={() => void progressQuery.refetch()}
                  retryLabel={t('common.retry')}
                />
              </View>
            ) : progress ? (
              <View style={styles.section}>
                <Card>
                  <View style={styles.statsRow}>
                    <View style={styles.stat}>
                      <Text style={[styles.statValue, { color: colors.foreground }]}>
                        {progress.current_weight_kg !== null
                          ? `${formatMass(progress.current_weight_kg, language)} kg`
                          : '—'}
                      </Text>
                      <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>
                        {t('settings.bodyWeight.summaryCurrent')}
                      </Text>
                      <Text style={[styles.statSub, { color: colors.mutedForeground }]}>
                        {progress.last_logged_on
                          ? t('settings.bodyWeight.lastLogged', {
                              date: formatDate(progress.last_logged_on, language, 'medium'),
                            })
                          : t('settings.bodyWeight.noEntry')}
                      </Text>
                    </View>
                    <View style={styles.stat}>
                      <Text style={[styles.statValue, { color: colors.foreground }]}>
                        {progress.target_weight_kg !== null
                          ? `${formatMass(progress.target_weight_kg, language)} kg`
                          : '—'}
                      </Text>
                      <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>
                        {t('settings.bodyWeight.summaryTarget')}
                      </Text>
                      <Text style={[styles.statSub, { color: colors.mutedForeground }]}>
                        {goalSub}
                      </Text>
                    </View>
                    <View style={styles.stat}>
                      <Text style={[styles.statValue, { color: colors.foreground }]}>
                        {trend !== null
                          ? `${trend > 0 ? '+' : ''}${formatMass(trend, language)} kg`
                          : '—'}
                      </Text>
                      <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>
                        {t('settings.bodyWeight.summaryTrend')}
                      </Text>
                      <Text style={[styles.statSub, { color: colors.mutedForeground }]}>
                        {trendSub}
                      </Text>
                    </View>
                  </View>
                  {trend !== null && progress.entry_count >= 2 ? (
                    <Text
                      style={[styles.statsFooter, { color: colors.mutedForeground }]}
                      numberOfLines={1}
                    >
                      {t('settings.bodyWeight.trendBasedOn', {
                        count: progress.entry_count,
                        n: progress.entry_count,
                      })}
                    </Text>
                  ) : null}
                </Card>

                {/* Check-in — état fourni par le backend (`progress.check_in`). */}
                {progress.check_in.due ? (
                  <Card style={styles.checkInCard}>
                    <View style={styles.checkInRow}>
                      <Ionicons name="scale-outline" size={22} color={colors.voltStrong} />
                      <View style={styles.checkInText}>
                        <Text style={[styles.checkInTitle, { color: colors.foreground }]}>
                          {t('settings.bodyWeight.checkInTitle')}
                        </Text>
                        <Text style={[styles.checkInMessage, { color: colors.mutedForeground }]}>
                          {progress.check_in.days_overdue > 0
                            ? t('settings.bodyWeight.checkInOverdue', {
                                count: progress.check_in.days_overdue,
                                n: progress.check_in.days_overdue,
                              })
                            : t('settings.bodyWeight.checkInDue')}
                        </Text>
                      </View>
                    </View>
                    <Button title={t('settings.bodyWeight.checkInAction')} size="sm" fullWidth onPress={openCreate} />
                  </Card>
                ) : null}

                {/* Courbe de progression + ligne d'objectif pointillée. */}
                <Card>
                  <Text style={[styles.chartTitle, { color: colors.foreground }]}>
                    {t('settings.bodyWeight.chartTitle')}
                  </Text>
                  <Text style={[styles.chartDescription, { color: colors.mutedForeground }]}>
                    {t('settings.bodyWeight.chartDescription')}
                  </Text>
                  {progress.points.length > 0 ? (
                    <AreaChart
                      zeroBased={false}
                      showDots
                      points={progress.points.map((point) => ({
                        label: formatDate(point.date, language, 'dayMonth'),
                        value: point.weight_kg,
                      }))}
                      referenceValue={progress.target_weight_kg ?? undefined}
                      formatValue={(value) => `${formatMass(value, language)} kg`}
                    />
                  ) : (
                    <Text style={[styles.chartEmpty, { color: colors.mutedForeground }]}>
                      {t('settings.bodyWeight.chartEmpty')}
                    </Text>
                  )}
                </Card>
              </View>
            ) : null}

            {/* Plan de suivi (GET/PUT `body-weight/plan/`). */}
            {plan ? (
              <View style={styles.section}>
                <Card>
                  <View style={styles.planHeader}>
                    <Text style={[styles.planTitle, { color: colors.foreground }]}>
                      {t('settings.bodyWeight.plan.title')}
                    </Text>
                    <Button
                      title={t('settings.bodyWeight.plan.configure')}
                      variant="ghost"
                      size="sm"
                      onPress={() => setPlanOpen(true)}
                    />
                  </View>
                  <Text style={[styles.planSummary, { color: colors.mutedForeground }]}>
                    {plan.target_weight_kg !== null
                      ? t('settings.bodyWeight.plan.summaryTarget', {
                          kg: formatMass(plan.target_weight_kg, language),
                        })
                      : t('settings.bodyWeight.plan.summaryNoTarget')}
                    {' · '}
                    {t('settings.bodyWeight.plan.summaryFrequency', {
                      frequency: t(`settings.bodyWeight.plan.frequencies.${plan.frequency}`),
                      days: plan.interval_days,
                    })}
                    {plan.reminders_enabled
                      ? ''
                      : t('settings.bodyWeight.plan.summaryRemindersOff')}
                  </Text>
                </Card>
              </View>
            ) : null}

            <SectionTitle style={styles.historyTitle}>
              {t('settings.bodyWeight.history')}
            </SectionTitle>
          </>
        }
        ListEmptyComponent={
          entriesQuery.isError ? (
            <ErrorState
              message={t(`errors.${errorKeyFromApiError(entriesQuery.error)}`)}
              onRetry={() => void entriesQuery.refetch()}
              retryLabel={t('common.retry')}
            />
          ) : entriesQuery.isSuccess ? (
            <EmptyState
              title={t('settings.bodyWeight.empty')}
              description={t('settings.bodyWeight.emptyMessage')}
              icon={<Ionicons name="scale-outline" size={40} color={colors.mutedForeground} />}
            />
          ) : (
            <View />
          )
        }
        renderItem={({ item }) => (
          <Card>
            <View style={styles.entryRow}>
              <View style={styles.entryInfo}>
                <Text style={[styles.entryWeight, { color: colors.foreground }]}>
                  {formatMass(item.weight_kg, language)} kg
                </Text>
                <Text style={[styles.entryDate, { color: colors.mutedForeground }]}>
                  {formatDate(item.measured_on, language, 'medium')}
                </Text>
                {item.notes ? (
                  <Text style={[styles.entryNotes, { color: colors.mutedForeground }]}>
                    {item.notes}
                  </Text>
                ) : null}
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('common.edit')}
                hitSlop={8}
                onPress={() => setEntrySheet({ open: true, entry: item })}
              >
                <Ionicons name="pencil-outline" size={18} color={colors.mutedForeground} />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('common.delete')}
                hitSlop={8}
                onPress={() => confirmDelete(item)}
              >
                <Ionicons name="trash-outline" size={18} color={colors.destructive} />
              </Pressable>
            </View>
          </Card>
        )}
      />

      <WeightEntrySheet
        visible={entrySheet.open}
        athleteId={athletePk}
        entry={entrySheet.entry}
        onClose={() => setEntrySheet({ open: false, entry: null })}
        onSaved={() => {
          setEntrySheet({ open: false, entry: null });
          invalidateBodyWeight();
        }}
      />
      <WeightPlanSheet
        visible={planOpen}
        athleteId={athletePk}
        plan={plan ?? null}
        onClose={() => setPlanOpen(false)}
        onSaved={() => {
          setPlanOpen(false);
          invalidateBodyWeight();
        }}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  list: {
    paddingBottom: spacing.xxxl,
  },
  section: {
    paddingHorizontal: spacing.lg,
  },
  statsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  stat: {
    alignItems: 'center',
    flex: 1,
  },
  statValue: {
    ...typography.subheading,
    fontWeight: '700',
  },
  statLabel: {
    ...typography.footnote,
    marginTop: 2,
  },
  statSub: {
    ...typography.caption,
    marginTop: 2,
    textAlign: 'center',
  },
  statsFooter: {
    ...typography.caption,
    marginTop: spacing.sm,
    textAlign: 'center',
  },
  checkInCard: {
    marginTop: spacing.md,
    gap: spacing.md,
  },
  checkInRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
  },
  checkInText: {
    flex: 1,
    gap: 2,
  },
  checkInTitle: {
    ...typography.callout,
    fontWeight: '600',
  },
  checkInMessage: {
    ...typography.footnote,
  },
  chartTitle: {
    ...typography.heading,
    fontSize: 16,
  },
  chartDescription: {
    ...typography.footnote,
    marginTop: 2,
    marginBottom: spacing.md,
  },
  chartEmpty: {
    ...typography.footnote,
    paddingVertical: spacing.lg,
    textAlign: 'center',
  },
  planHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  planTitle: {
    ...typography.heading,
    fontSize: 16,
  },
  planSummary: {
    ...typography.footnote,
    marginTop: spacing.xs,
  },
  historyTitle: {
    paddingHorizontal: spacing.lg,
  },
  entryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  entryInfo: {
    flex: 1,
  },
  entryWeight: {
    ...typography.callout,
    fontWeight: '600',
  },
  entryDate: {
    ...typography.footnote,
    marginTop: 2,
  },
  entryNotes: {
    ...typography.footnote,
    marginTop: 2,
    fontStyle: 'italic',
  },
});