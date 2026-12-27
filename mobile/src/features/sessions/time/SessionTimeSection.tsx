/**
 * Section « Analyse du temps » d'une séance (portage mobile de
 * `time/SessionTimeSection.tsx` du frontend — F10 récapitulatif + F11 onglet
 * Analyse) : temps de travail, repos et réel vs cible par série/tour.
 *
 * Source : `segments` + totaux temps de `GET /sessions/{id}/workout-summary/`
 * (même clé de cache que le récapitulatif — pas de requête en double). Tout
 * est calculé côté backend (déduplication des tours de circuit, écarts de
 * repos, tolérance ±15 s) ; le mobile affiche, ne recalcule rien.
 *
 * Honnêteté des données : les valeurs non mesurées (NULL) s'affichent « — » /
 * « non mesuré », jamais zéro inventé ; un graphe sans donnée n'est pas rendu.
 * Variants : `summary` (KPIs + travail/repos + réel vs cible — récapitulatif
 * du lecteur guidé) et `full` (en plus : repos prescrit vs pris + rythme —
 * onglet Analyse, indépendant de l'état du run capteur).
 */

import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import { queryKeys } from '@/api/queryKeys';
import { Card, ErrorState, LoadingState } from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing, typography } from '@/theme/tokens';

import { getWorkoutSummary } from '../run/runApi';
import { formatTotalSeconds } from './format';
import { RestAdherenceChart, SegmentPaceChart, SegmentTargetChart, WorkRestChart } from './charts';

interface SessionTimeSectionProps {
  sessionId: string;
  /** `summary` : version courte (récapitulatif). `full` : complète (onglet Analyse). */
  variant?: 'summary' | 'full';
}

/** Carte-graphe : titre + description + zone de rendu. */
function ChartCard({ title, hint, children }: { title: string; hint: string; children: ReactNode }) {
  const { colors } = useTheme();
  return (
    <Card>
      <View style={styles.chartCard}>
        <Text style={[styles.chartTitle, { color: colors.foreground }]}>{title}</Text>
        <Text style={[styles.chartHint, { color: colors.mutedForeground }]}>{hint}</Text>
        {children}
      </View>
    </Card>
  );
}

/** Carte KPI (miroir du `StatCard` frontend) : libellé + grande valeur + note. */
function KpiCard({ label, value, sub }: { label: string; value: string; sub?: string }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.kpiCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
      <Text style={[styles.kpiLabel, { color: colors.mutedForeground }]}>{label}</Text>
      <Text style={[styles.kpiValue, { color: colors.foreground }]}>{value}</Text>
      {sub ? <Text style={[styles.kpiSub, { color: colors.mutedForeground }]}>{sub}</Text> : null}
    </View>
  );
}

export function SessionTimeSection({ sessionId, variant = 'summary' }: SessionTimeSectionProps) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const full = variant === 'full';

  const summaryQuery = useQuery({
    queryKey: queryKeys.sessionWorkoutSummary(sessionId),
    queryFn: () => getWorkoutSummary(sessionId),
  });

  if (summaryQuery.isPending) {
    return <LoadingState message={t('common.loading')} />;
  }
  if (summaryQuery.isError || !summaryQuery.data) {
    return (
      <ErrorState
        message={t('errors.generic')}
        onRetry={() => void summaryQuery.refetch()}
        retryLabel={t('common.retry')}
      />
    );
  }

  const { segments, totals, rows } = summaryQuery.data;

  // Nom d'exercice par ligne de plan (`rows[].order` = `segments[].line_order`) :
  // sans lui, deux exercices numérotent leurs séries à partir de 1 et les
  // segments sont homonymes sur les graphes.
  const rowNames = new Map(rows.map((row) => [row.order, row.exercise.name]));

  // Aucune série validée : le récapitulatif déjà affiché le dit — pas de doublon.
  if (segments.length === 0) {
    return (
      <View style={[styles.emptyBox, { borderColor: colors.border }]}>
        <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>{t('sessionTime.empty')}</Text>
      </View>
    );
  }

  // Données réellement mesurées (les NULL du backend ne deviennent jamais 0).
  const hasWork = segments.some((segment) => segment.work_seconds != null);
  const hasRest = segments.some((segment) => segment.rest_taken_seconds != null);
  const hasReps = segments.some(
    (segment) => segment.reps_actual != null || segment.reps_target != null,
  );
  const hasSeconds = segments.some(
    (segment) => segment.seconds_actual != null || segment.seconds_target != null,
  );

  if (!hasWork && !hasRest && !hasReps && !hasSeconds) {
    return (
      <View style={[styles.emptyBox, { borderColor: colors.border }]}>
        <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>
          {t('sessionTime.nothingMeasured')}
        </Text>
      </View>
    );
  }

  // Ratio travail : repos lu « 1 : X » (X = repos par unité de travail — la
  // valeur backend est travail/repos). NULL = non mesurable : « — ».
  const ratio = totals.work_rest_ratio;
  const ratioLabel =
    ratio != null && ratio > 0
      ? t('sessionTime.kpis.ratioValue', {
          rest: new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 1 }).format(
            1 / ratio,
          ),
        })
      : '—';

  const restMeasured = totals.rest_measured_segments > 0;

  return (
    <View style={styles.stack} testID="session-time-section">
      <View style={styles.header}>
        <Text style={[styles.title, { color: colors.foreground }]}>{t('sessionTime.title')}</Text>
        <Text style={[styles.description, { color: colors.mutedForeground }]}>
          {t('sessionTime.description')}
        </Text>
      </View>

      {/* KPIs (totaux backend — pas de recalcul côté client). */}
      <View style={styles.kpiGrid} testID="session-time-kpis">
        <KpiCard
          label={t('sessionTime.kpis.work')}
          value={hasWork ? formatTotalSeconds(totals.work_seconds_total, t) : '—'}
        />
        <KpiCard
          label={t('sessionTime.kpis.rest')}
          value={restMeasured ? formatTotalSeconds(totals.rest_seconds_total, t) : '—'}
        />
        <KpiCard label={t('sessionTime.kpis.ratio')} value={ratioLabel} />
        <KpiCard
          label={t('sessionTime.kpis.restOnTarget')}
          value={
            restMeasured
              ? t('sessionTime.kpis.restOnTargetValue', {
                  on: totals.rest_on_target_segments,
                  total: totals.rest_measured_segments,
                })
              : '—'
          }
          sub={
            restMeasured
              ? t('sessionTime.kpis.restOnTargetHint')
              : t('sessionTime.kpis.restNotMeasured')
          }
        />
      </View>

      {hasWork || hasRest ? (
        <ChartCard title={t('sessionTime.charts.workRestTitle')} hint={t('sessionTime.charts.workRestHint')}>
          <WorkRestChart segments={segments} rowNames={rowNames} />
        </ChartCard>
      ) : null}

      {full && hasRest ? (
        <ChartCard title={t('sessionTime.charts.adherenceTitle')} hint={t('sessionTime.charts.adherenceHint')}>
          <RestAdherenceChart segments={segments} rowNames={rowNames} />
        </ChartCard>
      ) : null}

      {hasReps ? (
        <ChartCard title={t('sessionTime.charts.targetRepsTitle')} hint={t('sessionTime.charts.targetHint')}>
          <SegmentTargetChart segments={segments} rowNames={rowNames} metric="reps" />
        </ChartCard>
      ) : null}

      {hasSeconds ? (
        <ChartCard title={t('sessionTime.charts.targetSecondsTitle')} hint={t('sessionTime.charts.targetHint')}>
          <SegmentTargetChart segments={segments} rowNames={rowNames} metric="seconds" />
        </ChartCard>
      ) : null}

      {full && hasWork ? (
        <ChartCard title={t('sessionTime.charts.paceTitle')} hint={t('sessionTime.charts.paceHint')}>
          <SegmentPaceChart segments={segments} rowNames={rowNames} />
        </ChartCard>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  stack: {
    gap: spacing.md,
  },
  header: {
    gap: spacing.xs,
  },
  title: {
    ...typography.heading,
    fontWeight: '600',
  },
  description: {
    ...typography.footnote,
  },
  chartCard: {
    gap: spacing.sm,
  },
  chartTitle: {
    ...typography.callout,
    fontWeight: '600',
  },
  chartHint: {
    ...typography.caption,
  },
  kpiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  kpiCard: {
    flexBasis: '47%',
    flexGrow: 1,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.xs,
  },
  kpiLabel: {
    ...typography.caption,
    textTransform: 'uppercase',
    letterSpacing: 0.8,
  },
  kpiValue: {
    ...typography.title,
    fontVariant: ['tabular-nums'],
  },
  kpiSub: {
    ...typography.caption,
  },
  emptyBox: {
    borderWidth: 1,
    borderStyle: 'dashed',
    borderRadius: radius.sm,
    padding: spacing.lg,
  },
  emptyText: {
    ...typography.footnote,
    textAlign: 'center',
  },
});