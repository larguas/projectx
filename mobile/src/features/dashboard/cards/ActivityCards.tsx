/**
 * Cartes d'activité du tableau de bord (portage mobile de
 * `DailyActivityCard.tsx` et `ActivityHeatmapCard.tsx` du frontend).
 *
 * Les données viennent des blocs `daily_activity` (14 jours UTC) et
 * `heatmap` (365 jours UTC) de la synthèse — fenêtres FIXES côté serveur,
 * indépendantes de la période/indicateur choisis pour la tendance.
 */

import { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { Card, SectionTitle } from '@/components/ui';
import { BarChart, Heatmap, type HeatmapDay } from '@/components/charts';
import { useTheme } from '@/theme/ThemeProvider';
import { spacing, typography } from '@/theme/tokens';
import { formatTotalSeconds, mediumDateLabel } from '@/lib/chart';

/** Carte « Activité quotidienne » : barres sur 14 jours UTC. */
export function DailyActivityCard({
  days,
}: {
  days: readonly { date: string; session_count: number; duration_s: number }[];
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();

  const bars = useMemo(
    () =>
      days.map((day) => ({
        key: day.date,
        label: null,
        value: day.session_count,
      })),
    [days],
  );

  const [selected, setSelected] = useState<number | null>(null);
  const selectedDay = selected !== null ? days[selected] : undefined;

  const totalSessions = days.reduce((sum, day) => sum + day.session_count, 0);
  const totalDuration = days.reduce((sum, day) => sum + day.duration_s, 0);

  return (
    <Card>
      <SectionTitle>{t('dashboard.dailyActivity.title')}</SectionTitle>
      <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
        {t('dashboard.dailyActivity.subtitle')}
      </Text>

      <View style={styles.chartWrap}>
        <BarChart
          bars={bars}
          height={120}
          maxLabels={0}
          onSelect={(index) => setSelected(index === selected ? null : index)}
        />
      </View>

      {/* Ligne d'inspection : jour sélectionné (tap) ou totaux 14 jours. */}
      <View style={styles.footerRow}>
        {selectedDay ? (
          <Text style={[styles.footerText, { color: colors.foreground }]}>
            {mediumDateLabel(selectedDay.date)} —{' '}
            {t('dashboard.dailyActivity.sessions', {
              count: selectedDay.session_count,
              n: selectedDay.session_count,
            })}{' '}
            · {formatTotalSeconds(selectedDay.duration_s)}
          </Text>
        ) : (
          <Text style={[styles.footerText, { color: colors.mutedForeground }]}>
            {t('dashboard.dailyActivity.total', {
              n: totalSessions,
              duration: formatTotalSeconds(totalDuration),
            })}
          </Text>
        )}
      </View>
    </Card>
  );
}

/** Carte « Heatmap annuelle » : grille GitHub 365 jours, tap → inspection. */
export function HeatmapCard({ days }: { days: readonly HeatmapDay[] }) {
  const { t } = useTranslation();
  const { colors } = useTheme();

  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const selectedDay = useMemo(
    () => days.find((day) => day.date === selectedDate) ?? null,
    [days, selectedDate],
  );

  return (
    <Card>
      <SectionTitle>{t('dashboard.heatmap.title')}</SectionTitle>
      <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>
        {t('dashboard.heatmap.subtitle')}
      </Text>

      <View style={styles.chartWrap}>
        <Heatmap
          days={days}
          selectedDate={selectedDate}
          onSelectDay={(day) => setSelectedDate(day.date === selectedDate ? null : day.date)}
        />
      </View>

      {selectedDay ? (
        <View style={styles.footerRow}>
          <Text style={[styles.footerText, { color: colors.foreground }]}>
            {mediumDateLabel(selectedDay.date)} —{' '}
            {t('dashboard.dailyActivity.sessions', {
              count: selectedDay.session_count,
              n: selectedDay.session_count,
            })}{' '}
            · {formatTotalSeconds(selectedDay.duration_s)}
          </Text>
        </View>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  subtitle: {
    ...typography.footnote,
    marginTop: spacing.xs,
    marginBottom: spacing.md,
  },
  chartWrap: {
    marginTop: spacing.xs,
  },
  footerRow: {
    marginTop: spacing.md,
  },
  footerText: {
    ...typography.caption,
    fontSize: 12,
    fontVariant: ['tabular-nums'],
  },
});