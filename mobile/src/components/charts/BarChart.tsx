import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useTheme } from '@/theme/ThemeProvider';
import { chartPalette, radius, spacing, typography } from '@/theme/tokens';
import { withAlpha } from '@/lib/chart';

/**
 * Graphique à barres verticales (miroir de `DayBars`/`DailyActivityCard` du
 * frontend) — fait avec des Views (pas de SVG : barres rectangulaires à coins
 * arrondis, plus net en RN). Opacité proportionnelle à la valeur ; jour à zéro
 * = barre minimale neutre.
 */

export interface BarChartBar {
  key: string;
  /** Libellé affiché sous la barre (null = pas de label). */
  label: string | null;
  value: number;
}

export interface BarChartProps {
  bars: readonly BarChartBar[];
  /** Hauteur de la zone de barres. */
  height?: number;
  accent?: string;
  /** Tap sur une barre → index. */
  onSelect?: (index: number) => void;
  /** Nombre maximum de labels affichés (répartition automatique). */
  maxLabels?: number;
}

/** Hauteur minimale d'une barre non nulle (lisibilité). */
const MIN_BAR = 6;
/** Épaisseur de la barre des jours à zéro. */
const ZERO_BAR = 3;

export function BarChart({ bars, height = 120, accent: accentProp, onSelect, maxLabels = 7 }: BarChartProps) {
  const { colors, scheme } = useTheme();
  const accent = accentProp ?? (scheme === 'dark' ? chartPalette.dark : chartPalette.light)[0];

  if (bars.length === 0) return null;
  const maxValue = Math.max(...bars.map((b) => b.value), 1);

  // Labels : on en affiche au plus `maxLabels`, répartis uniformément.
  const labelEvery = Math.max(1, Math.ceil(bars.length / maxLabels));

  return (
    <View>
      <View style={[styles.barsRow, { height }]}>
        {bars.map((bar, index) => {
          const ratio = bar.value / maxValue;
          const barHeight =
            bar.value <= 0 ? ZERO_BAR : Math.max(MIN_BAR, ratio * (height - 4));
          const barColor =
            bar.value <= 0 ? colors.muted : withAlpha(accent, 0.35 + 0.65 * ratio);
          return (
            <Pressable
              key={bar.key}
              style={styles.barColumn}
              disabled={!onSelect}
              onPress={() => onSelect?.(index)}
              accessibilityRole={onSelect ? 'button' : undefined}
              accessibilityLabel={bar.label ?? undefined}
            >
              <View
                style={[
                  styles.bar,
                  {
                    height: barHeight,
                    backgroundColor: barColor,
                    borderTopLeftRadius: bar.value > 0 ? radius.xs : radius.full,
                    borderTopRightRadius: bar.value > 0 ? radius.xs : radius.full,
                    borderBottomLeftRadius: radius.full,
                    borderBottomRightRadius: radius.full,
                  },
                ]}
              />
            </Pressable>
          );
        })}
      </View>
      {/* Labels X : un sur `labelEvery`, aligné sous sa barre. */}
      <View style={styles.labelsRow}>
        {bars.map((bar, index) => (
          <View key={bar.key} style={styles.barColumn}>
            {bar.label !== null && index % labelEvery === 0 ? (
              <Text
                style={[styles.label, { color: colors.mutedForeground }]}
                numberOfLines={1}
              >
                {bar.label}
              </Text>
            ) : null}
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  barsRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: spacing.xs,
  },
  barColumn: {
    flex: 1,
    justifyContent: 'flex-end',
    alignItems: 'stretch',
  },
  bar: {
    width: '100%',
  },
  labelsRow: {
    flexDirection: 'row',
    gap: spacing.xs,
    marginTop: spacing.xs,
  },
  label: {
    ...typography.caption,
    fontSize: 9,
    textAlign: 'center',
  },
});