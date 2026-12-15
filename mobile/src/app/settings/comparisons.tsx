import { useMemo, useState } from 'react';
import {
  FlatList,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';

import { api, toApiError } from '@/api/client';
import { queryKeys } from '@/api/queryKeys';
import { AthleteContextBar } from '@/features/athletes/AthleteContextBar';
import { useActiveAthlete } from '@/features/athletes/useActiveAthlete';
import { errorKeyFromApiError } from '@/lib/apiErrors';
import {
  canShowDifference,
  toComparabilityView,
  METRIC_IDS,
  type ComparabilityLevel,
  type MetricId,
} from '@/features/comparison/comparability';
import {
  Screen,
  ScreenHeader,
  Card,
  Badge,
  SegmentedControl,
  LoadingState,
  ErrorState,
  EmptyState,
  SectionTitle,
} from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing, typography } from '@/theme/tokens';
import type { components } from '@/api/schema';

type SessionList = components['schemas']['SessionList'];
type Comparability = components['schemas']['Comparability'];
type SessionAnalytics = components['schemas']['SessionAnalytics'];
type AthleteBalance = components['schemas']['AthleteBalance'];

type ViewMode = 'compare' | 'progress' | 'balance';

/** Libellé localisé d'un niveau de comparabilité. */
function levelLabel(t: (key: string) => string, level: ComparabilityLevel): string {
  return t(`settings.comparisons.levels.${level}`);
}

/** Ton du badge selon le niveau. */
function levelTone(level: ComparabilityLevel): 'success' | 'info' | 'warning' | 'neutral' {
  if (level === 'identical' || level === 'equivalent') return 'success';
  if (level === 'approximate') return 'info';
  if (level === 'different') return 'warning';
  return 'neutral';
}

/**
 * Écran « Comparaisons » (F14) : comparer deux séances, suivre la progression
 * d'un indicateur, examiner l'équilibre gauche/droite. La comparabilité, les
 * réserves et la conclusion viennent UNIQUEMENT du backend : aucune différence
 * chiffrée n'est affichée si le niveau ne le permet pas.
 */
export default function ComparisonsScreen() {
  const { t } = useTranslation();
  const { colors } = useTheme();
  // Athlète consulté (F07) : l'athlète actif s'il est partagé, sinon soi —
  // miroir du frontend (`useComparisonAthleteId` → athlète actif).
  const { viewedAthleteId } = useActiveAthlete();
  // Deep link depuis un raccourci coach (`?view=progress|balance`) ; défaut :
  // la vue comparaison (miroir des onglets URL-partageables du frontend).
  const params = useLocalSearchParams<{ view?: string }>();
  const [view, setView] = useState<ViewMode>(
    params.view === 'progress' || params.view === 'balance' ? params.view : 'compare',
  );
  const [metric, setMetric] = useState<MetricId>('rms');

  const athleteId = viewedAthleteId;

  const viewOptions = useMemo(
    () => [
      { value: 'compare' as const, label: t('settings.comparisons.tabs.compare') },
      { value: 'progress' as const, label: t('settings.comparisons.tabs.progress') },
      { value: 'balance' as const, label: t('settings.comparisons.tabs.balance') },
    ],
    [t],
  );

  return (
    <Screen padded={false}>
      <ScreenHeader
        title={t('navigation.screens.comparisons')}
        subtitle={t('settings.comparisons.description')}
      />
      {/* Contexte athlète (F07) : bannière + sélecteur. */}
      <View style={styles.contextBar}>
        <AthleteContextBar />
      </View>
      <View style={styles.segmentWrap}>
        <SegmentedControl<ViewMode>
          options={viewOptions}
          value={view}
          onChange={setView}
        />
      </View>

      {/* Sélecteur d'indicateur (partagé par les trois vues). */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.metricScroll}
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

      {view === 'compare' ? (
        <CompareView athleteId={athleteId} metric={metric} />
      ) : view === 'progress' ? (
        <ProgressView athleteId={athleteId} metric={metric} />
      ) : (
        <BalanceView athleteId={athleteId} metric={metric} />
      )}
    </Screen>
  );
}

/** Sélecteur de séance (feuille modale listant les séances terminées). */
function SessionPicker({
  label,
  selected,
  sessions,
  onSelect,
}: {
  label: string;
  selected: SessionList | null;
  sessions: SessionList[];
  onSelect: (session: SessionList | null) => void;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);

  return (
    <View style={styles.pickerWrap}>
      <Text style={[styles.pickerLabel, { color: colors.mutedForeground }]}>{label}</Text>
      <Pressable
        onPress={() => setOpen(true)}
        style={[styles.pickerButton, { borderColor: colors.border, backgroundColor: colors.card }]}
      >
        <Text
          style={[
            styles.pickerText,
            { color: selected ? colors.foreground : colors.mutedForeground },
          ]}
          numberOfLines={1}
        >
          {selected
            ? `${selected.exercise?.name ?? t('settings.comparisons.compare.sessionFallback')} · ${
                selected.started_at
                  ? new Date(selected.started_at).toLocaleDateString(undefined, {
                      dateStyle: 'short',
                    })
                  : '—'
              }`
            : t('settings.comparisons.compare.pickSession')}
        </Text>
        <Ionicons name="chevron-down" size={14} color={colors.mutedForeground} />
      </Pressable>

      <Modal visible={open} transparent animationType="slide" onRequestClose={() => setOpen(false)}>
        <Pressable style={styles.backdrop} onPress={() => setOpen(false)} />
        <View style={[styles.sheet, { backgroundColor: colors.card }]}>
          <Text style={[styles.sheetTitle, { color: colors.foreground }]}>{label}</Text>
          <FlatList
            data={sessions}
            keyExtractor={(item) => item.id}
            style={styles.sheetList}
            renderItem={({ item }) => (
              <Pressable
                onPress={() => {
                  onSelect(item);
                  setOpen(false);
                }}
                style={styles.sheetRow}
              >
                <Text style={[styles.sheetRowText, { color: colors.foreground }]} numberOfLines={1}>
                  {item.exercise?.name ?? t('settings.comparisons.compare.sessionFallback')}
                </Text>
                <Text style={[styles.sheetRowMeta, { color: colors.mutedForeground }]}>
                  {item.started_at
                    ? new Date(item.started_at).toLocaleDateString(undefined, {
                        dateStyle: 'short',
                      })
                    : '—'}
                </Text>
              </Pressable>
            )}
          />
          <Pressable
            onPress={() => {
              onSelect(null);
              setOpen(false);
            }}
            style={styles.clearRow}
          >
            <Text style={[styles.clearText, { color: colors.destructive }]}>
              {t('common.cancel')}
            </Text>
          </Pressable>
        </View>
      </Modal>
    </View>
  );
}

/** Vue « Comparer » : deux séances + comparabilité + indicateurs côte à côte. */
function CompareView({ athleteId, metric }: { athleteId: string | null; metric: MetricId }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const [sessionA, setSessionA] = useState<SessionList | null>(null);
  const [sessionB, setSessionB] = useState<SessionList | null>(null);

  const sessionsQuery = useQuery({
    queryKey: queryKeys.sessions({ status: 'completed' }),
    queryFn: async () => {
      const { data, error, response } = await api.GET('/api/v1/sessions/', {
        params: { query: { status: 'completed', sort_by: 'started_at', order: 'desc', page_size: 50 } },
      });
      if (error) throw toApiError(response.status, error);
      return (data?.results ?? []) as SessionList[];
    },
  });

  const comparabilityQuery = useQuery({
    queryKey: ['comparability', athleteId, sessionA?.id, sessionB?.id],
    enabled:
      athleteId != null &&
      sessionA != null &&
      sessionB != null &&
      sessionA.id !== sessionB.id,
    queryFn: async () => {
      const { data, error, response } = await api.GET(
        '/api/v1/athletes/{athlete_pk}/comparability/',
        {
          params: {
            path: { athlete_pk: athleteId as string },
            query: { a: sessionA?.id as string, b: sessionB?.id as string },
          },
        },
      );
      if (error) throw toApiError(response.status, error);
      return data as Comparability;
    },
  });

  const analyticsA = useSessionAnalytics(sessionA?.id ?? null);
  const analyticsB = useSessionAnalytics(sessionB?.id ?? null);

  const sessions = sessionsQuery.data ?? [];

  if (sessionsQuery.isPending) {
    return <LoadingState message={t('common.loading')} />;
  }

  if (sessions.length < 2) {
    return (
      <EmptyState
        title={t('settings.comparisons.compare.noSessionsTitle')}
        description={t('settings.comparisons.compare.noSessionsMessage')}
        icon={<Ionicons name="git-compare-outline" size={40} color={colors.mutedForeground} />}
      />
    );
  }

  const view = comparabilityQuery.data ? toComparabilityView(comparabilityQuery.data) : null;
  const sameSession = sessionA != null && sessionB != null && sessionA.id === sessionB.id;

  return (
    <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
      <View style={styles.pickerRow}>
        <SessionPicker
          label={t('settings.comparisons.compare.sessionA')}
          selected={sessionA}
          sessions={sessions}
          onSelect={setSessionA}
        />
        <SessionPicker
          label={t('settings.comparisons.compare.sessionB')}
          selected={sessionB}
          sessions={sessions}
          onSelect={setSessionB}
        />
      </View>

      <Text style={[styles.hint, { color: colors.mutedForeground }]}>
        {t('settings.comparisons.compare.sameExerciseHint')}
      </Text>

      {sameSession ? (
        <Card>
          <Text style={[styles.notice, { color: colors.warning }]}>
            {t('settings.comparisons.compare.sameSessionWarning')}
          </Text>
        </Card>
      ) : null}

      {comparabilityQuery.isError ? (
        <ErrorState
          message={t(`errors.${errorKeyFromApiError(comparabilityQuery.error)}`)}
          onRetry={() => void comparabilityQuery.refetch()}
          retryLabel={t('common.retry')}
        />
      ) : null}

      {comparabilityQuery.isPending && sessionA && sessionB && !sameSession ? (
        <LoadingState message={t('common.loading')} />
      ) : null}

      {view ? (
        <>
          <SectionTitle>{t('settings.comparisons.compare.reasonsTitle')}</SectionTitle>
          <Card>
            <View style={styles.levelRow}>
              <Badge label={levelLabel(t, view.level)} tone={levelTone(view.level)} />
              <Text style={[styles.deviceText, { color: colors.mutedForeground }]}>
                {view.deviceModelMatch
                  ? t('settings.comparisons.compare.deviceMatch')
                  : t('settings.comparisons.compare.deviceMismatch')}
              </Text>
            </View>
            {view.reasons.map((reason, index) => (
              <Text key={index} style={[styles.reason, { color: colors.mutedForeground }]}>
                {reason}
              </Text>
            ))}
            <Text style={[styles.calibrationText, { color: colors.mutedForeground }]}>
              {view.calibrationCountA + view.calibrationCountB > 0
                ? t('settings.comparisons.compare.calibrationCount', {
                    count: view.calibrationCountA + view.calibrationCountB,
                    n: view.calibrationCountA + view.calibrationCountB,
                  })
                : t('settings.comparisons.compare.calibrationNone')}
            </Text>
          </Card>

          {view.caveats.length > 0 ? (
            <Card>
              <Text style={[styles.caveatsTitle, { color: colors.foreground }]}>
                {t('settings.comparisons.caveats.title')}
              </Text>
              {view.caveats.map((code) => (
                <View key={code} style={styles.caveatRow}>
                  <Ionicons name="alert-circle" size={14} color={colors.warning} />
                  <Text style={[styles.caveatText, { color: colors.mutedForeground }]}>
                    {t(`settings.comparisons.caveats.codes.${code}`, {
                      defaultValue: t('settings.comparisons.caveats.unknown', { code }),
                    })}
                  </Text>
                </View>
              ))}
            </Card>
          ) : null}

          {canShowDifference(view.level) ? (
            <SideBySideMetrics
              metric={metric}
              analyticsA={analyticsA.data ?? null}
              analyticsB={analyticsB.data ?? null}
              sessionA={sessionA}
              sessionB={sessionB}
            />
          ) : (
            <Card>
              <Text style={[styles.noticeTitle, { color: colors.foreground }]}>
                {t('settings.comparisons.compare.notComparableTitle')}
              </Text>
              <Text style={[styles.notice, { color: colors.mutedForeground }]}>
                {t('settings.comparisons.compare.notComparableMessage')}
              </Text>
              <Text style={[styles.notice, { color: colors.mutedForeground }]}>
                {t('settings.comparisons.compare.makeComparableMessage')}
              </Text>
            </Card>
          )}
        </>
      ) : null}

      <Text style={[styles.activityNote, { color: colors.mutedForeground }]}>
        {t('settings.comparisons.compare.activityNote')}
      </Text>
    </ScrollView>
  );
}

/** Récupère le run d'analyse épinglé (ou dernier) d'une séance. */
function useSessionAnalytics(sessionId: string | null) {
  return useQuery({
    queryKey: queryKeys.sessionAnalytics(sessionId ?? ''),
    enabled: sessionId != null,
    queryFn: async () => {
      const { data, error, response } = await api.GET('/api/v1/sessions/{id}/analytics/', {
        params: { path: { id: sessionId as string } },
      });
      if (error) throw toApiError(response.status, error);
      return data as SessionAnalytics;
    },
  });
}

/** Tableau des indicateurs côte à côte (A vs B) — uniquement si comparable. */
function SideBySideMetrics({
  metric,
  analyticsA,
  analyticsB,
  sessionA,
  sessionB,
}: {
  metric: MetricId;
  analyticsA: SessionAnalytics | null;
  analyticsB: SessionAnalytics | null;
  sessionA: SessionList | null;
  sessionB: SessionList | null;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();

  const rowsA = useMemo(
    () => extractMetricRows(analyticsA, metric),
    [analyticsA, metric],
  );
  const rowsB = useMemo(
    () => extractMetricRows(analyticsB, metric),
    [analyticsB, metric],
  );

  if (rowsA.size === 0 || rowsB.size === 0) {
    return (
      <Card>
        <Text style={[styles.noticeTitle, { color: colors.foreground }]}>
          {t('settings.comparisons.compare.noRunTitle')}
        </Text>
        <Text style={[styles.notice, { color: colors.mutedForeground }]}>
          {t('settings.comparisons.compare.noRunMessage')}
        </Text>
      </Card>
    );
  }

  const channelIds = Array.from(new Set([...rowsA.keys(), ...rowsB.keys()])).sort(
    (a, b) => a - b,
  );

  return (
    <>
      <SectionTitle>{t('settings.comparisons.compare.indicatorsTitle')}</SectionTitle>
      <Card>
        <View style={styles.tableHeader}>
          <Text style={[styles.tableCell, styles.tableChannel, { color: colors.mutedForeground }]}>
            {t('settings.comparisons.compare.channelColumn')}
          </Text>
          <Text style={[styles.tableCell, { color: colors.mutedForeground }]}>A</Text>
          <Text style={[styles.tableCell, { color: colors.mutedForeground }]}>B</Text>
          <Text style={[styles.tableCell, { color: colors.mutedForeground }]}>
            {t('settings.comparisons.compare.diffColumn')}
          </Text>
        </View>
        {channelIds.map((channelId) => {
          const valueA = rowsA.get(channelId) ?? null;
          const valueB = rowsB.get(channelId) ?? null;
          const diff = valueA != null && valueB != null ? valueB - valueA : null;
          return (
            <View key={channelId} style={styles.tableRow}>
              <Text
                style={[styles.tableCell, styles.tableChannel, { color: colors.foreground }]}
                numberOfLines={1}
              >
                {t('settings.comparisons.compare.channelFallback', { channel: channelId })}
              </Text>
              <Text style={[styles.tableCell, { color: colors.foreground }]}>
                {formatMetric(valueA)}
              </Text>
              <Text style={[styles.tableCell, { color: colors.foreground }]}>
                {formatMetric(valueB)}
              </Text>
              <Text
                style={[
                  styles.tableCell,
                  { color: diff != null && diff < 0 ? colors.success : colors.mutedForeground },
                ]}
              >
                {diff != null ? `${diff > 0 ? '+' : ''}${diff.toFixed(2)}` : '—'}
              </Text>
            </View>
          );
        })}
        <Text style={[styles.tableNote, { color: colors.mutedForeground }]}>
          {sessionA?.exercise?.name ?? ''} · {sessionB?.exercise?.name ?? ''}
        </Text>
      </Card>
    </>
  );
}

/** Extrait les valeurs `scope=window` d'une métrique, par canal. */
function extractMetricRows(
  analytics: SessionAnalytics | null,
  metric: MetricId,
): Map<number, number> {
  const rows = new Map<number, number>();
  if (!analytics) return rows;
  for (const result of analytics.results) {
    if (result.metric !== metric || result.scope !== 'window') continue;
    if (result.channel_id == null || result.value == null) continue;
    rows.set(result.channel_id, result.value);
  }
  return rows;
}

/** Formate une valeur métrique (3 décimales significatives). */
function formatMetric(value: number | null): string {
  if (value == null) return '—';
  return value.toFixed(3);
}

/** Vue « Progression » : points par séance analysée. */
function ProgressView({ athleteId, metric }: { athleteId: string | null; metric: MetricId }) {
  const { t } = useTranslation();
  const { colors } = useTheme();

  const query = useQuery({
    queryKey: queryKeys.athleteProgress(athleteId ?? '', { metric }),
    enabled: athleteId != null,
    queryFn: async () => {
      const { data, error, response } = await api.GET('/api/v1/athletes/{athlete_pk}/progress/', {
        params: {
          path: { athlete_pk: athleteId as string },
          query: { metric },
        },
      });
      if (error) throw toApiError(response.status, error);
      return data as components['schemas']['AthleteProgress'];
    },
  });

  if (query.isPending) {
    return <LoadingState message={t('common.loading')} />;
  }
  if (query.isError) {
    return (
      <ErrorState
        message={t(`errors.${errorKeyFromApiError(query.error)}`)}
        onRetry={() => void query.refetch()}
        retryLabel={t('common.retry')}
      />
    );
  }

  const progress = query.data;
  const points = progress?.points ?? [];
  if (points.length === 0) {
    return (
      <EmptyState
        title={t('settings.comparisons.progress.emptyTitle')}
        description={t('settings.comparisons.progress.emptyMessage')}
        icon={<Ionicons name="trending-up-outline" size={40} color={colors.mutedForeground} />}
      />
    );
  }

  return (
    <FlatList
      contentContainerStyle={styles.scroll}
      data={points}
      keyExtractor={(item) => item.session_id}
      ListHeaderComponent={
        progress && progress.caveats.length > 0 ? (
          <Card>
            <Text style={[styles.caveatsTitle, { color: colors.foreground }]}>
              {t('settings.comparisons.caveats.title')}
            </Text>
            {progress.caveats.map((code) => (
              <View key={code} style={styles.caveatRow}>
                <Ionicons name="alert-circle" size={14} color={colors.warning} />
                <Text style={[styles.caveatText, { color: colors.mutedForeground }]}>
                  {t(`settings.comparisons.caveats.codes.${code}`, {
                    defaultValue: t('settings.comparisons.caveats.unknown', { code }),
                  })}
                </Text>
              </View>
            ))}
          </Card>
        ) : undefined
      }
      renderItem={({ item }) => (
        <Card>
          <View style={styles.progressRow}>
            <View style={styles.progressInfo}>
              <Text style={[styles.progressValue, { color: colors.foreground }]}>
                {formatMetric(item.value)}
              </Text>
              <Text style={[styles.progressMeta, { color: colors.mutedForeground }]}>
                {new Date(item.date).toLocaleDateString(undefined, { dateStyle: 'medium' })}
                {item.exercise_name ? ` · ${item.exercise_name}` : ''}
              </Text>
            </View>
            <View style={styles.progressBadges}>
              <Badge
                label={levelLabel(t, item.comparability_level)}
                tone={levelTone(item.comparability_level)}
              />
              {item.artifact ? (
                <Badge label={t('settings.comparisons.progress.artifact')} tone="destructive" />
              ) : null}
            </View>
          </View>
        </Card>
      )}
    />
  );
}

/** Vue « Équilibre G/D » : conditions + muscles, conclusion si comparable. */
function BalanceView({ athleteId, metric }: { athleteId: string | null; metric: MetricId }) {
  const { t } = useTranslation();
  const { colors } = useTheme();

  const query = useQuery({
    queryKey: queryKeys.athleteBalance(athleteId ?? '', { metric }),
    enabled: athleteId != null,
    queryFn: async () => {
      const { data, error, response } = await api.GET('/api/v1/athletes/{athlete_pk}/balance/', {
        params: {
          path: { athlete_pk: athleteId as string },
          query: { metric },
        },
      });
      if (error) throw toApiError(response.status, error);
      return data as AthleteBalance;
    },
  });

  if (query.isPending) {
    return <LoadingState message={t('common.loading')} />;
  }
  if (query.isError) {
    return (
      <ErrorState
        message={t(`errors.${errorKeyFromApiError(query.error)}`)}
        onRetry={() => void query.refetch()}
        retryLabel={t('common.retry')}
      />
    );
  }

  const balance = query.data;
  if (!balance) return null;

  return (
    <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
      {/* Conditions de mesure (toujours affichées). */}
      <SectionTitle>{t('settings.comparisons.balance.conditionsTitle')}</SectionTitle>
      <Card>
        <ConditionRow
          ok={balance.conditions.setup_declared}
          label={t('settings.comparisons.balance.conditions.setupDeclared')}
        />
        <ConditionRow
          ok={balance.conditions.setup_detailed}
          label={t('settings.comparisons.balance.conditions.setupDetailed')}
        />
        <ConditionRow
          ok={balance.conditions.mvc_calibration_applicable}
          label={t('settings.comparisons.balance.conditions.mvcCalibration')}
        />
        <ConditionRow
          ok={balance.conditions.sides_covered.left && balance.conditions.sides_covered.right}
          label={t('settings.comparisons.balance.conditions.sidesCovered')}
        />
      </Card>

      {!balance.comparable ? (
        <Card>
          <Text style={[styles.noticeTitle, { color: colors.foreground }]}>
            {t('settings.comparisons.balance.notComparableTitle')}
          </Text>
          <Text style={[styles.notice, { color: colors.mutedForeground }]}>
            {t('settings.comparisons.balance.notComparableMessage')}
          </Text>
          {balance.caveats.map((code) => (
            <View key={code} style={styles.caveatRow}>
              <Ionicons name="alert-circle" size={14} color={colors.warning} />
              <Text style={[styles.caveatText, { color: colors.mutedForeground }]}>
                {t(`settings.comparisons.caveats.codes.${code}`, {
                  defaultValue: t('settings.comparisons.caveats.unknown', { code }),
                })}
              </Text>
            </View>
          ))}
        </Card>
      ) : (
        <>
          <SectionTitle>{t('settings.comparisons.balance.title')}</SectionTitle>
          {balance.muscles.map((muscle) => (
            <Card key={muscle.code}>
              <Text style={[styles.muscleName, { color: colors.foreground }]}>{muscle.name}</Text>
              <View style={styles.balanceRow}>
                <View style={styles.balanceSide}>
                  <Text style={[styles.balanceSideLabel, { color: colors.mutedForeground }]}>
                    {t('settings.comparisons.balance.left')}
                  </Text>
                  <Text style={[styles.balanceSideValue, { color: colors.foreground }]}>
                    {muscle.sides.left != null ? muscle.sides.left.toFixed(3) : '—'}
                  </Text>
                </View>
                <View style={styles.balanceSide}>
                  <Text style={[styles.balanceSideLabel, { color: colors.mutedForeground }]}>
                    {t('settings.comparisons.balance.right')}
                  </Text>
                  <Text style={[styles.balanceSideValue, { color: colors.foreground }]}>
                    {muscle.sides.right != null ? muscle.sides.right.toFixed(3) : '—'}
                  </Text>
                </View>
                <View style={styles.balanceSide}>
                  <Text style={[styles.balanceSideLabel, { color: colors.mutedForeground }]}>
                    {t('settings.comparisons.balance.asymmetry')}
                  </Text>
                  <Text style={[styles.balanceSideValue, { color: colors.foreground }]}>
                    {muscle.asymmetry_pct != null ? `${muscle.asymmetry_pct.toFixed(1)} %` : '—'}
                  </Text>
                </View>
              </View>
            </Card>
          ))}
        </>
      )}

      <Text style={[styles.activityNote, { color: colors.mutedForeground }]}>
        {t('settings.comparisons.compare.activityNote')}
      </Text>
    </ScrollView>
  );
}

/** Ligne de condition (réuni / manquant). */
function ConditionRow({ ok, label }: { ok: boolean; label: string }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  return (
    <View style={styles.conditionRow}>
      <Ionicons
        name={ok ? 'checkmark-circle' : 'close-circle'}
        size={16}
        color={ok ? colors.success : colors.mutedForeground}
      />
      <Text style={[styles.conditionText, { color: colors.foreground }]}>{label}</Text>
      <Text style={[styles.conditionState, { color: ok ? colors.success : colors.mutedForeground }]}>
        {ok
          ? t('settings.comparisons.balance.conditionOk')
          : t('settings.comparisons.balance.conditionMissing')}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  contextBar: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.sm,
  },
  segmentWrap: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.sm,
  },
  metricScroll: {
    maxHeight: 44,
  },
  metricRow: {
    paddingHorizontal: spacing.lg,
    gap: spacing.sm,
  },
  metricPill: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radius.full,
    borderWidth: 1,
  },
  metricPillText: {
    ...typography.footnote,
    fontWeight: '600',
  },
  scroll: {
    padding: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xxxl,
  },
  pickerRow: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  pickerWrap: {
    flex: 1,
  },
  pickerLabel: {
    ...typography.footnote,
    fontWeight: '600',
    marginBottom: spacing.xs,
  },
  pickerButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    gap: spacing.sm,
  },
  pickerText: {
    ...typography.footnote,
    flex: 1,
  },
  hint: {
    ...typography.footnote,
    marginTop: spacing.sm,
    marginBottom: spacing.md,
  },
  notice: {
    ...typography.footnote,
    marginTop: spacing.sm,
  },
  noticeTitle: {
    ...typography.callout,
    fontWeight: '700',
  },
  levelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    marginBottom: spacing.sm,
  },
  deviceText: {
    ...typography.footnote,
    flex: 1,
  },
  reason: {
    ...typography.footnote,
    marginTop: spacing.xs,
  },
  calibrationText: {
    ...typography.footnote,
    marginTop: spacing.sm,
  },
  caveatsTitle: {
    ...typography.callout,
    fontWeight: '700',
    marginBottom: spacing.sm,
  },
  caveatRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  caveatText: {
    ...typography.footnote,
    flex: 1,
  },
  tableHeader: {
    flexDirection: 'row',
    paddingBottom: spacing.sm,
    gap: spacing.sm,
  },
  tableRow: {
    flexDirection: 'row',
    paddingVertical: spacing.sm,
    gap: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(128,128,128,0.3)',
  },
  tableCell: {
    ...typography.footnote,
    flex: 1,
    textAlign: 'center',
  },
  tableChannel: {
    flex: 1.6,
    textAlign: 'left',
  },
  tableNote: {
    ...typography.footnote,
    marginTop: spacing.sm,
    fontStyle: 'italic',
  },
  activityNote: {
    ...typography.footnote,
    marginTop: spacing.lg,
    fontStyle: 'italic',
  },
  progressRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  progressInfo: {
    flex: 1,
  },
  progressValue: {
    ...typography.title,
    fontWeight: '700',
  },
  progressMeta: {
    ...typography.footnote,
    marginTop: 2,
  },
  progressBadges: {
    gap: spacing.xs,
    alignItems: 'flex-end',
  },
  conditionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.xs,
  },
  conditionText: {
    ...typography.footnote,
    flex: 1,
  },
  conditionState: {
    ...typography.footnote,
    fontWeight: '600',
  },
  muscleName: {
    ...typography.callout,
    fontWeight: '700',
    marginBottom: spacing.sm,
  },
  balanceRow: {
    flexDirection: 'row',
    gap: spacing.md,
  },
  balanceSide: {
    flex: 1,
    alignItems: 'center',
  },
  balanceSideLabel: {
    ...typography.footnote,
  },
  balanceSideValue: {
    ...typography.callout,
    fontWeight: '700',
    marginTop: 2,
  },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
  sheet: {
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    padding: spacing.xl,
    maxHeight: '70%',
  },
  sheetTitle: {
    ...typography.heading,
    marginBottom: spacing.md,
  },
  sheetList: {
    maxHeight: 320,
  },
  sheetRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: spacing.md,
    gap: spacing.md,
  },
  sheetRowText: {
    ...typography.callout,
    flex: 1,
  },
  sheetRowMeta: {
    ...typography.footnote,
  },
  clearRow: {
    alignItems: 'center',
    paddingVertical: spacing.md,
    marginTop: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(128,128,128,0.3)',
  },
  clearText: {
    ...typography.callout,
    fontWeight: '600',
  },
});