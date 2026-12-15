import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Defs, LinearGradient, Path, Stop, Circle, Svg } from 'react-native-svg';

import { useTheme } from '@/theme/ThemeProvider';
import { chartPalette, spacing, typography } from '@/theme/tokens';

/**
 * Graphique en aire + ligne (miroir de `DurationArea`/`WeightArea`/`TrendCard`
 * du frontend) — fait main en react-native-svg, zéro dépendance.
 *
 * Particularités RN :
 *  - largeur mesurée via onLayout (pas de ResponsiveContainer) ;
 *  - interactions par Pressable + locationX (les paths SVG ne portent pas
 *    d'évènements) ;
 *  - dégradé vertical accent → transparent (LinearGradient SVG).
 */

export interface AreaChartPoint {
  /** Libellé affiché (date courte). */
  label: string;
  value: number;
}

export interface AreaChartProps {
  points: readonly AreaChartPoint[];
  /** Hauteur de la zone de dessin (hors labels). */
  height?: number;
  /** Couleur d'accent (défaut : première teinte de la palette). */
  accent?: string;
  /** Axe Y ancré à zéro (activité) ; false = min-max (poids). */
  zeroBased?: boolean;
  /** Affiche un point sur chaque valeur (petites séries). */
  showDots?: boolean;
  /** Tap sur le graph → index du point le plus proche. */
  onSelect?: (index: number) => void;
  /** Nombre max de repères X affichés (même sémantique que `BarChart`). */
  maxLabels?: number;
}

/** Marge interne (px) pour que le trait ne soit pas coupé aux bords. */
const PAD = 6;

export function AreaChart({
  points,
  height = 160,
  accent: accentProp,
  zeroBased = true,
  showDots = false,
  onSelect,
  maxLabels = 4,
}: AreaChartProps) {
  const { colors, scheme } = useTheme();
  const [width, setWidth] = useState(0);
  // Identifiant unique du dégradé (référence url(#…) dans le même svg).
  const gradientId = useMemo(() => `area-grad-${Math.random().toString(36).slice(2, 9)}`, []);

  const accent = accentProp ?? (scheme === 'dark' ? chartPalette.dark : chartPalette.light)[0];

  const geometry = useMemo(() => {
    if (points.length === 0 || width <= PAD * 2) return null;
    const values = points.map((p) => p.value);
    const rawMax = Math.max(...values);
    const rawMin = Math.min(...values);
    const max = zeroBased ? Math.max(rawMax, 1) : rawMax;
    const min = zeroBased ? 0 : rawMin;
    const span = max - min || 1;
    const innerWidth = width - PAD * 2;
    const innerHeight = height - PAD * 2;
    const coords = points.map((p, i) => {
      const x = points.length === 1 ? width / 2 : PAD + (i / (points.length - 1)) * innerWidth;
      const y = PAD + innerHeight - ((p.value - min) / span) * innerHeight;
      return { x, y };
    });
    const first = coords[0];
    const last = coords[coords.length - 1];
    if (!first || !last) return null;
    const line = coords.map((c, i) => `${i === 0 ? 'M' : 'L'}${c.x.toFixed(2)} ${c.y.toFixed(2)}`).join(' ');
    const area = `${line} L${last.x.toFixed(2)} ${height - PAD} L${first.x.toFixed(2)} ${height - PAD} Z`;
    return { coords, line, area };
  }, [points, width, height, zeroBased]);

  const handlePress = (locationX: number) => {
    if (!onSelect || !geometry || geometry.coords.length === 0) return;
    // Point le plus proche horizontalement.
    let best = 0;
    let bestDist = Infinity;
    geometry.coords.forEach((c, i) => {
      const dist = Math.abs(c.x - locationX);
      if (dist < bestDist) {
        bestDist = dist;
        best = i;
      }
    });
    onSelect(best);
  };

  // Labels X : au plus `maxLabels` repères répartis (premier, …, dernier).
  const xLabels = useMemo(() => {
    if (points.length === 0) return [] as { text: string; align: 'left' | 'center' | 'right' }[];
    const count = Math.min(Math.max(1, maxLabels), points.length);
    const labels: { text: string; align: 'left' | 'center' | 'right' }[] = [];
    for (let i = 0; i < count; i += 1) {
      const index = count === 1 ? 0 : Math.round((i / (count - 1)) * (points.length - 1));
      const point = points[index];
      if (!point) continue;
      labels.push({
        text: point.label,
        align: i === 0 ? 'left' : i === count - 1 ? 'right' : 'center',
      });
    }
    return labels;
  }, [points, maxLabels]);

  if (points.length === 0) return null;

  return (
    <View>
      <Pressable onPress={(e) => handlePress(e.nativeEvent.locationX)} disabled={!onSelect}>
        <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ height }}>
          {geometry ? (
            <Svg width={width} height={height}>
              <Defs>
                <LinearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                  <Stop offset="0" stopColor={accent} stopOpacity={0.35} />
                  <Stop offset="1" stopColor={accent} stopOpacity={0.03} />
                </LinearGradient>
              </Defs>
              <Path d={geometry.area} fill={`url(#${gradientId})`} />
              <Path
                d={geometry.line}
                stroke={accent}
                strokeWidth={2}
                fill="none"
                strokeLinejoin="round"
                strokeLinecap="round"
              />
              {showDots
                ? geometry.coords.map((c, i) => (
                    <Circle
                      key={i}
                      cx={c.x}
                      cy={c.y}
                      r={3}
                      fill={colors.card}
                      stroke={accent}
                      strokeWidth={2}
                    />
                  ))
                : null}
              {/* Point final toujours visible (valeur la plus récente). */}
              {(() => {
                const last = geometry.coords[geometry.coords.length - 1];
                if (!last) return null;
                return (
                  <Circle
                    cx={last.x}
                    cy={last.y}
                    r={4}
                    fill={accent}
                    stroke={colors.card}
                    strokeWidth={2}
                  />
                );
              })()}
            </Svg>
          ) : null}
        </View>
      </Pressable>
      {xLabels.length > 0 ? (
        <View style={styles.xLabels}>
          {xLabels.map((label, i) => (
            <Text
              key={i}
              style={[
                styles.xLabel,
                { color: colors.mutedForeground },
                label.align === 'left'
                  ? styles.alignLeft
                  : label.align === 'right'
                    ? styles.alignRight
                    : null,
              ]}
              numberOfLines={1}
            >
              {label.text}
            </Text>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  xLabels: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: spacing.xs,
    gap: spacing.sm,
  },
  xLabel: {
    ...typography.caption,
    fontSize: 10,
    flex: 1,
  },
  alignLeft: {
    textAlign: 'left',
  },
  alignRight: {
    textAlign: 'right',
  },
});