/**
 * Tendance d'un indicateur sur la période choisie (portage mobile de
 * `TrendCard.tsx` du frontend).
 *
 * La série et les réserves viennent de l'endpoint de synthèse
 * (`GET /athletes/{id}/summary/?period=&metric=&zone=`) : un point par séance
 * terminée ET analysée (moyenne des canaux, calculée côté serveur) ; les
 * séances sans run réussi n'apparaissent pas. Les réserves affichées sont
 * celles du backend (`trend.caveats`), jamais recalculées ici. Période et
 * indicateur sont de l'état local : chaque changement déclenche une requête
 * distincte (le cache des autres combinaisons est conservé).
 */

import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';

import {
  Card,
  SectionTitle,
  SegmentedControl,
  Badge,
  EmptyState,
  ErrorState,
  MetricPills,
  type MetricPillOption,
} from '@/components/ui';
import { AreaChart } from '@/components/charts';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing, typography } from '@/theme/tokens';
import { shortDateLabel } from '@/lib/chart';
import { CHANNEL_METRICS } from '@/features/analytics/metrics';
import type { MetricId } from '@/features/analytics/types';

import { useDashboardSummary } from '../useDashboard';
import type { DashboardPeriod } from '../summaryApi';

interface TrendCardProps {
  /** ID du profil consulté (`null` = compte neuf, requête désactivée). */
  athleteId: string | null;
  /** Zone ciblée (code de groupe musculaire) : la tendance ne compte alors
   * que ses canaux (paramètre `zone` de la synthèse). */
  zone?: string | null;
  /** Libellé backend de la zone (badge, si fourni). */
  zoneLabel?: string;
  /** Retire la zone ciblée (revenir à la tendance globale). */
  onZoneClear?: () => void;
}

/** Carte « Tendance » : indicateur + période choisis, zone ciblée éventuelle,
 * réserves du backend. */
export function TrendCard({ athleteId, zone = null, zoneLabel, onZoneClear }: TrendCardProps) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();

  const [metricId, setMetricId] = useState<MetricId>('rms');
  const [period, setPeriod] = useState<DashboardPeriod>('month');
  const summaryQuery = useDashboardSummary(athleteId, period, metricId, zone);

  // Compte neuf : la requête est désactivée et resterait « pending »
  // indéfiniment — on ne montre pas de squelette infini.
  const isPending = athleteId !== null && summaryQuery.isPending;
  const isError = summaryQuery.isError;

  // Libellés X courts (« 24 nov. ») : la date ISO brute était tronquée en
  // « 202… » sous les 4 repères du graphe.
  const points = useMemo(
    () =>
      (summaryQuery.data?.trend.points ?? []).map((point) => ({
        label: shortDateLabel(point.date),
        value: point.value,
      })),
    [summaryQuery.data],
  );

  // Réserves du backend, traduites une par une (code inconnu → réserve
  // générique avec le code — jamais inventée).
  const caveatItems = useMemo(() => {
    const codes = summaryQuery.data?.trend.caveats ?? [];
    return codes.map((code) =>
      t(`analytics.caveats.${code}`, {
        defaultValue: t('analytics.caveats.unknown', { code }),
      }),
    );
  }, [summaryQuery.data, t]);

  const metricMeta = CHANNEL_METRICS.find((meta) => meta.id === metricId) ?? CHANNEL_METRICS[0];
  const metricLabel = t(`analytics.metrics.${metricId}.label`);
  const unit = metricMeta?.unit ?? '';

  const periodOptions = (['week', 'month', 'quarter'] as const).map((id) => ({
    value: id,
    label: t(`dashboard.trend.period.${id}`),
  }));

  // Indicateurs proposés : ceux du catalogue canal (mêmes que le frontend).
  // CHANNEL_METRICS ne contient que des indicateurs canal (`MetricId`) — le
  // narrowing est sûr (les indicateurs de séance n'y figurent pas).
  const metricOptions: MetricPillOption<MetricId>[] = CHANNEL_METRICS.map((meta) => ({
    value: meta.id as MetricId,
    label: t(`analytics.metrics.${meta.id}.label`),
  }));

  return (
    <Card>
      <View style={styles.header}>
        <View style={styles.headerText}>
          <SectionTitle style={styles.title}>{t('dashboard.trend.title')}</SectionTitle>
          <Text style={[styles.description, { color: colors.mutedForeground }]}>
            {metricLabel}
            {unit ? ` (${unit})` : ''} — {t('dashboard.trend.description')}
          </Text>
          {zone ? (
            <View style={styles.zoneRow}>
              <Badge label={`${t('dashboard.trend.zonePrefix')} ${zoneLabel ?? zone}`} tone="info" />
              {onZoneClear ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('dashboard.trend.clearZone')}
                  onPress={onZoneClear}
                  style={({ pressed }) => [styles.zoneClear, { opacity: pressed ? 0.6 : 1 }]}
                >
                  <Ionicons name="close" size={13} color={colors.mutedForeground} />
                </Pressable>
              ) : null}
            </View>
          ) : null}
        </View>
      </View>

      <SegmentedControl
        options={periodOptions}
        value={period}
        onChange={setPeriod}
        style={styles.control}
      />

      {/* Sélecteur d'indicateur : pills (retour à la ligne). */}
      <MetricPills options={metricOptions} value={metricId} onChange={setMetricId} />

      {isPending ? (
        <View style={[styles.skeleton, { backgroundColor: colors.muted, borderRadius: radius.sm }]} />
      ) : isError ? (
        <ErrorState
          message={t('errors.generic')}
          onRetry={() => void summaryQuery.refetch()}
          retryLabel={t('common.retry')}
        />
      ) : points.length === 0 ? (
        <EmptyState
          title={t('dashboard.trend.emptyTitle')}
          description={t('dashboard.trend.emptyMessage')}
          icon={<Ionicons name="stats-chart-outline" size={36} color={colors.mutedForeground} />}
        />
      ) : (
        <AreaChart
          points={points}
          height={180}
          showDots
          formatValue={(value) => `${value.toLocaleString(i18n.language)}${unit ? ` ${unit}` : ''}`}
        />
      )}

      {!isPending && !isError && points.length > 0 ? (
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

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  headerText: {
    flex: 1,
  },
  title: {
    marginTop: 0,
    marginBottom: spacing.xs,
  },
  description: {
    ...typography.footnote,
  },
  zoneRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    marginTop: spacing.sm,
  },
  zoneClear: {
    padding: 2,
  },
  control: {
    marginTop: spacing.md,
  },
  skeleton: {
    height: 180,
    marginTop: spacing.md,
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