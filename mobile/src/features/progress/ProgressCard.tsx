/**
 * Carte « Progression » (onglet Progression) : courbe d'un indicateur sur la
 * période choisie, un point par séance terminée ET analysée
 * (`GET /athletes/{id}/progress/`).
 *
 * Règles d'affichage F14 (portées du frontend) :
 * - les séances marquées `artifact` sont exclues de la courbe (leur caveat
 *   reste affiché via `caveats` du backend) ;
 * - chaque point porte son niveau de comparabilité PAR RAPPORT À LA BASELINE
 *   (le backend marque, jamais recalculé ici) ;
 * - les réserves affichées sont celles du backend (`caveats`), traduites une
 *   par une (code inconnu → réserve générique avec le code).
 */

import { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';

import { queryKeys } from '@/api/queryKeys';
import {
  Card,
  SectionTitle,
  SegmentedControl,
  Badge,
  EmptyState,
  ErrorState,
  MetricPills,
  type BadgeTone,
  type MetricPillOption,
} from '@/components/ui';
import { AreaChart } from '@/components/charts';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing, typography } from '@/theme/tokens';
import { mediumDateLabel } from '@/lib/chart';
import { CHANNEL_METRICS } from '@/features/analytics/metrics';
import { BACKEND_METRIC_ID_BY_ID } from '@/features/analytics/mapping';
import type { MetricId } from '@/features/analytics/types';

import { getProgress, type ProgressMetricParam } from './progressApi';
import { levelTone, periodBounds, progressChartPoints, type PeriodPreset } from './mapping';

interface ProgressCardProps {
  /** ID du profil consulté (`null` = compte neuf, requête désactivée). */
  athleteId: string | null;
}

/** Carte « Progression » : indicateur + période, courbe, détail du point. */
export function ProgressCard({ athleteId }: ProgressCardProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();

  const [metricId, setMetricId] = useState<MetricId>('rms');
  const [period, setPeriod] = useState<PeriodPreset>('90d');
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);

  const bounds = periodBounds(period);
  // Les valeurs de `BACKEND_METRIC_ID_BY_ID` sont les ids backend du schéma
  // (table dérivée de `METRIC_ID_BY_BACKEND`, jamais dupliquée) — le cast
  // restreint à l'union du paramètre `metric`.
  const backendMetric = BACKEND_METRIC_ID_BY_ID[metricId] as ProgressMetricParam;

  const progressQuery = useQuery({
    queryKey: queryKeys.athleteProgress(athleteId ?? '', {
      metric: backendMetric,
      ...bounds,
    }),
    enabled: athleteId !== null,
    queryFn: () => getProgress(athleteId as string, { metric: backendMetric, ...bounds }),
  });

  // Compte neuf : la requête est désactivée et resterait « pending »
  // indéfiniment — on ne montre pas de squelette infini.
  const isPending = athleteId !== null && progressQuery.isPending;
  const isError = progressQuery.isError;

  const data = progressQuery.data;
  const rows = useMemo(() => progressChartPoints(data?.points ?? []), [data]);
  const excludedCount = (data?.points.length ?? 0) - rows.length;

  // Le point sélectionné est borné quand la période change (l'index peut
  // dépasser la nouvelle série).
  const selected =
    selectedIndex !== null && selectedIndex < rows.length ? rows[selectedIndex]?.point : null;

  // Réserves du backend, traduites une par une (code inconnu → réserve
  // générique avec le code — jamais inventée).
  const caveatItems = useMemo(() => {
    const codes = data?.caveats ?? [];
    return codes.map((code) =>
      t(`analytics.caveats.${code}`, {
        defaultValue: t('analytics.caveats.unknown', { code }),
      }),
    );
  }, [data, t]);

  const metricMeta = CHANNEL_METRICS.find((meta) => meta.id === metricId) ?? CHANNEL_METRICS[0];
  const metricLabel = t(`analytics.metrics.${metricId}.label`);
  const unit = metricMeta?.unit ?? '';
  const precision = metricMeta?.precision ?? 1;

  const periodOptions = (['30d', '90d', 'all'] as const).map((id) => ({
    value: id,
    label: t(`progress.period.${id}`),
  }));

  // CHANNEL_METRICS ne contient que des indicateurs canal (`MetricId`) — le
  // narrowing est sûr (les indicateurs de séance n'y figurent pas).
  const metricOptions: MetricPillOption<MetricId>[] = CHANNEL_METRICS.map((meta) => ({
    value: meta.id as MetricId,
    label: t(`analytics.metrics.${meta.id}.label`),
  }));

  const chartPoints = rows.map((row) => ({
    label: row.point.date,
    value: row.point.value,
  }));

  return (
    <Card>
      <SectionTitle style={styles.title}>{t('progress.title')}</SectionTitle>
      <Text style={[styles.description, { color: colors.mutedForeground }]}>
        {metricLabel}
        {unit ? ` (${unit})` : ''} — {t('progress.subtitle')}
      </Text>

      <SegmentedControl<PeriodPreset>
        options={periodOptions}
        value={period}
        onChange={(value) => {
          setPeriod(value);
          setSelectedIndex(null);
        }}
        style={styles.control}
      />

      <MetricPills options={metricOptions} value={metricId} onChange={setMetricId} />

      {isPending ? (
        <View style={[styles.skeleton, { backgroundColor: colors.muted, borderRadius: radius.sm }]} />
      ) : isError ? (
        <ErrorState
          message={t('errors.generic')}
          onRetry={() => void progressQuery.refetch()}
          retryLabel={t('common.retry')}
        />
      ) : rows.length === 0 ? (
        <EmptyState
          title={t('progress.emptyTitle')}
          description={t('progress.emptyMessage')}
          icon={<Ionicons name="trending-up-outline" size={36} color={colors.mutedForeground} />}
        />
      ) : (
        <AreaChart
          points={chartPoints}
          height={200}
          showDots
          onSelect={(index) => setSelectedIndex(index)}
          formatValue={(value) =>
            `${value.toLocaleString(undefined, { maximumFractionDigits: precision })}${unit ? ` ${unit}` : ''}`
          }
        />
      )}

      {/* Détail du point sélectionné (tap sur la courbe). */}
      {selected && !isPending && !isError ? (
        <PointDetail
          date={selected.date}
          valueLabel={`${selected.value.toLocaleString(undefined, {
            maximumFractionDigits: precision,
          })}${unit ? ` ${unit}` : ''}`}
          exerciseName={selected.exerciseName}
          setupDeclared={selected.setupDeclared}
          setupName={selected.setupName}
          calibrationApplicable={selected.calibrationApplicable}
          levelLabel={t(`common.comparability.${selected.level}`)}
          levelTone={levelTone(selected.level)}
        />
      ) : null}

      {/* Compte de séances + baseline + notes d'exclusion. */}
      {!isPending && !isError && data ? (
        <View style={styles.footer}>
          <Text style={[styles.footerText, { color: colors.mutedForeground }]}>
            {t('progress.analyzedSessions', { count: rows.length, n: rows.length })}
            {data.baseline
              ? ` · ${t('progress.baseline', { date: mediumDateLabel(data.baseline.date) })}`
              : ''}
          </Text>
          {excludedCount > 0 ? (
            <Text style={[styles.footerText, { color: colors.mutedForeground }]}>
              {t('progress.excluded', { count: excludedCount, n: excludedCount })}
            </Text>
          ) : null}
        </View>
      ) : null}

      {/* Réserves du backend (jamais recalculées). */}
      {!isPending && !isError && caveatItems.length > 0 ? (
        <View style={styles.caveats}>
          {caveatItems.map((item, index) => (
            <View key={index} style={styles.caveatRow}>
              <Ionicons name="information-circle-outline" size={13} color={colors.mutedForeground} />
              <Text style={[styles.caveatText, { color: colors.mutedForeground }]}>{item}</Text>
            </View>
          ))}
        </View>
      ) : null}
    </Card>
  );
}

/** Détail d'un point de la courbe (contexte complet renvoyé par le backend). */
function PointDetail({
  date,
  valueLabel,
  exerciseName,
  setupDeclared,
  setupName,
  calibrationApplicable,
  levelLabel,
  levelTone: tone,
}: {
  date: string;
  valueLabel: string;
  exerciseName: string | null;
  setupDeclared: boolean;
  setupName: string | null;
  calibrationApplicable: boolean;
  levelLabel: string;
  levelTone: BadgeTone;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  return (
    <View style={[styles.detail, { borderColor: colors.border }]}>
      <View style={styles.detailHeader}>
        <Text style={[styles.detailDate, { color: colors.foreground }]}>
          {mediumDateLabel(date)}
        </Text>
        <Text style={[styles.detailValue, { color: colors.volt }]}>{valueLabel}</Text>
      </View>
      <Text style={[styles.detailExercise, { color: colors.mutedForeground }]}>
        {exerciseName ?? t('progress.point.noExercise')}
        {setupName ? ` · ${setupName}` : ''}
      </Text>
      <View style={styles.detailBadges}>
        <Badge
          label={
            setupDeclared
              ? t('progress.point.setupDeclared')
              : t('progress.point.setupMissing')
          }
          tone={setupDeclared ? 'success' : 'warning'}
        />
        <Badge
          label={
            calibrationApplicable
              ? t('progress.point.calibration')
              : t('progress.point.noCalibration')
          }
          tone={calibrationApplicable ? 'info' : 'neutral'}
        />
        <Badge label={levelLabel} tone={tone} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  title: {
    marginTop: 0,
    marginBottom: spacing.xs,
  },
  description: {
    ...typography.footnote,
  },
  control: {
    marginTop: spacing.md,
  },
  skeleton: {
    height: 200,
    marginTop: spacing.md,
  },
  detail: {
    marginTop: spacing.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.sm,
    padding: spacing.md,
    gap: spacing.xs,
  },
  detailHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
  },
  detailDate: {
    ...typography.callout,
    fontWeight: '600',
  },
  detailValue: {
    ...typography.heading,
  },
  detailExercise: {
    ...typography.footnote,
  },
  detailBadges: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginTop: spacing.xs,
  },
  footer: {
    marginTop: spacing.sm,
    gap: 2,
  },
  footerText: {
    ...typography.caption,
    fontSize: 11,
  },
  caveats: {
    marginTop: spacing.md,
    gap: spacing.xs,
  },
  caveatRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.xs,
  },
  caveatText: {
    ...typography.caption,
    fontSize: 11,
    flex: 1,
  },
});