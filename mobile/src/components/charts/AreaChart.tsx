import { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Circle, Defs, Line, LinearGradient, Path, Stop, Svg } from 'react-native-svg';

import { useTheme } from '@/theme/ThemeProvider';
import { chartPalette, radius, shadows, spacing, typography } from '@/theme/tokens';

/**
 * Graphique en aire + ligne (miroir de `DurationArea`/`WeightArea`/`TrendCard`
 * du frontend) — fait main en react-native-svg, zéro dépendance.
 *
 * Particularités RN :
 *  - largeur mesurée via onLayout (pas de ResponsiveContainer) ;
 *  - dégradé vertical accent → transparent (LinearGradient SVG).
 *
 * Interaction tactile (miroir du survol web) : toucher le graphe affiche un
 * réticule vertical et une infobulle (libellé + valeur du point) ancrés sur
 * le point le plus proche ; l'infobulle suit le doigt tant qu'il glisse et
 * reste épinglée après le relâchement (norme iOS : la sélection persiste
 * jusqu'au prochain toucher). Les gestes sont des observateurs passifs
 * (`onTouchStart`/`onTouchMove`, sans réclamation du répondeur) : le
 * `ScrollView` englobant continue de défiler normalement.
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
  /**
   * Ligne de référence horizontale pointillée (objectif — miroir du
   * `ReferenceLine` du frontend). Incluse dans l'échelle Y pour rester visible.
   */
  referenceValue?: number;
  /** Sélection tactile → index du point le plus proche (à chaque changement). */
  onSelect?: (index: number) => void;
  /** Nombre max de repères X affichés (même sémantique que `BarChart`). */
  maxLabels?: number;
  /** Formate la valeur du point actif dans l'infobulle (défaut : valeur brute). */
  formatValue?: (value: number) => string;
  /** Identifiant de test (cible des évènements de toucher/layout en Jest). */
  testID?: string;
}

/** Marge interne (px) pour que le trait ne soit pas coupé aux bords. */
const PAD = 6;
/** Demi-largeur estimée de l'infobulle, pour la borner horizontalement. */
const TOOLTIP_HALF = 64;

export function AreaChart({
  points,
  height = 160,
  accent: accentProp,
  zeroBased = true,
  showDots = false,
  referenceValue,
  onSelect,
  maxLabels = 4,
  formatValue = (value) => String(value),
  testID,
}: AreaChartProps) {
  const { colors, scheme } = useTheme();
  const [width, setWidth] = useState(0);
  // Index du point tactile ; null = aucune infobulle. La série peut raccourcir
  // (changement de période) : l'accès reste gardé, l'index périmé s'efface.
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  // Identifiant unique du dégradé (référence url(#…) dans le même svg).
  const gradientId = useMemo(() => `area-grad-${Math.random().toString(36).slice(2, 9)}`, []);

  const accent = accentProp ?? (scheme === 'dark' ? chartPalette.dark : chartPalette.light)[0];

  const geometry = useMemo(() => {
    if (points.length === 0 || width <= PAD * 2) return null;
    const values = points.map((p) => p.value);
    // La ligne de référence élargit l'échelle : l'objectif reste visible même
    // hors de la plage des pesées (miroir du ReferenceLine Recharts).
    if (referenceValue != null) values.push(referenceValue);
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
    const refY =
      referenceValue != null
        ? PAD + innerHeight - ((referenceValue - min) / span) * innerHeight
        : null;
    return { coords, line, area, refY };
  }, [points, width, height, zeroBased, referenceValue]);

  /** Sélectionne le point le plus proche horizontalement d'un contact. */
  const selectAt = (locationX: number) => {
    if (!geometry || geometry.coords.length === 0) return;
    let best = 0;
    let bestDist = Infinity;
    geometry.coords.forEach((c, i) => {
      const dist = Math.abs(c.x - locationX);
      if (dist < bestDist) {
        bestDist = dist;
        best = i;
      }
    });
    setActiveIndex(best);
    onSelect?.(best);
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

  const activePoint = activeIndex !== null ? (points[activeIndex] ?? null) : null;
  const activeCoord =
    activeIndex !== null && geometry ? (geometry.coords[activeIndex] ?? null) : null;

  return (
    <View>
      <View
        testID={testID}
        onTouchStart={(event) => selectAt(event.nativeEvent.locationX)}
        onTouchMove={(event) => selectAt(event.nativeEvent.locationX)}
        onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
        style={{ height }}
      >
        {geometry ? (
          <Svg width={width} height={height}>
            <Defs>
              <LinearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor={accent} stopOpacity={0.35} />
                <Stop offset="1" stopColor={accent} stopOpacity={0.03} />
              </LinearGradient>
            </Defs>
            <Path d={geometry.area} fill={`url(#${gradientId})`} />
            {/* Ligne de référence pointillée (objectif) — sous la courbe. */}
            {geometry.refY !== null ? (
              <Line
                x1={PAD}
                y1={geometry.refY}
                x2={width - PAD}
                y2={geometry.refY}
                stroke={colors.mutedForeground}
                strokeWidth={1}
                strokeDasharray="5 4"
              />
            ) : null}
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
            {/* Réticule + point surligné sous le doigt (miroir du curseur
                Recharts/`handleMove` du frontend). */}
            {activeCoord ? (
              <>
                <Line
                  x1={activeCoord.x}
                  y1={PAD}
                  x2={activeCoord.x}
                  y2={height - PAD}
                  stroke={colors.border}
                  strokeWidth={1}
                />
                <Circle
                  cx={activeCoord.x}
                  cy={activeCoord.y}
                  r={4}
                  fill={colors.card}
                  stroke={accent}
                  strokeWidth={2}
                />
              </>
            ) : null}
          </Svg>
        ) : null}
        {/* Infobulle : libellé + valeur du point tactile, au-dessus de la
            courbe, centrée sur le point (bornée pour rester dans le carte). */}
        {activePoint && activeCoord ? (
          <View
            pointerEvents="none"
            style={[
              styles.tooltip,
              {
                backgroundColor: colors.chartTooltip,
                borderColor: colors.border,
                left: Math.min(
                  Math.max(activeCoord.x, TOOLTIP_HALF),
                  Math.max(TOOLTIP_HALF, width - TOOLTIP_HALF),
                ),
              },
            ]}
          >
            <Text
              style={[styles.tooltipLabel, { color: colors.mutedForeground }]}
              numberOfLines={1}
            >
              {activePoint.label}
            </Text>
            <Text style={[styles.tooltipValue, { color: colors.foreground }]} numberOfLines={1}>
              {formatValue(activePoint.value)}
            </Text>
          </View>
        ) : null}
      </View>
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
  tooltip: {
    position: 'absolute',
    top: 0,
    maxWidth: TOOLTIP_HALF * 2,
    borderRadius: radius.xs,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    transform: [{ translateY: '-100%' }, { translateX: '-50%' }],
    zIndex: 10,
    ...shadows.soft,
  },
  tooltipLabel: {
    ...typography.caption,
    fontSize: 10,
  },
  tooltipValue: {
    ...typography.caption,
    fontSize: 12,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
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