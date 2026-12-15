/**
 * F24 (mobile) — feuille de détail d'UNE série de suivi (point + côté).
 *
 * Adaptation mobile du graphe multi-séries du frontend : une courbe par
 * série (tap sur une ligne de suivi → AreaChart des points de cette série),
 * avec dernière valeur, date de la dernière saisie et delta vs séance
 * précédente (ton NEUTRE — une variation de mensuration n'est ni bonne ni
 * mauvaise). Les calculs (séries, deltas) viennent du backend uniquement.
 */

import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { Button } from '@/components/ui';
import { AreaChart } from '@/components/charts/AreaChart';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing, typography } from '@/theme/tokens';
import { parseIsoDateLocal } from '@/lib/isoForm';
import type { components } from '@/api/schema';

type MeasurementSiteSeries = components['schemas']['MeasurementSiteSeries'];

interface MeasurementSeriesSheetProps {
  visible: boolean;
  /** Série à afficher (null = rien, la feuille reste montée). */
  series: MeasurementSiteSeries | null;
  /** Libellé du point de mesure (catalogue backend). */
  siteLabel: string;
  onClose: () => void;
}

export function MeasurementSeriesSheet({
  visible,
  series,
  siteLabel,
  onClose,
}: MeasurementSeriesSheetProps) {
  const { t, i18n } = useTranslation();
  const { colors } = useTheme();
  if (series === null) {
    return <Modal visible={false} transparent />;
  }

  const locale = i18n.language;
  const cm = (value: number) =>
    `${new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(value)} ${t('common.units.centimeters')}`;
  const shortDate = (iso: string) => {
    const date = parseIsoDateLocal(iso);
    if (date === null) return iso;
    return new Intl.DateTimeFormat(locale, { day: '2-digit', month: 'short' }).format(date);
  };
  const fullDate = (iso: string) => {
    const date = parseIsoDateLocal(iso);
    if (date === null) return iso;
    return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', year: 'numeric' }).format(date);
  };

  const delta = series.delta_cm;
  const deltaText =
    delta === null
      ? '—'
      : `${delta > 0 ? '+' : ''}${new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(delta)} ${t('common.units.centimeters')}`;

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={[styles.backdrop, { backgroundColor: colors.overlay }]} onPress={onClose} />
      <View style={[styles.sheet, { backgroundColor: colors.card }]}>
        <Text style={[styles.sheetTitle, { color: colors.foreground }]}>
          {t('settings.measurements.series.chartTitle', { site: siteLabel })}
        </Text>

        <View style={styles.summary}>
          <View style={styles.summaryItem}>
            <Text style={[styles.summaryLabel, { color: colors.mutedForeground }]}>
              {t('settings.measurements.series.latestLabel')}
            </Text>
            <Text style={[styles.summaryValue, { color: colors.foreground }]}>
              {cm(series.latest_cm)}
            </Text>
          </View>
          <View style={styles.summaryItem}>
            <Text style={[styles.summaryLabel, { color: colors.mutedForeground }]}>
              {t('settings.measurements.series.deltaLabel')}
            </Text>
            {/* Ton NEUTRE : une variation de mensuration n'est ni bonne ni mauvaise. */}
            <Text style={[styles.summaryValue, { color: colors.mutedForeground }]}>{deltaText}</Text>
          </View>
        </View>
        <Text style={[styles.lastMeasured, { color: colors.mutedForeground }]}>
          {t('settings.measurements.series.lastMeasured', { date: fullDate(series.latest_on) })}
        </Text>

        <AreaChart
          points={series.points.map((point) => ({
            label: shortDate(point.date),
            value: point.value_cm,
          }))}
          height={220}
          zeroBased={false}
          showDots
          formatValue={cm}
        />

        <Button title={t('settings.measurements.series.close')} variant="ghost" onPress={onClose} fullWidth />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
  },
  sheet: {
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    padding: spacing.xl,
    gap: spacing.md,
  },
  sheetTitle: {
    ...typography.heading,
  },
  summary: {
    flexDirection: 'row',
    gap: spacing.xl,
  },
  summaryItem: {
    gap: spacing.xs,
  },
  summaryLabel: {
    ...typography.caption,
  },
  summaryValue: {
    ...typography.heading,
  },
  lastMeasured: {
    ...typography.footnote,
  },
});