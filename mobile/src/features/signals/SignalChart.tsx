import { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Line, Path } from 'react-native-svg';
import { useTranslation } from 'react-i18next';

import { useTheme } from '@/theme/ThemeProvider';
import { radius, spacing, typography } from '@/theme/tokens';

import type { SignalChannelSeries } from './types';

/**
 * Graphique d'enveloppe min/max d'un canal (F12 simplifiée) — rendu
 * `react-native-svg`, une courbe par canal.
 *
 * Règles de tracé :
 * - les points `NaN` (contrat : `null` côté API) ne sont jamais tracés : la
 *   série est découpée en segments contigus finis, chacun avec son propre
 *   polygone — l'alignement temporel est préservé ;
 * - décimation : au plus `width` buckets (un par pixel logique), en
 *   conservant min ET max de chaque regroupement (l'enveloppe ne ment pas) ;
 * - aucune interpolation inventée entre buckets : uniquement les bornes
 *   fournies par le backend.
 */

/** Segment contigu de points finis (index dans la série d'origine). */
interface FiniteSegment {
  start: number;
  end: number;
}

/** Découpe une série en segments contigus entièrement finis (min et max). */
export function finiteSegments(series: SignalChannelSeries): FiniteSegment[] {
  const segments: FiniteSegment[] = [];
  let start = -1;
  for (let i = 0; i < series.times.length; i += 1) {
    const min = series.min[i];
    const max = series.max[i];
    const finite = min !== undefined && max !== undefined && Number.isFinite(min) && Number.isFinite(max);
    if (finite && start === -1) start = i;
    if (!finite && start !== -1) {
      segments.push({ start, end: i - 1 });
      start = -1;
    }
  }
  if (start !== -1) segments.push({ start, end: series.times.length - 1 });
  return segments;
}

/** Polygone d'enveloppe (SVG path) d'un segment décimé à `maxPoints` buckets. */
export function envelopePath(
  series: SignalChannelSeries,
  segment: FiniteSegment,
  width: number,
  height: number,
  globalMin: number,
  globalMax: number,
): string {
  const count = segment.end - segment.start + 1;
  if (count <= 0 || width <= 0 || height <= 0) return '';

  // Décimation : regroupements de `bucketSize` buckets consécutifs.
  const bucketSize = Math.max(1, Math.ceil(count / width));
  const buckets: { x: number; min: number; max: number }[] = [];
  for (let offset = 0; offset < count; offset += bucketSize) {
    const from = segment.start + offset;
    const to = Math.min(segment.start + offset + bucketSize, segment.end + 1);
    let bucketMin = Infinity;
    let bucketMax = -Infinity;
    let sumTime = 0;
    for (let i = from; i < to; i += 1) {
      const min = series.min[i];
      const max = series.max[i];
      if (min === undefined || max === undefined) continue;
      if (min < bucketMin) bucketMin = min;
      if (max > bucketMax) bucketMax = max;
      sumTime += series.times[i] ?? 0;
    }
    if (!Number.isFinite(bucketMin) || !Number.isFinite(bucketMax)) continue;
    const t = sumTime / (to - from);
    buckets.push({ x: t, min: bucketMin, max: bucketMax });
  }
  if (buckets.length === 0) return '';

  // Bornes de normalisation : fenêtre globale de la série (marge 5 %).
  const span = globalMax - globalMin;
  const padding = span > 0 ? span * 0.05 : Math.max(Math.abs(globalMax) * 0.05, 0.05);
  const yMin = globalMin - padding;
  const yMax = globalMax + padding;
  const ySpan = yMax - yMin || 1;

  const tMin = series.times[segment.start] ?? 0;
  const tMax = series.times[segment.end] ?? tMin + 1;
  const tSpan = tMax - tMin || 1;

  const toX = (t: number) => ((t - tMin) / tSpan) * width;
  const toY = (value: number) => height - ((value - yMin) / ySpan) * height;

  // Aller le long du max, retour le long du min (polygone fermé).
  const parts: string[] = [];
  buckets.forEach((bucket, index) => {
    const command = index === 0 ? 'M' : 'L';
    parts.push(`${command}${toX(bucket.x).toFixed(2)},${toY(bucket.max).toFixed(2)}`);
  });
  for (let i = buckets.length - 1; i >= 0; i -= 1) {
    const bucket = buckets[i];
    if (bucket === undefined) continue;
    parts.push(`L${toX(bucket.x).toFixed(2)},${toY(bucket.min).toFixed(2)}`);
  }
  parts.push('Z');
  return parts.join(' ');
}

/** Min/max globaux d'une série (points finis uniquement) ; null si vide. */
export function seriesExtremes(series: SignalChannelSeries): { min: number; max: number } | null {
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < series.times.length; i += 1) {
    const valueMin = series.min[i];
    const valueMax = series.max[i];
    if (valueMin !== undefined && valueMin < min) min = valueMin;
    if (valueMax !== undefined && valueMax > max) max = valueMax;
  }
  return Number.isFinite(min) && Number.isFinite(max) ? { min, max } : null;
}

interface SignalChartProps {
  series: SignalChannelSeries;
  /** Couleur de l'enveloppe (palette chart, résolue par l'appelant). */
  color: string;
  /** Largeur logique disponible (décimation + échelle X). */
  width: number;
  /** Hauteur du tracé. */
  height?: number;
  /** Libellé d'accessibilité (décrit la courbe). */
  accessibilityLabel: string;
}

/** Enveloppe min/max d'un canal (SVG) — voir règles de tracé ci-dessus. */
export function SignalChart({
  series,
  color,
  width,
  height = 96,
  accessibilityLabel,
}: SignalChartProps) {
  const { colors, scheme } = useTheme();
  const { t } = useTranslation();

  const { paths, zeroLineY, hasData } = useMemo(() => {
    const segments = finiteSegments(series);
    const extremes = seriesExtremes(series);
    if (extremes === null || segments.length === 0 || width <= 0) {
      return { paths: [] as string[], zeroLineY: null, hasData: false };
    }
    const built = segments
      .map((segment) => envelopePath(series, segment, width, height, extremes.min, extremes.max))
      .filter((path) => path.length > 0);
    // Ligne zéro (si l'enveloppe traverse zéro) : repère visuel honnête.
    const span = extremes.max - extremes.min;
    const padding = span > 0 ? span * 0.05 : Math.max(Math.abs(extremes.max) * 0.05, 0.05);
    const yMin = extremes.min - padding;
    const yMax = extremes.max + padding;
    const zeroVisible = yMin < 0 && yMax > 0;
    const zero = zeroVisible
      ? height - ((0 - yMin) / (yMax - yMin || 1)) * height
      : null;
    return { paths: built, zeroLineY: zero, hasData: true };
  }, [series, width, height]);

  if (!hasData) {
    return (
      <View
        style={[styles.empty, { height, borderColor: colors.border }]}
        accessibilityLabel={accessibilityLabel}
      >
        <Text style={[styles.emptyText, { color: colors.mutedForeground }]}>
          {t('signals.states.channelUnavailable')}
        </Text>
      </View>
    );
  }

  return (
    <View
      style={[styles.chart, { height, borderColor: colors.border }]}
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="image"
    >
      <Svg width={width} height={height}>
        {zeroLineY !== null ? (
          <Line
            x1={0}
            y1={zeroLineY}
            x2={width}
            y2={zeroLineY}
            stroke={scheme === 'dark' ? colors.border : colors.border}
            strokeDasharray="4 4"
            strokeWidth={1}
          />
        ) : null}
        {paths.map((path, index) => (
          <Path key={index} d={path} fill={color} fillOpacity={0.35} stroke={color} strokeWidth={1} />
        ))}
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  chart: {
    borderWidth: 1,
    borderRadius: radius.sm,
    overflow: 'hidden',
  },
  empty: {
    borderWidth: 1,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.md,
  },
  emptyText: {
    ...typography.caption,
    textAlign: 'center',
  },
});