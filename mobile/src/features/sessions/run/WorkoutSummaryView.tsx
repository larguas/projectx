import { StyleSheet, Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import { queryKeys } from '@/api/queryKeys';
import { Badge, Card, ErrorState, LoadingState } from '@/components/ui';
import { ExerciseMedia } from '@/features/exercises/ExerciseMedia';
import { circuitModeLabel, circuitSummary, formatKg } from '@/features/workouts/workoutDisplay';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing, typography } from '@/theme/tokens';

import { SessionTimeSection } from '../time/SessionTimeSection';
import { getWorkoutSummary } from './runApi';
import { metricLabel } from './metricLabel';

/** Teinte de pastille selon la conformité (`above` / `met` / `below`). */
const COMPLIANCE_TONE = {
  above: 'info',
  met: 'success',
  below: 'warning',
} as const;

/**
 * Récapitulatif « déclaré vs fait » d'une séance guidée terminée (portage
 * mobile de `WorkoutSummaryView.tsx` du frontend) : séries du plan avec
 * cibles, réel validé, badge de conformité par série (calculé côté backend),
 * totaux déclarés/réels et séries hors plan (plan modifié pendant la séance).
 * L'interface affiche, ne recalcule rien.
 */
export function WorkoutSummaryView({ sessionId }: { sessionId: string }) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const locale = i18n.language;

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

  const summary = summaryQuery.data;
  const totals = summary.totals;
  const loggedAny =
    summary.rows.some((row) => row.sets.some((set) => set.actual !== null)) ||
    summary.extra_logs.length > 0;

  return (
    <View style={styles.stack}>
      <View style={styles.header}>
        <Text style={[styles.title, { color: colors.foreground }]}>
          {t('sessionRun.summary.title')}
        </Text>
        {summary.workout ? (
          <Text style={[styles.mutedText, { color: colors.mutedForeground }]}>
            {t('sessionRun.summary.workout', { name: summary.workout.name })}
          </Text>
        ) : null}
      </View>

      {!loggedAny ? (
        <View style={[styles.emptyBox, { borderColor: colors.border }]}>
          <Text style={[styles.mutedText, { color: colors.mutedForeground }]}>
            {t('sessionRun.summary.nothingValidated')}
          </Text>
        </View>
      ) : null}

      {summary.rows.map((row) => (
        <Card key={row.order}>
          <View style={styles.rowCard}>
            <View style={styles.exerciseHeader}>
              <ExerciseMedia
                animationUrl={row.exercise.animation_url}
                imageUrl={row.exercise.image_url}
                name={row.exercise.name}
                style={styles.exerciseThumb}
              />
              <View style={styles.exerciseHeaderText}>
                <Text style={[styles.exerciseName, { color: colors.foreground }]} numberOfLines={1}>
                  {row.exercise.name}
                </Text>
                {row.circuit ? (
                  <Text style={[styles.mutedText, { color: colors.mutedForeground }]} numberOfLines={1}>
                    {circuitModeLabel(row.circuit.mode, t)}
                    {circuitSummary(row.circuit, t)
                      ? ` · ${circuitSummary(row.circuit, t)}`
                      : ''}
                  </Text>
                ) : null}
              </View>
            </View>

            {row.sets.map((set) => (
              <View
                key={set.set_number}
                style={[styles.setRow, { borderColor: colors.border }]}
                testID={`summary-set-row-${row.order}-${set.set_number}`}
              >
                <View style={styles.setHeader}>
                  <Text style={[styles.setLabel, { color: colors.foreground }]}>
                    {t('sessionRun.setLabel', { n: set.set_number })}
                  </Text>
                  <Text style={[styles.mutedText, { color: colors.mutedForeground }]}>
                    {t('sessionRun.summary.declared')} :{' '}
                    {metricLabel(
                      {
                        reps: set.target.reps,
                        repsMax: set.target.reps_max,
                        seconds: set.target.seconds,
                        weight: set.target.weight,
                      },
                      t,
                      locale,
                    )}
                  </Text>
                </View>
                {set.actual !== null ? (
                  <View style={styles.actualRow}>
                    <Text style={[styles.actualText, { color: colors.foreground }]}>
                      {t('sessionRun.summary.actual')} :{' '}
                      {metricLabel(
                        {
                          reps: set.actual.reps,
                          repsMax: false,
                          seconds: set.actual.seconds,
                          weight: set.actual.weight,
                        },
                        t,
                        locale,
                      )}
                    </Text>
                    {set.compliance?.overall ? (
                      <Badge
                        label={t(`sessionRun.summary.compliance.${set.compliance.overall}`)}
                        tone={COMPLIANCE_TONE[set.compliance.overall]}
                      />
                    ) : null}
                  </View>
                ) : (
                  <Text style={[styles.mutedText, { color: colors.mutedForeground }]}>
                    {t('sessionRun.summary.missing')}
                  </Text>
                )}
              </View>
            ))}
          </View>
        </Card>
      ))}

      {/* Analyse du temps (séries/tours mesurés) — mêmes données que le
          récapitulatif (même clé de cache). Masquée sans série journalisée :
          le message « aucune série validée » ci-dessus suffit alors. */}
      {summary.segments.length > 0 ? (
        <SessionTimeSection sessionId={sessionId} variant="summary" />
      ) : null}

      {/* Totaux déclarés vs réels (calculés côté backend). */}
      <Card>
        <View style={styles.rowCard}>
          <Text style={[styles.cardTitle, { color: colors.foreground }]}>
            {t('sessionRun.summary.totalsTitle')}
          </Text>
          <View style={styles.totalsHeader}>
            <View style={styles.totalsLabelSpacer} />
            <Text style={[styles.totalsHead, { color: colors.mutedForeground }]}>
              {t('sessionRun.summary.declared')}
            </Text>
            <Text style={[styles.totalsHead, { color: colors.mutedForeground }]}>
              {t('sessionRun.summary.actual')}
            </Text>
          </View>
          <TotalsRow
            label={t('sessionRun.summary.totalSets')}
            declared={String(totals.declared_sets)}
            actual={String(totals.logged_sets)}
            colors={colors}
          />
          <TotalsRow
            label={t('sessionRun.summary.totalReps')}
            declared={String(totals.declared_reps)}
            actual={String(totals.actual_reps)}
            colors={colors}
          />
          <TotalsRow
            label={t('sessionRun.summary.totalSeconds')}
            declared={String(totals.declared_seconds)}
            actual={String(totals.actual_seconds)}
            colors={colors}
          />
          <TotalsRow
            label={t('sessionRun.summary.totalVolume')}
            declared={formatKg(Number(totals.declared_volume_kg), locale)}
            actual={formatKg(Number(totals.actual_volume_kg), locale)}
            colors={colors}
          />
        </View>
      </Card>

      {/* Séries validées mais devenues orphelines (plan modifié pendant la séance). */}
      {summary.extra_logs.length > 0 ? (
        <Card>
          <View style={styles.rowCard}>
            <Text style={[styles.cardTitle, { color: colors.foreground }]}>
              {t('sessionRun.summary.extraTitle')}
            </Text>
            <Text style={[styles.mutedText, { color: colors.mutedForeground }]}>
              {t('sessionRun.summary.extraHint')}
            </Text>
            {summary.extra_logs.map((log) => (
              <View
                key={log.id}
                style={[styles.setRow, { borderColor: colors.border }]}
              >
                <Text style={[styles.mutedText, { color: colors.mutedForeground }]}>
                  {t('sessionRun.summary.line', { n: log.line_order })} ·{' '}
                  {t('sessionRun.setLabel', { n: log.set_number })}
                </Text>
                <Text style={[styles.actualText, { color: colors.foreground }]}>
                  {metricLabel(
                    {
                      reps: log.actual_reps,
                      repsMax: false,
                      seconds: log.actual_seconds,
                      weight: log.actual_weight,
                    },
                    t,
                    locale,
                  )}
                </Text>
              </View>
            ))}
          </View>
        </Card>
      ) : null}
    </View>
  );
}

/** Ligne de totaux : libellé + déclaré + fait (chiffres backend). */
function TotalsRow({
  label,
  declared,
  actual,
  colors,
}: {
  label: string;
  declared: string;
  actual: string;
  colors: { foreground: string; mutedForeground: string };
}) {
  return (
    <View style={styles.totalsRow}>
      <Text style={[styles.totalsLabel, { color: colors.mutedForeground }]}>{label}</Text>
      <Text style={[styles.totalsValue, { color: colors.mutedForeground }]}>{declared}</Text>
      <Text style={[styles.totalsValue, styles.totalsActual, { color: colors.foreground }]}>
        {actual}
      </Text>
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
    ...typography.title,
    fontWeight: '600',
  },
  cardTitle: {
    ...typography.callout,
    fontWeight: '600',
  },
  mutedText: {
    ...typography.footnote,
  },
  rowCard: {
    gap: spacing.sm,
  },
  exerciseHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm + 4,
  },
  exerciseThumb: {
    width: 48,
    height: 48,
    borderRadius: radius.xs,
  },
  exerciseHeaderText: {
    flex: 1,
    gap: 2,
  },
  exerciseName: {
    ...typography.callout,
    fontWeight: '600',
  },
  setRow: {
    borderWidth: 1,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
    gap: spacing.xs,
  },
  setHeader: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  setLabel: {
    ...typography.callout,
    fontWeight: '500',
  },
  actualRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: spacing.sm,
  },
  actualText: {
    ...typography.callout,
    fontWeight: '500',
    fontVariant: ['tabular-nums'],
  },
  emptyBox: {
    borderWidth: 1,
    borderStyle: 'dashed',
    borderRadius: radius.sm,
    padding: spacing.lg,
  },
  totalsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.lg,
  },
  totalsLabelSpacer: {
    flex: 1,
  },
  totalsHead: {
    ...typography.caption,
    textTransform: 'uppercase',
    letterSpacing: 0.8,
    width: 72,
    textAlign: 'right',
  },
  totalsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.lg,
  },
  totalsLabel: {
    ...typography.callout,
    flex: 1,
  },
  totalsValue: {
    ...typography.callout,
    width: 72,
    textAlign: 'right',
    fontVariant: ['tabular-nums'],
  },
  totalsActual: {
    fontWeight: '600',
  },
});