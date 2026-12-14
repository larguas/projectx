import { useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { useTheme } from '@/theme/ThemeProvider';
import { radius, sequentialPalette, spacing, typography } from '@/theme/tokens';

/**
 * Heatmap d'activité annuelle (miroir de `ActivityHeatmapCard.tsx` du
 * frontend) — grille GitHub : une colonne par semaine (lundi → dimanche, UTC),
 * une cellule par jour, colorée par quartile d'activité. Les valeurs viennent
 * du backend (bloc `heatmap.days[]`, 365 jours) — rien n'est recalculé.
 */

/** Jour d'activité (bloc `heatmap.days[]` du backend). */
export interface HeatmapDay {
  /** Date ISO `YYYY-MM-DD` (UTC). */
  date: string;
  session_count: number;
  duration_s: number;
}

/** Semaine = 7 cellules, `null` = padding (avant premier lundi / après dernier dimanche). */
export type HeatmapWeek = (HeatmapDay | null)[];

/** Date ISO → Date UTC (composants date uniquement). */
function utcDateOnly(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1));
}

/**
 * Construit les semaines de la grille : lunes en UTC, 7 cellules par semaine,
 * padding `null` avant le premier lundi / après le dernier dimanche.
 */
export function toHeatmapWeeks(days: readonly HeatmapDay[]): HeatmapWeek[] {
  if (days.length === 0) return [];
  const first = days[0];
  // Lundi = 0 … dimanche = 6 (`getUTCDay` : dimanche = 0).
  const lead = first === undefined ? 0 : (utcDateOnly(first.date).getUTCDay() + 6) % 7;
  const weeks: HeatmapWeek[] = [];
  let week: HeatmapWeek = Array.from({ length: lead }, () => null);
  for (const day of days) {
    week.push(day);
    if (week.length === 7) {
      weeks.push(week);
      week = [];
    }
  }
  if (week.length > 0) {
    while (week.length < 7) week.push(null);
    weeks.push(week);
  }
  return weeks;
}

/** Niveau 0..4 par quartiles (miroir de `levelOf` du frontend). */
export function levelOf(count: number, max: number): number {
  if (count <= 0) return 0;
  if (max <= 0) return 0;
  const ratio = count / max;
  if (ratio <= 0.25) return 1;
  if (ratio <= 0.5) return 2;
  if (ratio <= 0.75) return 3;
  return 4;
}

export interface HeatmapProps {
  days: readonly HeatmapDay[];
  /** Tap sur une cellule → inspection (date · séances · durée). */
  onSelectDay?: (day: HeatmapDay) => void;
  /** Cellule sélectionnée (surlignée). */
  selectedDate?: string | null;
}

const CELL = 12;
const GAP = 3;
const LABEL_WIDTH = 26;

export function Heatmap({ days, onSelectDay, selectedDate = null }: HeatmapProps) {
  const { t, i18n } = useTranslation();
  const { colors, scheme } = useTheme();

  const palette = scheme === 'dark' ? sequentialPalette.dark : sequentialPalette.light;
  // Niveaux 1..4 : teintes séquentielles ; niveau 0 : neutre.
  const levelColors = [colors.muted, palette[0], palette[1], palette[2], palette[3]];

  const weeks = useMemo(() => toHeatmapWeeks(days), [days]);
  const maxCount = useMemo(() => days.reduce((max, d) => Math.max(max, d.session_count), 0), [days]);

  // Labels de mois : une colonne qui contient le 1er du mois porte le label.
  const monthLabels = useMemo(() => {
    const labels: (string | null)[] = weeks.map((week) => {
      for (const day of week) {
        if (day === null) continue;
        const date = utcDateOnly(day.date);
        if (date.getUTCDate() === 1) {
          return date
            .toLocaleDateString(i18n.language, { month: 'short', timeZone: 'UTC' })
            .replace('.', '');
        }
      }
      return null;
    });
    return labels;
  }, [weeks, i18n.language]);

  // Libellés des jours de semaine : lundi (row 0), mercredi (row 2), vendredi (row 4).
  const weekdayLabels = useMemo(() => {
    const labels: (string | null)[] = Array.from({ length: 7 }, () => null);
    // Un lundi connu (4 janvier 2024) pour dériver les jours abrégés.
    const monday = new Date(Date.UTC(2024, 0, 1 + 4));
    for (const row of [0, 2, 4]) {
      const date = new Date(monday.getTime() + row * 86400000);
      labels[row] = date.toLocaleDateString(i18n.language, {
        weekday: 'narrow',
        timeZone: 'UTC',
      });
    }
    return labels;
  }, [i18n.language]);

  if (days.length === 0) return null;

  return (
    <View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        <View>
          {/* Ligne des mois */}
          <View style={styles.monthRow}>
            <View style={{ width: LABEL_WIDTH }} />
            {weeks.map((_, weekIndex) => {
              const label = monthLabels[weekIndex];
              return (
                <View key={weekIndex} style={styles.monthCell}>
                  {label ? (
                    <Text style={[styles.monthLabel, { color: colors.mutedForeground }]}>
                      {label}
                    </Text>
                  ) : null}
                </View>
              );
            })}
          </View>
          {/* Grille : colonnes = semaines, lignes = jours */}
          <View style={styles.gridRow}>
            {/* Colonne des jours de semaine (lun / mer / ven) */}
            <View style={styles.weekdayColumn}>
              {weekdayLabels.map((label, row) => (
                <View
                  key={row}
                  style={[styles.weekdayRow, { height: CELL, marginBottom: row < 6 ? GAP : 0 }]}
                >
                  {label ? (
                    <Text style={[styles.weekdayLabel, { color: colors.mutedForeground }]}>
                      {label}
                    </Text>
                  ) : null}
                </View>
              ))}
            </View>
            {weeks.map((week, weekIndex) => (
              <View key={weekIndex} style={styles.weekColumn}>
                {week.map((day, dayIndex) => {
                  if (day === null) {
                    return <View key={dayIndex} style={[styles.cell, { width: CELL, height: CELL }]} />;
                  }
                  const level = levelOf(day.session_count, maxCount);
                  const selected = day.date === selectedDate;
                  return (
                    <Pressable
                      key={day.date}
                      disabled={!onSelectDay}
                      onPress={() => onSelectDay?.(day)}
                      accessibilityRole={onSelectDay ? 'button' : undefined}
                      accessibilityLabel={`${day.date} — ${day.session_count}`}
                      style={[
                        styles.cell,
                        {
                          width: CELL,
                          height: CELL,
                          backgroundColor: levelColors[level],
                          borderRadius: radius.xxs,
                          borderWidth: selected ? 1.5 : 0,
                          borderColor: selected ? colors.foreground : 'transparent',
                        },
                      ]}
                    />
                  );
                })}
              </View>
            ))}
          </View>
        </View>
      </ScrollView>
      {/* Légende moins → plus */}
      <View style={styles.legendRow}>
        <Text style={[styles.legendLabel, { color: colors.mutedForeground }]}>
          {t('dashboard.heatmap.less')}
        </Text>
        {levelColors.map((color, index) => (
          <View
            key={index}
            style={[styles.legendSwatch, { backgroundColor: color, borderRadius: radius.xxs }]}
          />
        ))}
        <Text style={[styles.legendLabel, { color: colors.mutedForeground }]}>
          {t('dashboard.heatmap.more')}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  monthRow: {
    flexDirection: 'row',
    marginBottom: spacing.xs,
  },
  monthCell: {
    width: CELL + GAP,
  },
  monthLabel: {
    ...typography.caption,
    fontSize: 9,
  },
  gridRow: {
    flexDirection: 'row',
  },
  weekdayColumn: {
    width: LABEL_WIDTH,
  },
  weekdayRow: {
    justifyContent: 'center',
  },
  weekdayLabel: {
    ...typography.caption,
    fontSize: 9,
  },
  weekColumn: {
    gap: GAP,
    marginRight: GAP,
  },
  cell: {
    backgroundColor: 'transparent',
  },
  legendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: spacing.xs,
    marginTop: spacing.sm,
  },
  legendLabel: {
    ...typography.caption,
    fontSize: 10,
  },
  legendSwatch: {
    width: CELL,
    height: CELL,
  },
});