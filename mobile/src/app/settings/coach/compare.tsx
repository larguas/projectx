import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useQueries, type UseQueryResult } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Ionicons } from '@expo/vector-icons';

import { api, toApiError } from '@/api/client';
import { queryKeys } from '@/api/queryKeys';
import { useCoachAthletes, type CoachAthleteEntry } from '@/features/coaches/coachApi';
import { athleteDisplayName } from '@/features/athletes/athleteDisplay';
import { METRIC_IDS, type MetricId } from '@/features/comparison/comparability';
import { CaveatList } from '@/components/CaveatList';
import {
  Screen,
  ScreenHeader,
  Card,
  Badge,
  LoadingState,
  ErrorState,
  EmptyState,
} from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing, typography } from '@/theme/tokens';
import type { components } from '@/api/schema';

type AthleteProgress = components['schemas']['AthleteProgress'];
type AthleteBalance = components['schemas']['AthleteBalance'];

/** Nombre de sportifs présélectionnés au premier chargement (miroir frontend). */
const DEFAULT_SELECTED = 2;

/**
 * Comparaison de plusieurs sportifs (F16, miroir du `CoachComparisonPanel`
 * frontend) : un indicateur choisi commun à tous, puis pour chaque sportif
 * sélectionné la dernière valeur de progression et le statut d'équilibre G/D —
 * chacun dans SA propre série, avec les réserves du backend.
 *
 * Règle F14 reprise ici : aucune différence chiffrée ENTRE sportifs (pas de
 * classement) — sans setups et calibrations identiques, ce serait trompeur.
 * Les clés de requête sont celles des Comparaisons (F14) : le cache est
 * partagé avec l'écran Comparaisons.
 */
export default function CoachCompareScreen() {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const router = useRouter();

  const { entries, isLoading, error, refetch } = useCoachAthletes();
  const [metric, setMetric] = useState<MetricId>('rms');
  const [selectedIds, setSelectedIds] = useState<readonly string[]>([]);

  // Présélection des deux premiers sportifs au premier chargement (une seule
  // fois : si l'utilisateur décoche tout, on ne réinitialise pas).
  const initializedRef = useRef(false);
  useEffect(() => {
    if (initializedRef.current || entries.length === 0) return;
    initializedRef.current = true;
    setSelectedIds(entries.slice(0, DEFAULT_SELECTED).map((entry) => entry.row.athlete.id));
  }, [entries]);

  // Ordre de consultation stable : l'ordre du tableau de bord, pas l'ordre des clics.
  const selectedEntries = useMemo(() => {
    const selected = new Set(selectedIds);
    return entries.filter((entry) => selected.has(entry.row.athlete.id));
  }, [entries, selectedIds]);

  // Une seule entrée de requête par série (progression + équilibre) pour tous
  // les sportifs sélectionnés ; l'indicateur est commun.
  const progressResults = useQueries({
    queries: selectedEntries.map((entry) => ({
      queryKey: queryKeys.athleteProgress(entry.row.athlete.id, { metric }),
      queryFn: () => fetchAthleteProgress(entry.row.athlete.id, metric),
    })),
  });
  const balanceResults = useQueries({
    queries: selectedEntries.map((entry) => ({
      queryKey: queryKeys.athleteBalance(entry.row.athlete.id, { metric }),
      queryFn: () => fetchAthleteBalance(entry.row.athlete.id, metric),
    })),
  });

  const locale = i18n.resolvedLanguage ?? 'fr';
  const formatValue = (value: number) =>
    value.toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const formatDate = (iso: string) =>
    new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(new Date(iso));

  /** Codes de caveats backend → textes localisés (miroir `caveatItems` frontend). */
  const caveatItems = (codes: readonly string[]): string[] =>
    codes.map((code) =>
      t(`settings.comparisons.caveats.codes.${code}`, {
        defaultValue: t('settings.comparisons.caveats.unknown', { code }),
      }),
    );

  const toggle = (id: string) =>
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );

  if (isLoading) {
    return (
      <Screen>
        <ScreenHeader
          title={t('settings.coach.compare.title')}
          onBack={() => router.back()}
          backLabel={t('common.back')}
        />
        <LoadingState message={t('common.loading')} />
      </Screen>
    );
  }

  if (error) {
    return (
      <Screen>
        <ScreenHeader
          title={t('settings.coach.compare.title')}
          onBack={() => router.back()}
          backLabel={t('common.back')}
        />
        <ErrorState
          message={t('settings.coach.loadError')}
          onRetry={() => void refetch()}
          retryLabel={t('common.retry')}
        />
      </Screen>
    );
  }

  return (
    <Screen>
      <ScreenHeader
        title={t('settings.coach.compare.title')}
        subtitle={t('settings.coach.compare.description')}
        onBack={() => router.back()}
        backLabel={t('common.back')}
      />

      {/* Sélection de l'indicateur commun. */}
      <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>
        {t('settings.coach.compare.metricLabel')}
      </Text>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.metricRow}
      >
        {METRIC_IDS.map((id) => (
          <Pressable
            key={id}
            onPress={() => setMetric(id)}
            style={[
              styles.metricPill,
              {
                backgroundColor: metric === id ? colors.volt : 'transparent',
                borderColor: metric === id ? colors.volt : colors.border,
              },
            ]}
          >
            <Text
              style={[
                styles.metricPillText,
                { color: metric === id ? colors.voltForeground : colors.mutedForeground },
              ]}
            >
              {t(`settings.comparisons.metrics.${id}`)}
            </Text>
          </Pressable>
        ))}
      </ScrollView>

      {/* Sélection des sportifs. */}
      <Text style={[styles.fieldLabel, { color: colors.mutedForeground }]}>
        {t('settings.coach.compare.selectAthletes')}
      </Text>
      {entries.length === 0 ? (
        <EmptyState
          icon={<Ionicons name="people-outline" size={36} color={colors.mutedForeground} />}
          title={t('settings.coach.noAthletes')}
          description={t('settings.coach.noAthletesMessage')}
        />
      ) : (
        entries.map((entry) => {
          const id = entry.row.athlete.id;
          const checked = selectedIds.includes(id);
          return (
            <Card key={id} onPress={() => toggle(id)}>
              <View style={styles.selectRow}>
                <Ionicons
                  name={checked ? 'checkbox' : 'square-outline'}
                  size={20}
                  color={checked ? colors.volt : colors.mutedForeground}
                />
                <View style={styles.selectInfo}>
                  <Text
                    style={[styles.selectName, { color: colors.foreground }]}
                    numberOfLines={1}
                  >
                    {athleteDisplayName(entry.row.athlete)}
                  </Text>
                  {entry.row.athlete.sport ? (
                    <Text
                      style={[styles.selectSport, { color: colors.mutedForeground }]}
                      numberOfLines={1}
                    >
                      {entry.row.athlete.sport}
                    </Text>
                  ) : null}
                </View>
              </View>
            </Card>
          );
        })
      )}

      {/* Règle d'affichage : pas de classement entre sportifs (F14, reprise). */}
      <Card>
        <Text style={[styles.noRankingTitle, { color: colors.foreground }]}>
          {t('settings.coach.compare.noRankingTitle')}
        </Text>
        <Text style={[styles.noRankingText, { color: colors.mutedForeground }]}>
          {t('settings.coach.compare.noRankingMessage')}
        </Text>
        <Text style={[styles.noRankingText, { color: colors.mutedForeground }]}>
          {t('settings.coach.compare.crossCaveat')}
        </Text>
      </Card>

      {selectedEntries.length < 2 ? (
        <Text style={[styles.hint, { color: colors.mutedForeground }]}>
          {t('settings.coach.compare.noAthleteSelected')}
        </Text>
      ) : (
        selectedEntries.map((entry, index) => {
          // Alignement garanti par la construction des listes (même ordre) ;
          // `noUncheckedIndexedAccess` impose tout de même une garde.
          const progress = progressResults[index];
          const balance = balanceResults[index];
          if (!progress || !balance) return null;
          return (
            <AthleteComparisonCard
              key={entry.row.athlete.id}
              entry={entry}
              progress={progress}
              balance={balance}
              formatValue={formatValue}
              formatDate={formatDate}
              caveatItems={caveatItems}
            />
          );
        })
      )}
    </Screen>
  );
}

/** Progression d'un sportif (cache partagé avec l'écran Comparaisons, F14). */
async function fetchAthleteProgress(athleteId: string, metric: MetricId): Promise<AthleteProgress> {
  const { data, error, response } = await api.GET('/api/v1/athletes/{athlete_pk}/progress/', {
    params: { path: { athlete_pk: athleteId }, query: { metric } },
  });
  if (error || !data) throw toApiError(response.status, error);
  return data as AthleteProgress;
}

/** Équilibre G/D d'un sportif (cache partagé avec l'écran Comparaisons, F14). */
async function fetchAthleteBalance(athleteId: string, metric: MetricId): Promise<AthleteBalance> {
  const { data, error, response } = await api.GET('/api/v1/athletes/{athlete_pk}/balance/', {
    params: { path: { athlete_pk: athleteId }, query: { metric } },
  });
  if (error || !data) throw toApiError(response.status, error);
  return data as AthleteBalance;
}

interface AthleteComparisonCardProps {
  entry: CoachAthleteEntry;
  progress: UseQueryResult<AthleteProgress>;
  balance: UseQueryResult<AthleteBalance>;
  formatValue: (value: number) => string;
  formatDate: (iso: string) => string;
  caveatItems: (codes: readonly string[]) => string[];
}

/**
 * Fiche d'un sportif dans la comparaison : progression + équilibre, chacun
 * dans sa propre série avec ses réserves (règle F14 — aucune différence
 * chiffrée entre sportifs).
 */
function AthleteComparisonCard({
  entry,
  progress,
  balance,
  formatValue,
  formatDate,
  caveatItems,
}: AthleteComparisonCardProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();

  const name = athleteDisplayName(entry.row.athlete);
  const sport = entry.row.athlete.sport ?? '';

  const progressData = progress.data;
  const balanceData = balance.data;

  // Dernier point (tri chronologique croissant côté backend) = dernière valeur.
  const latestPoint = progressData?.points.length
    ? progressData.points[progressData.points.length - 1]
    : null;
  const baselineDate = progressData?.baseline?.date ?? null;
  const comparable = balanceData?.comparable ?? false;

  return (
    <Card>
      <Text style={[styles.cardName, { color: colors.foreground }]} numberOfLines={1}>
        {name}
      </Text>
      {sport ? (
        <Text style={[styles.cardSport, { color: colors.mutedForeground }]}>{sport}</Text>
      ) : null}

      {/* Progression : dernière valeur de la série, référence et réserves. */}
      <Text style={[styles.sectionTitle, { color: colors.mutedForeground }]}>
        {t('settings.comparisons.tabs.progress')}
      </Text>
      {progress.isPending && !progressData ? (
        <LoadingState message={t('common.loading')} />
      ) : progress.isError ? (
        <ErrorState
          message={t('settings.coach.loadError')}
          onRetry={() => void progress.refetch()}
          retryLabel={t('common.retry')}
        />
      ) : (
        <>
          <View style={styles.progressRow}>
            {latestPoint ? (
              <Text style={[styles.latestValue, { color: colors.foreground }]}>
                {t('settings.coach.compare.latestValue')}{' '}
                <Text style={[styles.latestNumber, { color: colors.foreground }]}>
                  {formatValue(latestPoint.value)}
                </Text>
              </Text>
            ) : null}
            {baselineDate ? (
              <Text style={[styles.progressMeta, { color: colors.mutedForeground }]}>
                {t('settings.coach.compare.baselineDate', { date: formatDate(baselineDate) })}
              </Text>
            ) : null}
            <Text style={[styles.progressMeta, { color: colors.mutedForeground }]}>
              {t('settings.coach.compare.sessionsCount', {
                n: progressData?.points.length ?? 0,
              })}
            </Text>
          </View>
          <CaveatList items={caveatItems(progressData?.caveats ?? [])} />
        </>
      )}

      {/* Équilibre G/D : statut de comparabilité + réserves (règle F14). */}
      <Text style={[styles.sectionTitle, { color: colors.mutedForeground }]}>
        {t('settings.comparisons.balance.title')}
      </Text>
      {balance.isPending && !balanceData ? (
        <LoadingState message={t('common.loading')} />
      ) : balance.isError ? (
        <ErrorState
          message={t('settings.coach.loadError')}
          onRetry={() => void balance.refetch()}
          retryLabel={t('common.retry')}
        />
      ) : balanceData ? (
        <>
          <View style={styles.balanceRow}>
            <Badge
              label={t(
                comparable
                  ? 'settings.coach.compare.balanceComparable'
                  : 'settings.coach.compare.balanceNotComparable',
              )}
              tone={comparable ? 'success' : 'warning'}
            />
          </View>
          {!comparable ? (
            <Text style={[styles.balanceMessage, { color: colors.mutedForeground }]}>
              {t('settings.comparisons.balance.notComparableMessage')}
            </Text>
          ) : null}
          <CaveatList items={caveatItems(balanceData.caveats)} />
        </>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  fieldLabel: {
    ...typography.footnote,
    fontWeight: '600',
    marginTop: spacing.md,
    marginBottom: spacing.sm,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  metricRow: {
    gap: spacing.sm,
    paddingRight: spacing.lg,
  },
  metricPill: {
    borderWidth: 1,
    borderRadius: radius.full,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  metricPillText: {
    ...typography.footnote,
    fontWeight: '600',
  },
  selectRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  selectInfo: {
    flex: 1,
  },
  selectName: {
    ...typography.callout,
    fontWeight: '600',
  },
  selectSport: {
    ...typography.caption,
    marginTop: 2,
  },
  noRankingTitle: {
    ...typography.callout,
    fontWeight: '600',
    marginBottom: spacing.xs,
  },
  noRankingText: {
    ...typography.footnote,
    marginTop: 2,
  },
  hint: {
    ...typography.footnote,
    textAlign: 'center',
    marginTop: spacing.lg,
  },
  cardName: {
    ...typography.subheading,
    fontWeight: '600',
  },
  cardSport: {
    ...typography.footnote,
    marginTop: 2,
  },
  sectionTitle: {
    ...typography.caption,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.8,
    marginTop: spacing.lg,
    marginBottom: spacing.sm,
  },
  progressRow: {
    gap: spacing.xs,
    marginBottom: spacing.sm,
  },
  latestValue: {
    ...typography.body,
  },
  latestNumber: {
    ...typography.body,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  progressMeta: {
    ...typography.caption,
  },
  balanceRow: {
    marginBottom: spacing.sm,
  },
  balanceMessage: {
    ...typography.footnote,
    marginBottom: spacing.sm,
  },
});