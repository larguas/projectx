import { StyleSheet, Text, View } from 'react-native';

import { useTheme } from '@/theme/ThemeProvider';
import { chartPalette, radius, spacing, typography } from '@/theme/tokens';

/**
 * Barres miroir gauche/droite (miroir de `BalanceCard.tsx` du frontend) :
 * équilibre musculaire — barre gauche alignée à droite, barre droite alignée à
 * gauche, séparateur central. L'asymétrie est calculée par le backend
 * (`asymmetry_pct`) — jamais recalculée ici (règle : pas de logique métier
 * dupliquée).
 */

export interface MirrorBarRow {
  key: string;
  name: string;
  groupName: string;
  left: number | null;
  right: number | null;
  /** Asymétrie fournie par le backend (%), null si non calculable. */
  asymmetryPct: number | null;
}

export interface MirrorBarsProps {
  rows: readonly MirrorBarRow[];
  /** Bandeau d'asymétrie (défaut : badges seuil 10 % / 25 %). */
  renderAsymmetry?: (row: MirrorBarRow) => React.ReactNode;
}

export function MirrorBars({ rows, renderAsymmetry }: MirrorBarsProps) {
  const { colors, scheme } = useTheme();
  const palette = scheme === 'dark' ? chartPalette.dark : chartPalette.light;
  const leftColor = palette[0];
  const rightColor = palette[1] ?? palette[0];

  if (rows.length === 0) return null;
  const maxSide = Math.max(
    ...rows.flatMap((r) => [r.left ?? 0, r.right ?? 0]),
    1,
  );

  return (
    <View style={styles.container}>
      {rows.map((row) => {
        const leftWidth = row.left !== null ? Math.max(4, (row.left / maxSide) * 100) : 0;
        const rightWidth = row.right !== null ? Math.max(4, (row.right / maxSide) * 100) : 0;
        return (
          <View key={row.key} style={styles.row}>
            <View style={styles.header}>
              <Text style={[styles.name, { color: colors.foreground }]} numberOfLines={1}>
                {row.name}
              </Text>
              <Text style={[styles.group, { color: colors.mutedForeground }]} numberOfLines={1}>
                {row.groupName}
              </Text>
              {renderAsymmetry ? (
                renderAsymmetry(row)
              ) : (
                <Text style={[styles.asymmetry, { color: colors.mutedForeground }]}>
                  {row.asymmetryPct !== null
                    ? `${row.asymmetryPct.toLocaleString(undefined, { maximumFractionDigits: 1 })} %`
                    : '—'}
                </Text>
              )}
            </View>
            {/* Barres miroir + séparateur central */}
            <View style={styles.barsRow}>
              <View style={styles.leftHalf}>
                <View
                  style={[
                    styles.bar,
                    {
                      width: `${leftWidth}%`,
                      backgroundColor: leftColor,
                      borderTopLeftRadius: radius.full,
                      borderBottomLeftRadius: radius.full,
                      borderTopRightRadius: radius.xxs,
                      borderBottomRightRadius: radius.xxs,
                    },
                  ]}
                />
              </View>
              <View style={[styles.divider, { backgroundColor: colors.border }]} />
              <View style={styles.rightHalf}>
                <View
                  style={[
                    styles.bar,
                    {
                      width: `${rightWidth}%`,
                      backgroundColor: rightColor,
                      borderTopLeftRadius: radius.xxs,
                      borderBottomLeftRadius: radius.xxs,
                      borderTopRightRadius: radius.full,
                      borderBottomRightRadius: radius.full,
                    },
                  ]}
                />
              </View>
            </View>
            <View style={styles.valuesRow}>
              <Text style={[styles.sideValue, { color: colors.mutedForeground }]}>
                {row.left !== null ? row.left.toLocaleString(undefined, { maximumFractionDigits: 1 }) : '—'}
              </Text>
              <Text style={[styles.sideValue, { color: colors.mutedForeground }]}>
                {row.right !== null ? row.right.toLocaleString(undefined, { maximumFractionDigits: 1 }) : '—'}
              </Text>
            </View>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: spacing.lg,
  },
  row: {
    gap: spacing.xs,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  name: {
    ...typography.caption,
    fontWeight: '600',
    flexShrink: 1,
  },
  group: {
    ...typography.caption,
    fontSize: 10,
    flexShrink: 1,
  },
  asymmetry: {
    ...typography.caption,
    fontVariant: ['tabular-nums'],
    marginLeft: 'auto',
  },
  barsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 12,
  },
  leftHalf: {
    flex: 1,
    alignItems: 'flex-end',
  },
  rightHalf: {
    flex: 1,
    alignItems: 'flex-start',
  },
  divider: {
    width: 1,
    height: '100%',
    marginHorizontal: spacing.xs,
  },
  bar: {
    height: '100%',
  },
  valuesRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  sideValue: {
    ...typography.caption,
    fontSize: 10,
    fontVariant: ['tabular-nums'],
  },
});