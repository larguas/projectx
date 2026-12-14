import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import type { components } from '@/api/schema';
import { Badge, Card } from '@/components/ui';
import { CaveatList } from '@/components/CaveatList';
import { useTheme } from '@/theme/ThemeProvider';
import { spacing, typography } from '@/theme/tokens';

import {
  isInsightBalanceData,
  isInsightFatigueData,
  isInsightMovementData,
  isInsightMuscleData,
  isInsightProgressData,
} from './insightsApi';
import { caveatLabel, formatNumber, formatPercent, MISSING } from './format';

/** Insight du contrat généré (feature 12). */
type Insight = components['schemas']['Insight'];

/** Catalogue muscles : code → nom localisé ; `null` tant que le catalogue charge. */
export type MuscleNames = ReadonlyMap<string, string> | null;

/** Tonalité du badge de suffisance de données. */
const SUFFICIENCY_TONE: Record<string, 'success' | 'warning' | 'destructive'> = {
  sufficient: 'success',
  limited: 'warning',
  insufficient: 'destructive',
};

/**
 * Carte d'un insight (F15) : titre, badge de suffisance, résumé, corps typé
 * (guards runtime — `data` est `unknown` dans le schéma généré) puis réserves.
 *
 * Règles de contenu scientifique :
 * - suffisance `insufficient` (ou type inconnu) → message unique, aucune
 *   interprétation ;
 * - fatigue = indicateur INDIRECT (libellés du backend) ;
 * - balance `comparable: false` → AUCUN écart chiffré présenté ;
 * - progression : le niveau de comparabilité vient du backend, jamais recalculé.
 */
export function InsightCard({
  insight,
  muscleNames,
}: {
  insight: Insight;
  muscleNames?: MuscleNames;
}) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  const locale = i18n.resolvedLanguage ?? 'fr';

  const insufficient = insight.sufficiency === 'insufficient';

  return (
    <Card>
      <View style={styles.header}>
        <Text style={[styles.title, { color: colors.foreground }]}>
          {t(`insights.cards.${insight.type}.title`)}
        </Text>
        <Badge
          label={t(`insights.sufficiency.${insight.sufficiency}`)}
          tone={SUFFICIENCY_TONE[insight.sufficiency] ?? 'neutral'}
        />
      </View>

      {insufficient ? (
        // Aucune interprétation possible : message unique du backend.
        <Text style={[styles.mutedText, { color: colors.mutedForeground }]}>
          {t('insights.insufficientMessage')}
        </Text>
      ) : (
        <>
          <Text style={[styles.mutedText, { color: colors.mutedForeground }]}>
            {t(`insights.cards.${insight.type}.summary`)}
          </Text>
          <InsightBody insight={insight} muscleNames={muscleNames ?? null} locale={locale} />
        </>
      )}

      {insight.caveats.length > 0 ? (
        <View style={styles.caveats}>
          <CaveatList items={insight.caveats.map((code) => caveatLabel(t, code))} />
        </View>
      ) : null}
    </Card>
  );
}

/** Corps typé d'un insight (switch sur le type + guards runtime). */
function InsightBody({
  insight,
  muscleNames,
  locale,
}: {
  insight: Insight;
  muscleNames: MuscleNames;
  locale: string;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();

  switch (insight.type) {
    case 'muscle': {
      if (!isInsightMuscleData(insight.data)) {
        return (
          <Text style={[styles.mutedText, { color: colors.mutedForeground }]}>
            {t('insights.insufficientMessage')}
          </Text>
        );
      }
      return (
        <View style={styles.rows}>
          {insight.data.channels.map((channel) => {
            const name = channel.muscle_code
              ? (muscleNames?.get(channel.muscle_code) ?? channel.muscle_code)
              : t('insights.cards.muscle.noMuscleDeclared');
            return (
              <View key={String(channel.channel_id)} style={styles.rowBetween}>
                <View style={styles.rowLeft}>
                  <Text style={[styles.rowLabel, { color: colors.foreground }]}>{name}</Text>
                  {channel.side === 'left' || channel.side === 'right' ? (
                    <Badge label={t(`insights.side.${channel.side}`)} tone="neutral" />
                  ) : null}
                </View>
                <Text style={[styles.rowValue, { color: colors.mutedForeground }]}>
                  RMS {formatNumber(channel.mean_rms, locale)}
                  {channel.share_pct !== null
                    ? ` · ${t('insights.cards.muscle.share', { value: formatNumber(channel.share_pct, locale) })}`
                    : ''}
                </Text>
              </View>
            );
          })}
        </View>
      );
    }

    case 'movement': {
      if (!isInsightMovementData(insight.data)) {
        return (
          <Text style={[styles.mutedText, { color: colors.mutedForeground }]}>
            {t('insights.insufficientMessage')}
          </Text>
        );
      }
      const rows: [string, string][] = [
        [t('insights.cards.movement.repetitionCount'), formatNumber(insight.data.repetition_count, locale, 0)],
        [
          t('insights.cards.movement.angularSpeedMean'),
          formatNumber(insight.data.angular_speed_mean, locale, 2),
        ],
        [
          t('insights.cards.movement.accelNormMean'),
          formatNumber(insight.data.accel_norm_mean, locale, 2),
        ],
        [t('insights.cards.movement.duration'), formatNumber(insight.data.duration_s, locale, 1)],
      ];
      return (
        <View style={styles.rows}>
          {rows.map(([label, value]) => (
            <View key={label} style={styles.rowBetween}>
              <Text style={[styles.rowLabel, { color: colors.mutedForeground }]}>{label}</Text>
              <Text style={[styles.rowValue, { color: colors.foreground }]}>{value}</Text>
            </View>
          ))}
        </View>
      );
    }

    case 'fatigue': {
      if (!isInsightFatigueData(insight.data)) {
        return (
          <Text style={[styles.mutedText, { color: colors.mutedForeground }]}>
            {t('insights.insufficientMessage')}
          </Text>
        );
      }
      const direction = insight.data.direction;
      const rows: [string, string][] = [
        [t('insights.cards.fatigue.drift'), formatPercent(insight.data.drift_pct, locale)],
        [
          t('insights.cards.fatigue.directionLabel'),
          direction === null ? MISSING : t(`insights.cards.fatigue.direction.${direction}`),
        ],
        [
          t('insights.cards.fatigue.windowsUsed'),
          formatNumber(insight.data.windows_used, locale, 0),
        ],
      ];
      return (
        <View style={styles.rows}>
          {rows.map(([label, value]) => (
            <View key={label} style={styles.rowBetween}>
              <Text style={[styles.rowLabel, { color: colors.mutedForeground }]}>{label}</Text>
              <Text style={[styles.rowValue, { color: colors.foreground }]}>{value}</Text>
            </View>
          ))}
        </View>
      );
    }

    case 'balance': {
      if (!isInsightBalanceData(insight.data)) {
        return (
          <Text style={[styles.mutedText, { color: colors.mutedForeground }]}>
            {t('insights.insufficientMessage')}
          </Text>
        );
      }
      // Règle stricte : `comparable: false` → aucun écart chiffré présenté.
      if (!insight.data.comparable) {
        return (
          <Text style={[styles.mutedText, { color: colors.mutedForeground }]}>
            {t('insights.cards.balance.notComparable')}
          </Text>
        );
      }
      return (
        <View style={styles.rows}>
          {insight.data.pairs.map((pair, index) => {
            const name = pair.muscle_code
              ? (muscleNames?.get(pair.muscle_code) ?? pair.muscle_code)
              : t('insights.cards.muscle.noMuscleDeclared');
            return (
              <View key={`${pair.muscle_code ?? 'muscle'}-${index}`} style={styles.rowBetween}>
                <Text style={[styles.rowLabel, { color: colors.foreground }]}>{name}</Text>
                <Text style={[styles.rowValue, { color: colors.mutedForeground }]}>
                  {t('insights.cards.balance.left')} {formatNumber(pair.left, locale)} ·{' '}
                  {t('insights.cards.balance.right')} {formatNumber(pair.right, locale)} ·{' '}
                  {t('insights.cards.balance.diff')} {formatPercent(pair.diff_pct, locale)}
                </Text>
              </View>
            );
          })}
        </View>
      );
    }

    case 'progress': {
      if (!isInsightProgressData(insight.data) || insight.data.previous_session_id === null) {
        return (
          <Text style={[styles.mutedText, { color: colors.mutedForeground }]}>
            {t('insights.cards.progress.noPrevious')}
          </Text>
        );
      }
      const level = insight.data.level;
      return (
        <View style={styles.rows}>
          <View style={styles.rowBetween}>
            <Text style={[styles.rowLabel, { color: colors.mutedForeground }]}>
              {t('insights.cards.progress.level')}
            </Text>
            <Text style={[styles.rowValue, { color: colors.foreground }]}>
              {level === null ? MISSING : t(`common.comparability.${level}`)}
            </Text>
          </View>
          {insight.data.reasons.length > 0 ? (
            <View style={styles.reasons}>
              <Text style={[styles.rowLabel, { color: colors.mutedForeground }]}>
                {t('insights.cards.progress.reasonsTitle')}
              </Text>
              {insight.data.reasons.map((reason, index) => (
                <View key={index} style={styles.row}>
                  <Text style={[styles.bullet, { color: colors.mutedForeground }]}>•</Text>
                  {/* Raisons fournies par le backend, affichées telles quelles. */}
                  <Text style={[styles.mutedText, { color: colors.mutedForeground, flex: 1 }]}>
                    {reason}
                  </Text>
                </View>
              ))}
            </View>
          ) : null}
        </View>
      );
    }

    default:
      // Type inattendu (évolution du contrat) : jamais de silence, jamais d'invention.
      return (
        <Text style={[styles.mutedText, { color: colors.mutedForeground }]}>
          {t('insights.insufficientMessage')}
        </Text>
      );
  }
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    marginBottom: spacing.xs,
  },
  title: {
    ...typography.callout,
    fontWeight: '600',
    flex: 1,
  },
  mutedText: {
    ...typography.footnote,
  },
  rows: {
    marginTop: spacing.sm,
    gap: spacing.sm,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  rowLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    flex: 1,
  },
  rowLabel: {
    ...typography.footnote,
  },
  rowValue: {
    ...typography.footnote,
    fontVariant: ['tabular-nums'],
  },
  reasons: {
    marginTop: spacing.sm,
    gap: spacing.xs,
  },
  row: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  bullet: {
    ...typography.footnote,
  },
  caveats: {
    marginTop: spacing.sm,
  },
});