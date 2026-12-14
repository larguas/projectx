import { Fragment, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Path, Svg } from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';

import { useTheme } from '@/theme/ThemeProvider';
import { chartPalette, radius, sequentialPalette, spacing, typography } from '@/theme/tokens';
import { withAlpha } from '@/lib/chart';
import { SegmentedControl } from '@/components/ui';

import {
  BODY_BACK_MUSCLES,
  BODY_FRONT_MUSCLES,
  BODY_BACK_OUTLINE,
  BODY_FRONT_OUTLINE,
  BODY_VIEWBOX,
  type BodyMuscleAsset,
} from './bodyGeometry';
import {
  buildBodyPartData,
  resolveMuscleFill,
  trendDirection,
  type BodyMapView,
  type MuscleWithSides,
} from './muscleMapping';

/**
 * F13 (portage mobile) — Schéma anatomique du corps humain, style Apple Santé.
 *
 * Rendu react-native-svg avec la géométrie extraite de react-muscle-highlighter
 * (MIT) : une vue à la fois (« Face » / « Dos »), zones colorées en séquentiel
 * selon l'activité du groupe sur 30 jours, zone ciblée en accent. Les paths SVG
 * ne portent pas d'évènements de tap en React Native : la sélection de zone
 * passe par la légende (un bouton par groupe) — même chemin d'accès que la
 * légende clavier du frontend.
 */

/** Groupe musculaire attendu par le schéma (bloc `muscles.groups[]`). */
export interface BodyMapGroup {
  code: string;
  name: string;
  value: number;
  trend?: readonly { value: number }[];
}

export interface BodyMapProps {
  /** Groupes musculaires (activité 30 j, µV) — bloc `muscles.groups[]`. */
  groups: readonly BodyMapGroup[];
  /** Découpe G/D du bloc `muscles.muscles[]` (côtés mesurés par groupe). */
  muscles?: readonly MuscleWithSides[];
  /** Code du groupe mis en évidence (zone ciblée). */
  activeGroupCode?: string | null;
  /** Tap sur un groupe de la légende (bascule si même code). */
  onZoneSelect?: (code: string | null) => void;
  /** Hauteur du svg (largeur = hauteur / 2, ratio du viewBox 724×1448). */
  height?: number;
  /** Masque la légende (variante compacte). */
  compact?: boolean;
}

export function BodyMap({
  groups,
  muscles = [],
  activeGroupCode = null,
  onZoneSelect,
  height = 300,
  compact = false,
}: BodyMapProps) {
  const { t, i18n } = useTranslation();
  const { colors, scheme } = useTheme();
  const [view, setView] = useState<BodyMapView>('front');

  const sequential = scheme === 'dark' ? sequentialPalette.dark : sequentialPalette.light;
  // Accent des zones ciblées : première teinte de la palette catégorielle
  // (miroir de `theme.categorical[0]` du frontend).
  const accent = (scheme === 'dark' ? chartPalette.dark : chartPalette.light)[0];
  const defaultFill = withAlpha(colors.mutedForeground, 0.12);

  const entries = useMemo(
    () => buildBodyPartData(view, groups, muscles, activeGroupCode),
    [view, groups, muscles, activeGroupCode],
  );

  const entryBySlug = useMemo(() => {
    const map = new Map<string, (typeof entries)[number]>();
    for (const entry of entries) map.set(entry.slug, entry);
    return map;
  }, [entries]);

  const assets: readonly BodyMuscleAsset[] =
    view === 'front' ? BODY_FRONT_MUSCLES : BODY_BACK_MUSCLES;
  const outline = view === 'front' ? BODY_FRONT_OUTLINE : BODY_BACK_OUTLINE;
  const width = height / 2;

  const viewOptions = [
    { value: 'front' as const, label: t('dashboard.bodyMap.front') },
    { value: 'back' as const, label: t('dashboard.bodyMap.back') },
  ];

  return (
    <View>
      <SegmentedControl
        options={viewOptions}
        value={view}
        onChange={setView}
        style={styles.viewToggle}
      />

      {/* Silhouette : contour + muscles colorés (décoratif — la légende porte
          l'accessibilité, comme sur le frontend). */}
      <View style={[styles.bodyWrap, { width }]} accessibilityElementsHidden>
        <Svg viewBox={BODY_VIEWBOX[view]} width={width} height={height}>
          <Path
            d={outline}
            stroke={colors.border}
            strokeWidth={2}
            fill="none"
            vectorEffect="non-scaling-stroke"
          />
          {assets.map((asset) => {
            const entry = entryBySlug.get(asset.slug);
            const fillLeft = resolveMuscleFill(entry, sequential, accent, defaultFill, 'left');
            const fillRight = resolveMuscleFill(entry, sequential, accent, defaultFill, 'right');
            const fillCommon = resolveMuscleFill(entry, sequential, accent, defaultFill, 'common');
            return (
              <Fragment key={asset.slug}>
                {asset.common.map((d, i) => (
                  <Path key={`${asset.slug}-c-${i}`} d={d} fill={fillCommon} />
                ))}
                {asset.left.map((d, i) => (
                  <Path key={`${asset.slug}-l-${i}`} d={d} fill={fillLeft} />
                ))}
                {asset.right.map((d, i) => (
                  <Path key={`${asset.slug}-r-${i}`} d={d} fill={fillRight} />
                ))}
              </Fragment>
            );
          })}
        </Svg>
      </View>

      {/* Légende : sélection de zone + échelle d'intensité */}
      {groups.length === 0 ? (
        <Text style={[styles.noData, { color: colors.mutedForeground }]}>
          {t('dashboard.bodyMap.noData')}
        </Text>
      ) : (
        !compact && (
          <View style={styles.legend}>
            {groups.map((group) => {
              const direction = trendDirection(group.trend ?? []);
              const selected = group.code === activeGroupCode;
              return (
                <Pressable
                  key={group.code}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  disabled={onZoneSelect === undefined}
                  onPress={() =>
                    onZoneSelect?.(group.code === activeGroupCode ? null : group.code)
                  }
                  style={({ pressed }) => [
                    styles.legendRow,
                    {
                      backgroundColor: selected ? colors.accent : 'transparent',
                      opacity: pressed ? 0.7 : 1,
                      borderRadius: radius.sm,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.legendName,
                      { color: selected ? colors.foreground : colors.mutedForeground },
                    ]}
                    numberOfLines={1}
                  >
                    {group.name}
                  </Text>
                  <View style={styles.legendValue}>
                    <Text style={[styles.legendNum, { color: colors.foreground }]}>
                      {new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 1 }).format(
                        group.value,
                      )}
                    </Text>
                    <Text style={[styles.legendUnit, { color: colors.mutedForeground }]}>µV</Text>
                    {direction ? (
                      <Ionicons
                        name={
                          direction === 'up'
                            ? 'trending-up'
                            : direction === 'down'
                              ? 'trending-down'
                              : 'remove'
                        }
                        size={13}
                        color={
                          direction === 'up'
                            ? colors.success
                            : direction === 'down'
                              ? colors.destructive
                              : colors.mutedForeground
                        }
                      />
                    ) : null}
                  </View>
                </Pressable>
              );
            })}
            {/* Échelle d'intensité (5 crans séquentiels) */}
            <View style={styles.scaleRow}>
              <Text style={[styles.scaleLabel, { color: colors.mutedForeground }]}>
                {t('dashboard.bodyMap.legendLow')}
              </Text>
              <View style={styles.scaleBar}>
                {sequential.map((color, index) => (
                  <View
                    key={index}
                    style={[styles.scaleSegment, { backgroundColor: color }]}
                  />
                ))}
              </View>
              <Text style={[styles.scaleLabel, { color: colors.mutedForeground }]}>
                {t('dashboard.bodyMap.legendHigh')}
              </Text>
            </View>
          </View>
        )
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  viewToggle: {
    alignSelf: 'center',
    minWidth: 200,
    marginBottom: spacing.md,
  },
  bodyWrap: {
    alignSelf: 'center',
  },
  legend: {
    marginTop: spacing.md,
    gap: spacing.xs,
  },
  legendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    gap: spacing.md,
  },
  legendName: {
    ...typography.footnote,
    flexShrink: 1,
  },
  legendValue: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  legendNum: {
    ...typography.caption,
    fontVariant: ['tabular-nums'],
  },
  legendUnit: {
    ...typography.caption,
    fontSize: 10,
  },
  scaleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  scaleLabel: {
    ...typography.caption,
    fontSize: 10,
  },
  scaleBar: {
    flex: 1,
    flexDirection: 'row',
    height: 8,
    borderRadius: radius.full,
    overflow: 'hidden',
  },
  scaleSegment: {
    flex: 1,
  },
  noData: {
    ...typography.footnote,
    textAlign: 'center',
    marginTop: spacing.md,
  },
});