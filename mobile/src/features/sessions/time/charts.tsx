import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { AreaChart } from '@/components/charts';
import type { components } from '@/api/schema';
import { useTheme } from '@/theme/ThemeProvider';
import { chartPalette, radius, spacing, typography } from '@/theme/tokens';
import { withAlpha } from '@/lib/chart';

import { buildSegmentRows, hasRestTaken, hasTargetMetric, hasTimeMeasurement, hasWork, timeTotal, type SegmentRow, type TargetMetric } from './timeSeries';
import { formatClockSeconds, formatGapSeconds } from './format';

/**
 * Graphes « temps de séance » (portage mobile de `time/charts.tsx` du
 * frontend) — FAITS MAIN en Views / primitive `AreaChart`, zéro dépendance
 * graphique. Couleurs résolues depuis `chartPalette` (tokens) — aucune couleur
 * en dur. Données : `segments` du récapitulatif (`GET /sessions/{id}/
 * workout-summary/`) — le backend déduplique les tours de circuit et calcule
 * écarts / tolérance ; le mobile affiche, ne recalcule rien. Valeurs NULLABLES
 * = « non mesuré » : jamais de zéro inventé, les info-détails le disent.
 *
 * Interaction mobile (miroir du survol web) : tap sur une barre / un rangée →
 * panneau de détail sous le graphe (libellé complet + valeurs), épinglé
 * jusqu'au tap suivant (norme tactile : pas de survol).
 */

type SummarySegment = components['schemas']['SummarySegment'];

/** Props communes : segments + noms d'exercice par ligne de plan. */
interface ChartProps {
  segments: readonly SummarySegment[];
  rowNames?: ReadonlyMap<number, string>;
}

/** Palette catégorielle du thème courant. */
function usePalette(): readonly string[] {
  const { scheme } = useTheme();
  return scheme === 'dark' ? chartPalette.dark : chartPalette.light;
}

/** « non mesuré » ou horloge `mm:ss` — les NULL ne deviennent jamais 0. */
function useClock() {
  const { t } = useTranslation();
  return (value: number | null): string =>
    value === null ? t('sessionTime.notMeasured') : formatClockSeconds(value);
}

/** Ligne du panneau de détail (libellé + valeur). */
interface DetailLine {
  label: string;
  value: string;
  muted?: boolean;
}

/** Panneau de détail d'une sélection (miroir des info-bulles Recharts). */
function DetailPanel({ title, lines }: { title: string; lines: DetailLine[] }) {
  const { colors } = useTheme();
  return (
    <View
      testID="segment-detail"
      style={[styles.detail, { borderColor: colors.border, backgroundColor: colors.muted }]}
    >
      <Text style={[styles.detailTitle, { color: colors.foreground }]}>{title}</Text>
      {lines.map((line, index) => (
        <View key={index} style={styles.detailRow}>
          <Text style={[styles.detailLabel, { color: colors.mutedForeground }]}>{line.label}</Text>
          <Text
            style={[
              styles.detailValue,
              { color: line.muted ? colors.mutedForeground : colors.foreground },
            ]}
          >
            {line.value}
          </Text>
        </View>
      ))}
    </View>
  );
}

/** Légende : pastille + libellé (miroir du `Legend` Recharts). */
function Legend({ items }: { items: readonly { color: string; label: string }[] }) {
  const { colors } = useTheme();
  return (
    <View style={styles.legend}>
      {items.map((item, index) => (
        <View key={index} style={styles.legendItem}>
          <View style={[styles.legendDot, { backgroundColor: item.color }]} />
          <Text style={[styles.legendLabel, { color: colors.mutedForeground }]}>{item.label}</Text>
        </View>
      ))}
    </View>
  );
}

/**
 * Barres empilées horizontales : temps de travail + repos réellement pris par
 * série/tour (miroir du `WorkRestChart` vertical du frontend). Le repos
 * prescrit vit dans le détail (tap). Segments sans AUCUNE mesure temps exclus.
 */
export function WorkRestChart({ segments, rowNames }: ChartProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const palette = usePalette();
  const clock = useClock();
  const [selected, setSelected] = useState<number | null>(null);

  const rows = buildSegmentRows(
    segments.filter((segment) => hasTimeMeasurement({ segment, label: '', title: '' })),
    rowNames,
    t,
  );
  if (rows.length === 0) return null;
  const max = Math.max(...rows.map((row) => timeTotal(row)), 1);
  const row = selected !== null ? rows[selected] : undefined;

  return (
    <View style={styles.chart}>
      <Legend
        items={[
          { color: palette[0]!, label: t('sessionTime.charts.work') },
          { color: palette[1]!, label: t('sessionTime.charts.restTaken') },
        ]}
      />
      {rows.map((entry, index) => {
        const total = timeTotal(entry);
        const workRatio = (entry.segment.work_seconds ?? 0) / max;
        const restRatio = (entry.segment.rest_taken_seconds ?? 0) / max;
        return (
          <Pressable
            key={`${entry.segment.line_order}-${entry.label}-${index}`}
            accessibilityRole="button"
            onPress={() => setSelected(index === selected ? null : index)}
            style={styles.hRow}
          >
            <Text
              style={[styles.hLabel, { color: selected === index ? colors.foreground : colors.mutedForeground }]}
              numberOfLines={1}
            >
              {entry.label}
            </Text>
            <View style={[styles.hTrack, { backgroundColor: colors.muted }]}>
              <View
                style={[
                  styles.hSegment,
                  { width: `${Math.max(workRatio * 100, entry.segment.work_seconds != null ? 2 : 0)}%`, backgroundColor: palette[0], borderTopLeftRadius: radius.xxs, borderBottomLeftRadius: radius.xxs },
                ]}
              />
              <View
                style={[
                  styles.hSegment,
                  { width: `${Math.max(restRatio * 100, entry.segment.rest_taken_seconds != null ? 2 : 0)}%`, backgroundColor: palette[1], borderTopRightRadius: radius.xxs, borderBottomRightRadius: radius.xxs },
                ]}
              />
            </View>
            <Text style={[styles.hValue, { color: colors.mutedForeground }]}>
              {total > 0 ? formatClockSeconds(total) : '—'}
            </Text>
          </Pressable>
        );
      })}
      {row ? (
        <DetailPanel
          title={row.title}
          lines={[
            { label: t('sessionTime.charts.work'), value: clock(row.segment.work_seconds) },
            { label: t('sessionTime.charts.restTaken'), value: clock(row.segment.rest_taken_seconds) },
            {
              label: t('sessionTime.charts.restPrescribed'),
              value: clock(row.segment.rest_prescribed_seconds),
              muted: true,
            },
            ...(row.segment.rest_gap_seconds !== null
              ? [
                  {
                    label: t('sessionTime.charts.gapLabel'),
                    value: formatGapSeconds(row.segment.rest_gap_seconds),
                    muted: true,
                  },
                ]
              : []),
          ]}
        />
      ) : null}
    </View>
  );
}

/**
 * Barres verticales groupées : repos prescrit (teinte neutre) vs réellement
 * pris (palette) par série/tour — segments à repos mesuré uniquement.
 */
export function RestAdherenceChart({ segments, rowNames }: ChartProps) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const palette = usePalette();
  const clock = useClock();
  const [selected, setSelected] = useState<number | null>(null);

  const rows = buildSegmentRows(
    segments.filter((segment) => hasRestTaken({ segment, label: '', title: '' })),
    rowNames,
    t,
  );
  if (rows.length === 0) return null;
  const max = Math.max(
    ...rows.flatMap((row) => [row.segment.rest_prescribed_seconds, row.segment.rest_taken_seconds ?? 0]),
    1,
  );
  const row = selected !== null ? rows[selected] : undefined;

  return (
    <View style={styles.chart}>
      <Legend
        items={[
          { color: withAlpha(colors.mutedForeground, 0.35), label: t('sessionTime.charts.restPrescribed') },
          { color: palette[1]!, label: t('sessionTime.charts.restTaken') },
        ]}
      />
      <View style={styles.vGroup}>
        {rows.map((entry, index) => {
          const prescribed = entry.segment.rest_prescribed_seconds;
          const taken = entry.segment.rest_taken_seconds ?? 0;
          return (
            <Pressable
              key={`${entry.segment.line_order}-${entry.label}-${index}`}
              accessibilityRole="button"
              onPress={() => setSelected(index === selected ? null : index)}
              style={styles.vColumn}
            >
              <View style={styles.vPair}>
                <View
                  style={[
                    styles.vBar,
                    {
                      height: Math.max(2, (prescribed / max) * CHART_HEIGHT),
                      backgroundColor: withAlpha(colors.mutedForeground, 0.35),
                    },
                  ]}
                />
                <View
                  style={[
                    styles.vBar,
                    {
                      height: Math.max(2, (taken / max) * CHART_HEIGHT),
                      backgroundColor: palette[1],
                    },
                  ]}
                />
              </View>
              <Text
                style={[
                  styles.vLabel,
                  { color: selected === index ? colors.foreground : colors.mutedForeground },
                ]}
                numberOfLines={1}
              >
                {entry.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
      {row ? (
        <DetailPanel
          title={row.title}
          lines={[
            {
              label: t('sessionTime.charts.restPrescribed'),
              value: clock(row.segment.rest_prescribed_seconds),
              muted: true,
            },
            { label: t('sessionTime.charts.restTaken'), value: clock(row.segment.rest_taken_seconds) },
            ...(row.segment.rest_gap_seconds !== null
              ? [
                  {
                    label: t('sessionTime.charts.gapLabel'),
                    value: formatGapSeconds(row.segment.rest_gap_seconds),
                    muted: true,
                  },
                ]
              : []),
          ]}
        />
      ) : null}
    </View>
  );
}

/** Hauteur de la zone de barres verticales (px). */
const CHART_HEIGHT = 120;

/**
 * Réel (barres) vs cible (repère horizontal pointillé) par série/tour.
 * Métrique au choix — reps ou secondes tenues. Cible NULL (série « max ») :
 * pas de repère, le réel reste visible.
 */
export function SegmentTargetChart({
  segments,
  rowNames,
  metric,
}: ChartProps & { metric: TargetMetric }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const palette = usePalette();
  const [selected, setSelected] = useState<number | null>(null);

  const rows = buildSegmentRows(
    segments.filter((segment) => hasTargetMetric({ segment, label: '', title: '' }, metric)),
    rowNames,
    t,
  );
  if (rows.length === 0) return null;

  const actualOf = (row: SegmentRow): number | null =>
    metric === 'reps' ? row.segment.reps_actual : row.segment.seconds_actual;
  const targetOf = (row: SegmentRow): number | null =>
    metric === 'reps' ? row.segment.reps_target : row.segment.seconds_target;
  const max = Math.max(
    ...rows.flatMap((row) => [actualOf(row) ?? 0, targetOf(row) ?? 0]),
    1,
  );
  const row = selected !== null ? rows[selected] : undefined;
  const format = (value: number | null): string =>
    value === null ? t('sessionTime.notMeasured') : String(value);

  return (
    <View style={styles.chart}>
      <Legend
        items={[
          { color: palette[0]!, label: t('sessionTime.charts.actual') },
          { color: colors.mutedForeground, label: t('sessionTime.charts.target') },
        ]}
      />
      <View style={styles.vGroup}>
        {rows.map((entry, index) => {
          const actual = actualOf(entry);
          const target = targetOf(entry);
          return (
            <Pressable
              key={`${entry.segment.line_order}-${entry.label}-${index}`}
              accessibilityRole="button"
              onPress={() => setSelected(index === selected ? null : index)}
              style={styles.vColumn}
            >
              <View style={{ height: CHART_HEIGHT, justifyContent: 'flex-end' }}>
                <View
                  style={[
                    styles.targetTrack,
                    target !== null && {
                      bottom: `${Math.min(100, (target / max) * 100)}%`,
                      backgroundColor: colors.mutedForeground,
                    },
                  ]}
                />
                <View
                  style={[
                    styles.vBarWide,
                    {
                      height:
                        actual === null
                          ? 0
                          : Math.max(2, (actual / max) * CHART_HEIGHT),
                      backgroundColor: palette[0],
                      borderTopLeftRadius: radius.xxs,
                      borderTopRightRadius: radius.xxs,
                    },
                  ]}
                />
              </View>
              <Text
                style={[
                  styles.vLabel,
                  { color: selected === index ? colors.foreground : colors.mutedForeground },
                ]}
                numberOfLines={1}
              >
                {entry.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
      {row ? (
        <DetailPanel
          title={row.title}
          lines={[
            { label: t('sessionTime.charts.actual'), value: format(actualOf(row)) },
            { label: t('sessionTime.charts.target'), value: format(targetOf(row)), muted: true },
          ]}
        />
      ) : null}
    </View>
  );
}

/**
 * Rythme de la séance : durée de travail de chaque série/tour dans l'ordre
 * (segments à chrono mesuré uniquement) — primitive `AreaChart` du kit. Un
 * ralentissement en fin de séance est un indicateur INDIRECT de fatigue — la
 * mention vit dans la carte englobante.
 */
export function SegmentPaceChart({ segments, rowNames }: ChartProps) {
  const { t } = useTranslation();
  const clock = useClock();
  const [selected, setSelected] = useState<number | null>(null);

  const rows = buildSegmentRows(
    segments.filter((segment) => hasWork({ segment, label: '', title: '' })),
    rowNames,
    t,
  );
  if (rows.length === 0) return null;

  const row = selected !== null ? rows[selected] : undefined;

  return (
    <View style={styles.chart}>
      <AreaChart
        points={rows.map((entry) => ({
          label: entry.label,
          value: entry.segment.work_seconds ?? 0,
        }))}
        height={CHART_HEIGHT}
        zeroBased
        showDots
        onSelect={(index) => setSelected(index === selected ? null : index)}
        formatValue={(value) => formatClockSeconds(value)}
      />
      {row ? (
        <DetailPanel
          title={row.title}
          lines={[
            { label: t('sessionTime.charts.pace'), value: clock(row.segment.work_seconds) },
          ]}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  chart: {
    gap: spacing.sm,
  },
  legend: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.md,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  legendDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  legendLabel: {
    ...typography.caption,
  },
  // Barres horizontales empilées (travail + repos).
  hRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  hLabel: {
    ...typography.caption,
    width: 64,
  },
  hTrack: {
    flex: 1,
    flexDirection: 'row',
    height: 14,
    borderRadius: radius.xxs,
    overflow: 'hidden',
  },
  hSegment: {
    height: '100%',
  },
  hValue: {
    ...typography.caption,
    width: 44,
    textAlign: 'right',
    fontVariant: ['tabular-nums'],
  },
  // Barres verticales (groupées / réel vs cible).
  vGroup: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: spacing.sm,
  },
  vColumn: {
    flex: 1,
    alignItems: 'center',
    gap: spacing.xs,
  },
  vPair: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 2,
    height: CHART_HEIGHT,
  },
  vBar: {
    width: 10,
    borderTopLeftRadius: radius.xxs,
    borderTopRightRadius: radius.xxs,
  },
  vBarWide: {
    width: '70%',
  },
  vLabel: {
    ...typography.caption,
    fontSize: 10,
  },
  targetTrack: {
    position: 'absolute',
    left: '10%',
    right: '10%',
    height: 2,
    borderRadius: 1,
  },
  // Panneau de détail (sélection épinglée).
  detail: {
    borderWidth: 1,
    borderRadius: radius.sm,
    padding: spacing.md,
    gap: spacing.xs,
  },
  detailTitle: {
    ...typography.callout,
    fontWeight: '600',
  },
  detailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: spacing.md,
  },
  detailLabel: {
    ...typography.caption,
  },
  detailValue: {
    ...typography.caption,
    fontVariant: ['tabular-nums'],
  },
});