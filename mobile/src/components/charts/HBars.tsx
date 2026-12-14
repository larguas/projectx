import { StyleSheet, Text, View } from 'react-native';

import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing, typography } from '@/theme/tokens';
import { withAlpha } from '@/lib/chart';

/**
 * Barres horizontales (miroir de `GroupBars`/`WindowComparison` du frontend) :
 * libellé + barre proportionnelle + valeur. Utilisé pour « Groupes actifs »
 * (top 3) et les comparaisons de fenêtres.
 */

export interface HBarRow {
  key: string;
  label: string;
  value: number;
  /** Valeur affichée (défaut : formatée avec l'unité fournie). */
  displayValue?: string;
  /** Couleur de la barre (défaut : accent du thème). */
  color?: string;
}

export interface HBarsProps {
  rows: readonly HBarRow[];
  /** Unité suffixée (ex. « µV »). */
  unit?: string;
  /** Largeur du libellé (px). */
  labelWidth?: number;
}

export function HBars({ rows, unit, labelWidth = 90 }: HBarsProps) {
  const { colors } = useTheme();
  if (rows.length === 0) return null;
  const maxValue = Math.max(...rows.map((r) => r.value), 1);

  return (
    <View style={styles.container}>
      {rows.map((row) => {
        const ratio = row.value / maxValue;
        const width = Math.max(6, ratio * 100);
        const barColor = row.color ?? colors.volt;
        return (
          <View key={row.key} style={styles.row}>
            <Text
              style={[styles.label, { color: colors.mutedForeground, width: labelWidth }]}
              numberOfLines={1}
            >
              {row.label}
            </Text>
            <View style={[styles.track, { backgroundColor: withAlpha(colors.mutedForeground, 0.15) }]}>
              <View
                style={[
                  styles.fill,
                  {
                    width: `${width}%`,
                    backgroundColor: barColor,
                    borderRadius: radius.full,
                  },
                ]}
              />
            </View>
            <Text style={[styles.value, { color: colors.foreground }]}>
              {row.displayValue ??
                `${row.value.toLocaleString(undefined, { maximumFractionDigits: 1 })}${unit ? ` ${unit}` : ''}`}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: spacing.sm,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  label: {
    ...typography.caption,
  },
  track: {
    flex: 1,
    height: 8,
    borderRadius: radius.full,
    overflow: 'hidden',
  },
  fill: {
    height: '100%',
  },
  value: {
    ...typography.caption,
    fontVariant: ['tabular-nums'],
    minWidth: 64,
    textAlign: 'right',
  },
});